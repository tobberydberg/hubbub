import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PendingChange, ReplayOutcome } from '@renderer/lib/offline-queue'
import { RetryLater } from '@renderer/lib/replay-status'
import { deferred, fakeOffline, memoryStorage, type FakeOffline } from './offline-test-kit'

// The changes made offline: kept in order on this computer (also across a restart), and sent part by
// part when the server can be reached again. The parts' own replayers are faked here; their own tests
// are in tasks-offline, notes-offline and mail-offline-replay.

const h = vi.hoisted(() => ({ toasts: [] as string[] }))

vi.mock('@renderer/store/app', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@renderer/store/app')>()),
  showToast: (text: string) => void h.toasts.push(text)
}))

type Offline = typeof import('./offline')
type App = typeof import('@renderer/store/app')

let store: FakeOffline
let off: Offline
let app: App
/** What each part's replayer was asked to send, in order */
let sent: string[]
let outcome: (c: PendingChange) => Promise<ReplayOutcome>

/** A fresh start of Hubbub on the same computer: the modules read again, what's on disk stays */
async function boot(status: 'online' | 'offline' = 'online'): Promise<void> {
  vi.resetModules()
  vi.stubGlobal('window', { hubbub: { offline: store } })
  off = await import('./offline')
  app = await import('@renderer/store/app')
  app.useApp.setState((s) => {
    s.networkOnline = true
    s.accounts.acc = { status, rooms: {} } as never
  })
  for (const part of ['t', 'mail'])
    off.registerReplay(part, async (_id, c) => {
      sent.push(`${c.kind}:${c.label}`)
      return outcome(c)
    })
}

const change = (
  label: string,
  more: Partial<{ target: string; op: PendingChange['op']; kind: string; lane: string; base: string }> = {}
): Parameters<Offline['queueChange']>[1] => ({
  target: more.target ?? `t:${label}`,
  kind: more.kind ?? 't.put',
  op: more.op ?? 'update',
  label,
  data: { label },
  ...(more.base ? { base: more.base } : {}),
  ...(more.lane ? { lane: more.lane } : {})
})

const labels = (): string[] => off.pendingChanges('acc').map((c) => c.label)
const onDisk = (): { v: number; changes: PendingChange[] } =>
  store.peek('acc', 'queue', 'queue') as { v: number; changes: PendingChange[] }

beforeEach(async () => {
  vi.useFakeTimers()
  vi.stubGlobal('navigator', { onLine: true })
  vi.stubGlobal('localStorage', memoryStorage())
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  h.toasts = []
  sent = []
  outcome = async () => 'done'
  store = fakeOffline()
  await boot()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('sending the changes made offline', () => {
  it('sends them in the order they were made, once each, and says so', async () => {
    await off.queueChange('acc', change('first'))
    await off.queueChange('acc', change('second'))
    await off.queueChange('acc', change('third'))
    await off.replayPending('acc')
    expect(sent).toEqual(['t.put:first', 't.put:second', 't.put:third'])
    expect(labels()).toEqual([])
    expect(onDisk().changes).toEqual([])
    expect(h.toasts).toEqual(['The 3 changes you made offline are done'])
  })

  it('keeps the queue on disk after each change sent, so a quit halfway sends nothing twice', async () => {
    const gate = deferred<ReplayOutcome>()
    outcome = async (c) => (c.label === 'second' ? gate.promise : 'done')
    await off.queueChange('acc', change('first'))
    await off.queueChange('acc', change('second'))
    const run = off.replayPending('acc')
    await vi.waitFor(() => expect(sent).toEqual(['t.put:first', 't.put:second']))
    // The first is done and gone from disk while the second is under way
    expect(onDisk().changes.map((c) => c.label)).toEqual(['second'])
    gate.resolve('done')
    await run
    expect(onDisk().changes).toEqual([])
  })

  it('stops at a change that can’t reach the server, keeping it and those after it, in order', async () => {
    outcome = async (c) => {
      if (c.label === 'second') throw new Error('net::ERR_INTERNET_DISCONNECTED')
      return 'done'
    }
    for (const l of ['first', 'second', 'third']) await off.queueChange('acc', change(l))
    await off.replayPending('acc')
    expect(sent).toEqual(['t.put:first', 't.put:second'])
    expect(labels()).toEqual(['second', 'third'])
    expect(h.toasts).toEqual([])

    // Back: the rest goes, the first isn't sent again
    outcome = async () => 'done'
    sent = []
    await off.replayPending('acc')
    expect(sent).toEqual(['t.put:second', 't.put:third'])
    expect(labels()).toEqual([])
  })

  it('drops a change that clashes with one made elsewhere, and those built on it, and says why', async () => {
    outcome = async (c) =>
      c.label === 'edit A' ? { conflict: 'It was changed elsewhere while you were offline.' } : 'done'
    await off.queueChange('acc', change('edit A', { target: 'task:a', op: 'update' }))
    await off.queueChange('acc', change('edit B', { target: 'task:b' }))
    await off.queueChange('acc', change('delete A', { target: 'task:a', op: 'delete' }))
    // Deleting A folds the update to A away (the delete keeps its version): only two to send
    expect(labels()).toEqual(['edit B', 'delete A'])
    sent = []
    await off.queueChange('acc', change('star A', { target: 'task:a', kind: 't.flag', op: 'flag' }))
    outcome = async (c) =>
      c.label === 'delete A' ? { conflict: 'It was changed elsewhere while you were offline.' } : 'done'
    await off.replayPending('acc')
    // The flag on A built on the delete that wasn't made: dropped without being sent
    expect(sent).toEqual(['t.put:edit B', 't.put:delete A'])
    expect(labels()).toEqual([])
    const problems = off.useOffline.getState().problems.acc
    expect(problems.map((p) => [p.label, p.text])).toEqual([
      ['delete A', 'It was changed elsewhere while you were offline.']
    ])
    expect(h.toasts).toEqual(['delete A: not done. It was changed elsewhere while you were offline.'])
    off.dismissProblems('acc')
    expect(off.useOffline.getState().problems.acc).toEqual([])
  })

  it('counts several refused changes in one notice', async () => {
    outcome = async () => ({ failed: 'Not allowed' })
    await off.queueChange('acc', change('one'))
    await off.queueChange('acc', change('two'))
    await off.replayPending('acc')
    expect(off.useOffline.getState().problems.acc).toHaveLength(2)
    expect(h.toasts).toEqual(['2 changes made offline couldn’t be made. See them top right.'])
  })

  it('drops a change no part knows how to send, rather than holding the others up', async () => {
    await off.queueChange('acc', change('mystery', { kind: 'gone.away' }))
    await off.queueChange('acc', change('known'))
    await off.replayPending('acc')
    expect(sent).toEqual(['t.put:known'])
    expect(off.useOffline.getState().problems.acc[0].text).toBe('Hubbub can’t send this change')
  })
})

describe('a held change (a message that couldn’t be sent)', () => {
  it('stays with its reason, holds back later changes to it, and lets the others through', async () => {
    outcome = async (c) => (c.label === 'send' ? { held: 'The recipient was refused.' } : 'done')
    await off.queueChange('acc', change('send', { target: 'outbox:1', op: 'create' }))
    await off.queueChange('acc', change('other', { target: 'task:x' }))
    await off.replayPending('acc')
    expect(sent).toEqual(['t.put:send', 't.put:other'])
    expect(off.pendingChanges('acc')).toMatchObject([{ label: 'send', error: 'The recipient was refused.' }])
    expect(onDisk().changes).toMatchObject([{ label: 'send', error: 'The recipient was refused.' }])
    expect(h.toasts).toEqual(['send: not done. The recipient was refused.'])
    // Not counted as a problem to look at: it's still there to try again
    expect(off.useOffline.getState().problems.acc).toBeUndefined()
  })

  it('isn’t tried again by itself, only by hand, and then without its reason', async () => {
    outcome = async () => ({ held: 'Refused.' })
    await off.queueChange('acc', change('send', { target: 'outbox:1', op: 'create' }))
    await off.replayPending('acc')
    sent = []
    await off.replayPending('acc')
    await off.replayPending('acc', true)
    expect(sent).toEqual([])

    outcome = async () => 'done'
    await off.retryChange('acc', off.pendingChanges('acc')[0].id)
    expect(sent).toEqual(['t.put:send'])
    expect(labels()).toEqual([])
  })
})

describe('a server that doesn’t take changes for now', () => {
  it('keeps the change, and tries again by itself only after a wait (at once when asked)', async () => {
    let calls = 0
    outcome = async () => {
      calls++
      throw new RetryLater('HTTP 503', 503)
    }
    await off.queueChange('acc', change('edit'))
    await off.replayPending('acc', true)
    expect(calls).toBe(1)
    expect(labels()).toEqual(['edit'])
    expect(h.toasts).toEqual([])
    // Hubbub's own tries wait 30 s first
    await off.replayPending('acc', true)
    expect(calls).toBe(1)
    await vi.advanceTimersByTimeAsync(30_000)
    await off.replayPending('acc', true)
    expect(calls).toBe(2)
    // Asked for by hand: at once
    await off.replayPending('acc')
    expect(calls).toBe(3)
    expect(labels()).toEqual(['edit'])
  })

  it('treats a part saying "HTTP 503" as not now, not as refused', async () => {
    outcome = async () => ({ failed: 'HTTP 503' })
    await off.queueChange('acc', change('edit'))
    await off.replayPending('acc')
    expect(labels()).toEqual(['edit'])
    expect(off.useOffline.getState().problems.acc).toBeUndefined()
  })
})

describe('changes made while others are being sent', () => {
  it('aren’t folded into the change under way, and aren’t lost', async () => {
    const gate = deferred<ReplayOutcome>()
    outcome = async () => gate.promise
    await off.queueChange('acc', change('edit 1', { target: 'task:a' }))
    const run = off.replayPending('acc')
    await vi.waitFor(() => expect(sent).toHaveLength(1))
    // A second edit to the same task while the first is on its way
    await off.queueChange('acc', change('edit 2', { target: 'task:a' }))
    expect(labels()).toEqual(['edit 1', 'edit 2'])
    gate.resolve('done')
    await run
    // Only the first was sent in this round: the second waits for the next
    expect(sent).toEqual(['t.put:edit 1'])
    expect(labels()).toEqual(['edit 2'])
    expect(onDisk().changes.map((c) => c.label)).toEqual(['edit 2'])
    outcome = async () => 'done'
    await off.replayPending('acc')
    expect(sent).toEqual(['t.put:edit 1', 't.put:edit 2'])
  })

  it('sends each change once when asked twice at the same time', async () => {
    await off.queueChange('acc', change('one'))
    await off.queueChange('acc', change('two'))
    await Promise.all([off.replayPending('acc'), off.replayPending('acc'), off.replayPending('acc', true)])
    expect(sent).toEqual(['t.put:one', 't.put:two'])
  })
})

describe('lanes', () => {
  it('sends a mail server’s changes while Nextcloud can’t be reached, and keeps Nextcloud’s', async () => {
    app.useApp.setState((s) => void (s.accounts.acc.status = 'offline'))
    await off.queueChange('acc', change('task', { target: 'task:a' }))
    await off.queueChange('acc', change('mail', { target: 'mail:1', kind: 'mail.flags', lane: 'imap' }))
    await off.replayPending('acc')
    expect(sent).toEqual(['mail.flags:mail'])
    expect(labels()).toEqual(['task'])
  })

  it('doesn’t hold one lane up for another that can’t be reached', async () => {
    outcome = async (c) => {
      if (c.lane === 'imap') throw new Error('ECONNREFUSED')
      return 'done'
    }
    await off.queueChange('acc', change('mail', { target: 'mail:1', kind: 'mail.flags', lane: 'imap' }))
    await off.queueChange('acc', change('task', { target: 'task:a' }))
    await off.replayPending('acc')
    // Lane by lane, the mail server's first (its change came first)
    expect(sent).toEqual(['mail.flags:mail', 't.put:task'])
    expect(labels()).toEqual(['mail'])
  })

  it('tries nothing while the computer is offline', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    await off.queueChange('acc', change('mail', { target: 'mail:1', kind: 'mail.flags', lane: 'imap' }))
    await off.replayPending('acc')
    expect(sent).toEqual([])
  })
})

describe('the queue across a restart', () => {
  it('is kept with a version, read back after a restart and sent once: nothing lost, nothing twice', async () => {
    app.useApp.setState((s) => void (s.accounts.acc.status = 'offline'))
    await off.queueChange('acc', change('first'))
    await off.queueChange('acc', change('second', { target: 'mail:1', kind: 'mail.move', op: 'move' }))
    await off.queueChange('acc', change('third'))
    expect(onDisk()).toMatchObject({
      v: 1,
      changes: [{ label: 'first' }, { label: 'second' }, { label: 'third' }]
    })
    const ids = onDisk().changes.map((c) => c.id)

    await boot()
    // Not read yet: read on first use
    expect(off.pendingChanges('acc')).toEqual([])
    await off.replayPending('acc')
    expect(sent).toEqual(['t.put:first', 'mail.move:second', 't.put:third'])
    expect(onDisk().changes).toEqual([])

    // And another restart finds nothing left to send
    sent = []
    await boot()
    await off.replayPending('acc')
    expect(sent).toEqual([])
    expect(ids).toHaveLength(3)
  })

  it('keeps what was left over when the connection went again halfway', async () => {
    outcome = async (c) => {
      if (c.label === 'second') throw new Error('net::ERR_INTERNET_DISCONNECTED')
      return 'done'
    }
    for (const l of ['first', 'second', 'third']) await off.queueChange('acc', change(l))
    await off.replayPending('acc')

    outcome = async () => 'done'
    sent = []
    await boot()
    await off.replayPending('acc')
    expect(sent).toEqual(['t.put:second', 't.put:third'])
  })

  it('puts changes made before the kept ones were read after them', async () => {
    app.useApp.setState((s) => void (s.accounts.acc.status = 'offline'))
    await off.queueChange('acc', change('before quit'))
    await boot('offline')
    await off.queueChange('acc', change('after restart'))
    expect(labels()).toEqual(['before quit', 'after restart'])
    expect(onDisk().changes.map((c) => c.label)).toEqual(['before quit', 'after restart'])
  })

  it('keeps a held change held across a restart', async () => {
    outcome = async () => ({ held: 'Refused.' })
    await off.queueChange('acc', change('send', { target: 'outbox:1', op: 'create' }))
    await off.replayPending('acc')
    sent = []
    await boot()
    await off.replayPending('acc')
    expect(sent).toEqual([])
    expect(off.pendingChanges('acc')).toMatchObject([{ label: 'send', error: 'Refused.' }])
  })

  it('reads a queue an earlier Hubbub kept with the session’s state (a bare list), and moves it', async () => {
    const old: PendingChange = {
      id: 'old-1',
      target: 't:old',
      kind: 't.put',
      op: 'update',
      at: 1,
      label: 'old',
      data: {}
    }
    store.disk.set('acc|state|queue', [old, { id: 'broken' }])
    await boot('offline')
    await off.queueChange('acc', change('new'))
    expect(labels()).toEqual(['old', 'new'])
    // Written to its own kind now, the old one gone
    expect(onDisk()).toMatchObject({ v: 1, changes: [{ id: 'old-1' }, { label: 'new' }] })
    expect(store.peek('acc', 'state', 'queue')).toBeUndefined()
  })

  it('reads a later Hubbub’s queue, leaving out what it can’t make sense of', async () => {
    store.disk.set('acc|queue|queue', {
      v: 2,
      changes: [
        { id: 'a', target: 't:a', kind: 't.put', op: 'update', at: 1, label: 'a', data: {} },
        { id: 'b', target: 't:b', kind: 't.put', op: 'rename', at: 1, label: 'b', data: {} }
      ]
    })
    await boot()
    await off.replayPending('acc')
    expect(sent).toEqual(['t.put:a'])
  })

  it('says so once when the changes can’t be written to disk, and still sends them', async () => {
    store.full = true
    await off.queueChange('acc', change('one'))
    await off.queueChange('acc', change('two'))
    expect(h.toasts).toHaveLength(1)
    expect(h.toasts[0]).toMatch(/couldn’t keep your offline changes/)
    await off.replayPending('acc')
    expect(sent).toEqual(['t.put:one', 't.put:two'])
  })
})

describe('making a change now or later', () => {
  it('makes it now when the server can be reached and nothing waits for it', async () => {
    const attempt = vi.fn(async () => undefined)
    expect(await off.nowOrLater('acc', true, attempt, change('now'))).toBe(false)
    expect(attempt).toHaveBeenCalledOnce()
    expect(labels()).toEqual([])
  })

  it('keeps it for later when the try finds no connection, or the server isn’t reachable', async () => {
    const attempt = vi.fn(async () => {
      throw new Error('net::ERR_CONNECTION_REFUSED')
    })
    expect(await off.nowOrLater('acc', true, attempt, change('later'))).toBe(true)
    expect(await off.nowOrLater('acc', false, attempt, change('offline', { target: 't:other' }))).toBe(true)
    expect(attempt).toHaveBeenCalledOnce()
    expect(labels()).toEqual(['later', 'offline'])
  })

  it('waits behind earlier changes to the same thing, even when the server is back', async () => {
    await off.queueChange('acc', change('earlier', { target: 'task:a' }))
    const attempt = vi.fn(async () => undefined)
    expect(
      await off.nowOrLater('acc', true, attempt, change('later', { target: 'task:a', op: 'delete' }))
    ).toBe(true)
    expect(attempt).not.toHaveBeenCalled()
  })

  it('lets a refusal through to the caller rather than queueing it', async () => {
    const attempt = async (): Promise<void> => {
      throw new Error('HTTP 403')
    }
    await expect(off.nowOrLater('acc', true, attempt, change('x'))).rejects.toThrow('HTTP 403')
    expect(labels()).toEqual([])
  })
})

describe('starting', () => {
  it('sends what was kept when Hubbub starts, and when a server is back online', async () => {
    await off.queueChange('acc', change('kept'))
    await boot()
    off.startOffline()
    await vi.waitFor(() => expect(sent).toEqual(['t.put:kept']))

    app.useApp.setState((s) => void (s.accounts.acc.status = 'offline'))
    await off.queueChange('acc', change('while away'))
    app.useApp.setState((s) => void (s.accounts.acc.status = 'online'))
    await vi.waitFor(() => expect(sent).toEqual(['t.put:kept', 't.put:while away']))
  })

  it('tries again now and then', async () => {
    off.startOffline()
    await vi.advanceTimersByTimeAsync(0)
    vi.stubGlobal('navigator', { onLine: false })
    await off.queueChange('acc', change('waiting'))
    await vi.advanceTimersByTimeAsync(30_000)
    expect(sent).toEqual([])
    vi.stubGlobal('navigator', { onLine: true })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(sent).toEqual(['t.put:waiting'])
  })
})
