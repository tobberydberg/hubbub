import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newTaskIcs, taskFromIcs, type Task } from '@renderer/lib/tasks'
import { FakeDav, fakeOffline, memoryStorage, type DavReq, type FakeOffline } from './offline-test-kit'

// Tasks changed offline: shown at once, kept in order (also across a restart), and written to Nextcloud
// when it can be reached again, each with the ETag it was read with, so a change made elsewhere meanwhile
// is never overwritten.

const h = vi.hoisted(() => ({ toasts: [] as string[] }))

vi.mock('@renderer/store/app', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@renderer/store/app')>()),
  showToast: (text: string) => void h.toasts.push(text)
}))
vi.mock('./actions', () => ({ messageLink: () => '' }))

const LIST = '/remote.php/dav/calendars/alice/tasks/'
const href = (uid: string): string => `${LIST}${uid}.ics`

/** A task as Nextcloud has it */
function onServer(uid: string): Task | null {
  const o = dav.objects.get(href(uid))
  return o ? taskFromIcs(o.ics, href(uid), LIST, o.etag) : null
}

type Offline = typeof import('./offline')
type Tasks = typeof import('./tasks')
type App = typeof import('@renderer/store/app')

let store: FakeOffline
let dav: FakeDav
let off: Offline
let tasks: Tasks
let app: App

const list = {
  href: LIST,
  name: 'Tasks',
  color: '#00f',
  order: 0,
  writable: true,
  ctag: '1'
}

async function boot(status: 'online' | 'offline'): Promise<void> {
  vi.resetModules()
  vi.stubGlobal('window', {
    hubbub: {
      offline: store,
      calendarObject: (_acc: string, req: DavReq) => dav.handle(req),
      // Reading the lists again after a change: not part of these tests
      calendars: async () => {
        throw new Error('net::ERR_INTERNET_DISCONNECTED')
      }
    }
  })
  off = await import('./offline')
  tasks = await import('./tasks')
  app = await import('@renderer/store/app')
  app.useApp.setState((s) => {
    s.networkOnline = true
    s.accounts.acc = { status, info: { userId: 'alice' }, rooms: {} } as never
  })
}

const goOnline = (): void => app.useApp.setState((s) => void (s.accounts.acc.status = 'online'))

/** A task Nextcloud has, as Tasks shows it */
function serverTask(uid: string, title: string): Task {
  const etag = dav.put(href(uid), newTaskIcs({ title }, uid))
  return taskFromIcs(dav.objects.get(href(uid))!.ics, href(uid), LIST, etag)!
}

function show(...ts: Task[]): void {
  tasks.useTasks.setState({ accounts: { acc: { lists: [list], tasks: ts, done: [], loading: false } } })
}

const shown = (uid: string): Task | undefined =>
  [...tasks.tasksOf('acc').tasks, ...tasks.tasksOf('acc').done].find((t) => t.uid === uid)

/** Someone changes the task elsewhere (on their phone) */
function changeElsewhere(uid: string, title: string): void {
  const ics = dav.objects.get(href(uid))!.ics.replace(/SUMMARY:.*/, `SUMMARY:${title}`)
  dav.put(href(uid), ics)
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.stubGlobal('navigator', { onLine: true })
  vi.stubGlobal('localStorage', memoryStorage())
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  h.toasts = []
  store = fakeOffline()
  dav = new FakeDav()
  await boot('offline')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a task changed offline', () => {
  it('shows the change at once and writes it, with the ETag it was read with, when back', async () => {
    const t = serverTask('a', 'Buy milk')
    show(t)
    await tasks.setTaskDone('acc', t, true)
    expect(shown('a')?.done).toBe(true)
    expect(dav.calls).toEqual([])
    expect(off.pendingChanges('acc')).toMatchObject([{ kind: 'task.put', op: 'update', base: t.etag }])

    goOnline()
    await off.replayPending('acc')
    expect(dav.calls).toEqual([`PUT a.ics ${t.etag}`])
    expect(onServer('a')).toMatchObject({ title: 'Buy milk', done: true })
    expect(off.pendingChanges('acc')).toEqual([])
    expect(h.toasts).toEqual(['The change you made offline is done'])
  })

  it('folds several changes to one task into one write that has them all', async () => {
    const t = serverTask('a', 'Buy milk')
    show(t)
    const due = new Date(2026, 11, 24).getTime()
    await tasks.setTaskDue('acc', t, due)
    await tasks.saveTask('acc', shown('a')!, { title: 'Buy oat milk' })
    await tasks.setTaskDone('acc', shown('a')!, true)
    expect(off.pendingChanges('acc')).toHaveLength(1)

    goOnline()
    await off.replayPending('acc')
    expect(dav.calls).toEqual([`PUT a.ics ${t.etag}`])
    expect(onServer('a')).toMatchObject({ title: 'Buy oat milk', done: true, due })
  })

  it('ticks it off on the task as it is now, when it was changed elsewhere meanwhile', async () => {
    const t = serverTask('a', 'Buy milk')
    show(t)
    await tasks.setTaskDone('acc', t, true)
    changeElsewhere('a', 'Buy milk and bread')

    goOnline()
    await off.replayPending('acc')
    // Refused for the old version, read again, and made once more on the new one
    expect(dav.calls).toEqual([`PUT a.ics ${t.etag}`, 'GET a.ics', 'PUT a.ics "e2"'])
    expect(onServer('a')).toMatchObject({ title: 'Buy milk and bread', done: true })
    expect(off.useOffline.getState().problems.acc).toBeUndefined()
  })

  it('doesn’t overwrite an edit made elsewhere meanwhile with its own, and says so', async () => {
    const t = serverTask('a', 'Buy milk')
    show(t)
    await tasks.saveTask('acc', t, { title: 'Buy oat milk' })
    changeElsewhere('a', 'Buy milk and bread')

    goOnline()
    await off.replayPending('acc')
    expect(onServer('a')?.title).toBe('Buy milk and bread')
    expect(off.pendingChanges('acc')).toEqual([])
    expect(off.useOffline.getState().problems.acc).toMatchObject([
      {
        label: 'Changed “Buy oat milk”',
        text: 'It was changed elsewhere while you were offline, so your change wasn’t made.'
      }
    ])
  })

  it('says so when the task was deleted elsewhere meanwhile', async () => {
    const t = serverTask('a', 'Buy milk')
    show(t)
    await tasks.setTaskDone('acc', t, true)
    dav.objects.delete(href('a'))

    goOnline()
    await off.replayPending('acc')
    expect(dav.objects.size).toBe(0)
    expect(off.useOffline.getState().problems.acc).toMatchObject([
      { text: 'It was deleted elsewhere meanwhile.' }
    ])
  })

  it('is kept while the server is busy, and dropped when it refuses it for good', async () => {
    const t = serverTask('a', 'Buy milk')
    show(t)
    await tasks.setTaskDone('acc', t, true)
    goOnline()
    dav.fault = () => ({ status: 503, body: '', etag: null, retryAfter: 60 })
    await off.replayPending('acc')
    expect(off.pendingChanges('acc')).toHaveLength(1)
    expect(off.useOffline.getState().problems.acc).toBeUndefined()

    dav.fault = () => ({ status: 403, body: '', etag: null })
    await off.replayPending('acc')
    expect(off.pendingChanges('acc')).toEqual([])
    expect(off.useOffline.getState().problems.acc).toMatchObject([{ text: 'HTTP 403' }])
    expect(onServer('a')?.done).toBe(false)
  })
})

describe('a task deleted offline', () => {
  async function deleteOffline(t: Task): Promise<void> {
    tasks.deleteTask('acc', t)
    const modal = app.useApp.getState().modal as unknown as { onConfirm: () => Promise<void> }
    await modal.onConfirm()
  }

  it('is deleted when back, with the version it was read at', async () => {
    const t = serverTask('a', 'Buy milk')
    show(t)
    await deleteOffline(t)
    expect(shown('a')).toBeUndefined()
    expect(h.toasts).toEqual(['Deleted. You’re offline: it’s deleted in Nextcloud when you’re back.'])

    goOnline()
    await off.replayPending('acc')
    expect(dav.calls).toEqual([`DELETE a.ics ${t.etag}`])
    expect(dav.objects.size).toBe(0)
  })

  it('isn’t deleted when it was changed elsewhere meanwhile', async () => {
    const t = serverTask('a', 'Buy milk')
    show(t)
    await deleteOffline(t)
    changeElsewhere('a', 'Buy milk and bread')

    goOnline()
    await off.replayPending('acc')
    expect(onServer('a')?.title).toBe('Buy milk and bread')
    expect(off.useOffline.getState().problems.acc).toMatchObject([
      { text: 'It was changed elsewhere while you were offline, so it wasn’t deleted.' }
    ])
  })

  it('is fine when it was deleted elsewhere already', async () => {
    const t = serverTask('a', 'Buy milk')
    show(t)
    await deleteOffline(t)
    dav.objects.delete(href('a'))

    goOnline()
    await off.replayPending('acc')
    expect(off.pendingChanges('acc')).toEqual([])
    expect(off.useOffline.getState().problems.acc).toBeUndefined()
  })

  it('drops the edits made to it offline before, sending only the delete', async () => {
    const t = serverTask('a', 'Buy milk')
    show(t)
    await tasks.saveTask('acc', t, { title: 'Buy oat milk' })
    await deleteOffline(shown('a')!)
    expect(off.pendingChanges('acc')).toMatchObject([{ kind: 'task.delete', base: t.etag }])

    goOnline()
    await off.replayPending('acc')
    expect(dav.calls).toEqual([`DELETE a.ics ${t.etag}`])
  })
})

describe('a task made offline', () => {
  it('is made once when back, also after a restart in between', async () => {
    show()
    const made = await tasks.createTask('acc', { title: 'Call Anna' })
    expect(made).toMatchObject({ title: 'Call Anna', listHref: LIST })
    expect(shown(made!.uid)).toBeDefined()
    expect(store.peek('acc', 'queue', 'queue')).toMatchObject({
      v: 1,
      changes: [{ kind: 'task.put', op: 'create', label: 'Added “Call Anna”' }]
    })

    await boot('online')
    await off.replayPending('acc')
    expect(dav.calls).toEqual([`PUT ${made!.uid}.ics`])
    expect(onServer(made!.uid)?.title).toBe('Call Anna')

    await boot('online')
    await off.replayPending('acc')
    expect(dav.calls).toHaveLength(1)
  })

  it('is made with what was changed on it offline, in one write', async () => {
    show()
    const made = (await tasks.createTask('acc', { title: 'Call Anna' }))!
    await tasks.setTaskDone('acc', shown(made.uid)!, true)
    expect(off.pendingChanges('acc')).toHaveLength(1)

    goOnline()
    await off.replayPending('acc')
    expect(dav.calls).toEqual([`PUT ${made.uid}.ics`])
    expect(onServer(made.uid)).toMatchObject({ title: 'Call Anna', done: true })
  })

  it('is not made twice when an earlier try had reached the server', async () => {
    show()
    const made = (await tasks.createTask('acc', { title: 'Call Anna' }))!
    goOnline()
    // The server takes it, but the answer is lost on the way
    dav.fault = (req) => {
      if (req.method !== 'PUT') return undefined
      dav.put(req.href, req.body ?? '')
      return new Error('net::ERR_CONNECTION_RESET')
    }
    await off.replayPending('acc')
    expect(off.pendingChanges('acc')).toHaveLength(1)

    dav.fault = () => undefined
    await off.replayPending('acc')
    expect(off.pendingChanges('acc')).toEqual([])
    expect([...dav.objects.keys()]).toEqual([href(made.uid)])
    expect(off.useOffline.getState().problems.acc).toBeUndefined()
  })

  it('keeps a change made after an earlier try had reached the server (not lost to "there already")', async () => {
    show()
    const made = (await tasks.createTask('acc', { title: 'Call Anna' }))!
    goOnline()
    dav.fault = (req) => {
      if (req.method !== 'PUT') return undefined
      dav.put(req.href, req.body ?? '')
      return new Error('net::ERR_CONNECTION_RESET')
    }
    await off.replayPending('acc')
    // Offline again: ticked off, which folds into the making that still waits
    app.useApp.setState((s) => void (s.accounts.acc.status = 'offline'))
    await tasks.setTaskDone('acc', shown(made.uid)!, true)
    expect(off.pendingChanges('acc')).toMatchObject([{ op: 'create' }])

    dav.fault = () => undefined
    goOnline()
    await off.replayPending('acc')
    expect(onServer(made.uid)).toMatchObject({ title: 'Call Anna', done: true })
    expect(off.pendingChanges('acc')).toEqual([])
  })
})

describe('across a restart', () => {
  it('sends a change made before quitting once, after Hubbub starts again', async () => {
    const t = serverTask('a', 'Buy milk')
    show(t)
    await tasks.setTaskDone('acc', t, true)

    await boot('online')
    await off.replayPending('acc')
    expect(dav.calls).toEqual([`PUT a.ics ${t.etag}`])
    expect(onServer('a')?.done).toBe(true)

    await boot('online')
    await off.replayPending('acc')
    expect(dav.calls).toHaveLength(1)
  })
})
