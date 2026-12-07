import { describe, expect, it } from 'vitest'
import {
  QUEUE_VERSION,
  addChange,
  keptQueue,
  readQueue,
  replayChanges,
  withoutChange,
  type PendingChange,
  type ReplayOutcome
} from './offline-queue'

let n = 0
const change = (
  target: string,
  kind: string,
  op: PendingChange['op'],
  data: unknown = {},
  base?: string | null
): PendingChange => ({
  id: `c${++n}`,
  target,
  kind,
  op,
  at: n,
  label: `${kind} ${target}`,
  data,
  ...(base !== undefined ? { base } : {})
})

const connectionError = (err: unknown): boolean => err instanceof Error && err.message.startsWith('net::')

describe('addChange', () => {
  it('keeps changes to different things in order', () => {
    const a = change('task:1', 'task.put', 'update')
    const b = change('task:2', 'task.put', 'update')
    expect(addChange(addChange([], a), b)).toEqual([a, b])
  })

  it('folds an update into something made offline, keeping it a create', () => {
    const made = change('task:1', 'task.put', 'create', { body: 'v1' })
    const edit = change('task:1', 'task.put', 'update', { body: 'v2' })
    const q = addChange([made], edit, (_e, l) => l)
    expect(q).toHaveLength(1)
    expect(q[0]).toMatchObject({ id: made.id, op: 'create', label: made.label, data: { body: 'v2' } })
  })

  it('folds updates into one, keeping the version the first was made to', () => {
    const first = change('task:1', 'task.put', 'update', { edits: ['a'] }, 'etag-1')
    const second = change('task:1', 'task.put', 'update', { edits: ['b'] }, 'etag-1')
    const fold = (e: unknown, l: unknown): unknown => ({
      edits: [...(e as { edits: string[] }).edits, ...(l as { edits: string[] }).edits]
    })
    const q = addChange([first], second, fold)
    expect(q).toHaveLength(1)
    expect(q[0]).toMatchObject({ base: 'etag-1', data: { edits: ['a', 'b'] }, label: second.label })
  })

  it('doesn’t fold changes of different kinds to the same thing', () => {
    const answer = change('event:1', 'event.answer', 'update')
    const save = change('event:1', 'event.save', 'update')
    expect(addChange([answer], save)).toEqual([answer, save])
  })

  it('drops something made and deleted offline altogether', () => {
    const other = change('note:9', 'note.save', 'update')
    const made = change('note:-1', 'note.create', 'create')
    const edit = change('note:-1', 'note.meta', 'update')
    const del = change('note:-1', 'note.delete', 'delete')
    expect(addChange([made, other, edit], del)).toEqual([other])
  })

  it('drops changes to something deleted, and deletes the version they were made to', () => {
    const edit = change('task:1', 'task.put', 'update', {}, 'etag-1')
    const del = change('task:1', 'task.delete', 'delete', {}, 'etag-2')
    const q = addChange([edit], del)
    expect(q).toHaveLength(1)
    expect(q[0]).toMatchObject({ kind: 'task.delete', base: 'etag-1' })
  })

  it('replaces a flag change by a later one of the same flags', () => {
    const read = change('mail:a', 'mail.flags', 'flag', { change: { seen: true } })
    const star = change('mail:a', 'mail.flags', 'flag', { change: { flagged: true } })
    const unread = change('mail:a', 'mail.flags', 'flag', { change: { seen: false } })
    expect(addChange([read, star], unread)).toEqual([star, unread])
  })

  it('keeps a flag change that comes before a move of the same messages', () => {
    const read = change('mail:a', 'mail.flags', 'flag', { change: { seen: true } })
    const move = change('mail:a', 'mail.move', 'move')
    const unread = change('mail:a', 'mail.flags', 'flag', { change: { seen: false } })
    expect(addChange([read, move], unread)).toEqual([read, move, unread])
  })

  it('takes a change out by its id', () => {
    const a = change('x', 'k.a', 'update')
    const b = change('y', 'k.a', 'update')
    expect(withoutChange([a, b], a.id)).toEqual([b])
  })
})

describe('replayChanges', () => {
  it('sends the changes in order and keeps what’s left after each', async () => {
    const q = [change('a', 'k.x', 'update'), change('b', 'k.x', 'update'), change('c', 'k.x', 'update')]
    const sent: string[] = []
    const kept: number[] = []
    const r = await replayChanges(
      q,
      async (c) => {
        sent.push(c.target)
        return 'done'
      },
      { isConnectionError: connectionError, onProgress: (rest) => void kept.push(rest.length) }
    )
    expect(sent).toEqual(['a', 'b', 'c'])
    expect(kept).toEqual([2, 1, 0])
    expect(r).toEqual({ remaining: [], problems: [], sent: 3 })
  })

  it('stops where the connection is lost, keeping that change and the rest', async () => {
    const q = [change('a', 'k.x', 'update'), change('b', 'k.x', 'update'), change('c', 'k.x', 'update')]
    const r = await replayChanges(
      q,
      async (c) => {
        if (c.target === 'b') throw new Error('net::ERR_CONNECTION_REFUSED')
        return 'done'
      },
      { isConnectionError: connectionError }
    )
    expect(r.sent).toBe(1)
    expect(r.remaining.map((c) => c.target)).toEqual(['b', 'c'])
    expect(r.problems).toEqual([])
  })

  it('counts something already gone on the server as done', async () => {
    const r = await replayChanges([change('mail:a', 'mail.move', 'move')], async () => 'gone', {
      isConnectionError: connectionError
    })
    expect(r).toMatchObject({ sent: 1, problems: [], remaining: [] })
  })

  it('reports a conflict, and skips later changes to the same thing', async () => {
    const edit = change('task:1', 'task.put', 'update')
    const later = change('task:1', 'task.delete', 'delete')
    const other = change('task:2', 'task.put', 'update')
    const ran: string[] = []
    const r = await replayChanges(
      [edit, later, other],
      async (c): Promise<ReplayOutcome> => {
        ran.push(c.id)
        return c === edit ? { conflict: 'It was changed elsewhere' } : 'done'
      },
      { isConnectionError: connectionError }
    )
    expect(ran).toEqual([edit.id, other.id])
    expect(r.problems).toEqual([{ change: edit, kind: 'conflict', text: 'It was changed elsewhere' }])
    expect(r.remaining).toEqual([])
    expect(r.sent).toBe(1)
  })

  it('drops and reports a change the server refuses, and goes on', async () => {
    const bad = change('a', 'k.x', 'update')
    const good = change('b', 'k.x', 'update')
    const r = await replayChanges(
      [bad, good],
      async (c) => {
        if (c === bad) throw new Error('HTTP 403')
        return 'done'
      },
      { isConnectionError: connectionError }
    )
    expect(r.problems).toEqual([{ change: bad, kind: 'failed', text: 'HTTP 403' }])
    expect(r.sent).toBe(1)
    expect(r.remaining).toEqual([])
  })

  it('keeps a held change (a message that couldn’t be sent) with its reason, and passes it over after', async () => {
    const send = change('outbox:1', 'mail.send', 'create')
    const later = change('task:1', 'task.put', 'update')
    const runs: string[] = []
    const run = async (c: PendingChange): Promise<ReplayOutcome> => {
      runs.push(c.id)
      return c === send ? { held: 'The server refused a recipient' } : 'done'
    }
    const first = await replayChanges([send, later], run, { isConnectionError: connectionError })
    expect(first.sent).toBe(1)
    expect(first.problems).toMatchObject([{ kind: 'held', text: 'The server refused a recipient' }])
    expect(first.remaining).toEqual([{ ...send, error: 'The server refused a recipient' }])
    // Not tried again until its reason is taken away (Try again)
    const again = await replayChanges(first.remaining, run, { isConnectionError: connectionError })
    expect(again.remaining).toHaveLength(1)
    expect(runs).toEqual([send.id, later.id])
  })

  it('keeps held changes in their place when the connection is lost after them', async () => {
    const a = { ...change('outbox:a', 'mail.send', 'create'), error: 'Refused' }
    const b = change('outbox:b', 'mail.send', 'create')
    const r = await replayChanges(
      [a, b],
      async () => {
        throw new Error('net::ERR_INTERNET_DISCONNECTED')
      },
      { isConnectionError: connectionError }
    )
    expect(r.remaining).toEqual([a, b])
  })

  it('keeps later changes to the same thing behind a held change, in order', async () => {
    const held = { ...change('task:1', 'task.put', 'update'), error: 'The server ran into a problem' }
    const next = change('task:1', 'task.delete', 'delete')
    const other = change('task:2', 'task.put', 'update')
    const runs: string[] = []
    const r = await replayChanges(
      [held, next, other],
      async (c) => {
        runs.push(c.id)
        return 'done'
      },
      { isConnectionError: connectionError }
    )
    expect(runs).toEqual([other.id])
    expect(r.remaining).toEqual([held, next])
    expect(r.problems).toEqual([])
  })
})

describe('the queue as kept on this computer', () => {
  const a = change('task:1', 'task.put', 'update', { body: 'x' })
  const b = change('note:2', 'note.delete', 'delete')

  it('is kept with a version, and read back', () => {
    const kept = JSON.parse(JSON.stringify(keptQueue([a, b])))
    expect(kept.v).toBe(QUEUE_VERSION)
    expect(readQueue(kept)).toEqual([a, b])
  })

  it('reads a queue kept before it had a version (a bare list)', () => {
    expect(readQueue([a, b])).toEqual([a, b])
  })

  it('reads what it knows of a queue kept by a later version', () => {
    const later = { v: QUEUE_VERSION + 5, changes: [{ ...a, priority: 3 }, b], more: true }
    expect(readQueue(later)).toEqual([{ ...a, priority: 3 }, b])
  })

  it('leaves out what isn’t a change, and reads nothing from nothing', () => {
    expect(
      readQueue({ v: 1, changes: [a, null, 'x', { id: 'c', kind: 'k' }, { ...b, op: 'explode' }] })
    ).toEqual([a])
    for (const nothing of [null, undefined, '', 7, {}, { v: 2 }, { changes: 'many' }])
      expect(readQueue(nothing)).toEqual([])
  })
})
