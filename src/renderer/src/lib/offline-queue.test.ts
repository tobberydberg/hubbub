import { describe, expect, it } from 'vitest'
import {
  addChange,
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
})
