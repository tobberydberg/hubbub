import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OcsResponse } from '@shared/ipc'
import type { Note } from '@renderer/api/notes'
import { fakeOffline, memoryStorage, type FakeOffline } from './offline-test-kit'

// Notes written offline: what's typed is kept on this computer at once (also across a restart), and
// saved to Nextcloud Notes when it can be reached, over the version it was typed on. A note changed
// elsewhere meanwhile isn't overwritten: both changes are kept when they're to different lines, else
// what was written becomes a note of its own.

const h = vi.hoisted(() => ({ toasts: [] as string[] }))

vi.mock('@renderer/store/app', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@renderer/store/app')>()),
  showToast: (text: string) => void h.toasts.push(text)
}))
vi.mock('./actions', () => ({ showView: () => undefined }))

interface Req {
  method: string
  path: string
  body?: Partial<Note>
  query?: Record<string, unknown>
  ifMatch?: string
}

/** Nextcloud Notes' API, with its If-Match check */
class FakeNotes {
  notes = new Map<number, Note>()
  calls: string[] = []
  fault: (req: Req) => OcsResponse | Error | undefined = () => undefined
  private n = 0
  private ids = 100

  add(content: string, more: Partial<Note> = {}): Note {
    const id = more.id ?? ++this.ids
    const note: Note = {
      id,
      etag: `e${++this.n}`,
      readonly: false,
      modified: Math.floor(Date.now() / 1000),
      title: content.split('\n')[0] || 'New note',
      category: '',
      favorite: false,
      content,
      ...more
    }
    this.notes.set(id, note)
    return { ...note }
  }

  /** Someone changes the note elsewhere */
  change(id: number, content: string): void {
    Object.assign(this.notes.get(id)!, { content, title: content.split('\n')[0], etag: `e${++this.n}` })
  }

  async handle(req: Req): Promise<OcsResponse> {
    const path = req.path.replace('/index.php/apps/notes/api/v1', '')
    this.calls.push(`${req.method} ${path}${req.ifMatch ? ` ${req.ifMatch}` : ''}`)
    const fault = this.fault(req)
    if (fault instanceof Error) throw fault
    if (fault) return fault
    const ok = (data: unknown, status = 200): OcsResponse => ({
      ok: true,
      status,
      data: structuredClone(data),
      headers: {}
    })
    const no = (status: number): OcsResponse => ({
      ok: false,
      status,
      data: null,
      headers: {},
      error: `HTTP ${status}`
    })
    const id = Number(/\/notes\/(\d+)$/.exec(path)?.[1])
    if (req.method === 'GET' && path === '/notes')
      return ok(
        [...this.notes.values()].map((n) =>
          req.query?.exclude === 'content' ? { ...n, content: undefined } : n
        )
      )
    if (req.method === 'POST') {
      const { id: _id, ...fields } = req.body ?? {}
      return ok(this.add(fields.content ?? '', fields))
    }
    const note = this.notes.get(id)
    if (!note) return no(404)
    if (req.method === 'GET') return ok(note)
    if (req.ifMatch && req.ifMatch.replace(/"/g, '') !== note.etag) return no(412)
    if (req.method === 'DELETE') {
      this.notes.delete(id)
      return ok(null)
    }
    Object.assign(note, req.body, { etag: `e${++this.n}` })
    return ok(note)
  }
}

type Offline = typeof import('./offline')
type Notes = typeof import('./notes')
type NotesStore = typeof import('@renderer/store/notes')
type App = typeof import('@renderer/store/app')

let store: FakeOffline
let server: FakeNotes
let storage: Storage
let off: Offline
let notes: Notes
let ns: NotesStore
let app: App

async function boot(status: 'online' | 'offline'): Promise<void> {
  vi.resetModules()
  vi.stubGlobal('window', {
    hubbub: { offline: store, ocs: (req: Req) => server.handle(req) },
    addEventListener: () => undefined
  })
  off = await import('./offline')
  notes = await import('./notes')
  ns = await import('@renderer/store/notes')
  app = await import('@renderer/store/app')
  app.useApp.setState((s) => {
    s.networkOnline = true
    s.accounts.acc = { status, info: { userId: 'alice' }, rooms: {} } as never
  })
}

const goOnline = (): void => app.useApp.setState((s) => void (s.accounts.acc.status = 'online'))
const goOffline = (): void => app.useApp.setState((s) => void (s.accounts.acc.status = 'offline'))
const state = (): ReturnType<NotesStore['notesOf']> => ns.notesOf('acc')

/** Nextcloud has the note; it was read (and kept on this computer) while online, and is open */
async function openKept(content: string): Promise<Note> {
  const note = server.add(content)
  goOnline()
  await notes.loadNotes('acc')
  await vi.advanceTimersByTimeAsync(0)
  await notes.openNote('acc', note.id)
  goOffline()
  return note
}

/** Typing, and the pause after it that saves */
async function type(id: number, content: string): Promise<void> {
  notes.typeInNote('acc', id, content)
  await vi.advanceTimersByTimeAsync(1200)
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.stubGlobal('navigator', { onLine: true })
  storage = memoryStorage()
  vi.stubGlobal('localStorage', storage)
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  h.toasts = []
  store = fakeOffline()
  server = new FakeNotes()
  // listWithText for the copies kept on this computer
  await boot('offline')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('typing in a note', () => {
  it('saves once after a pause, with everything typed, over the version it was typed on', async () => {
    const note = await openKept('Shopping\nmilk')
    goOnline()
    notes.typeInNote('acc', note.id, 'Shopping\nmilk\nb')
    await vi.advanceTimersByTimeAsync(500)
    notes.typeInNote('acc', note.id, 'Shopping\nmilk\nbr')
    await vi.advanceTimersByTimeAsync(500)
    notes.typeInNote('acc', note.id, 'Shopping\nmilk\nbread')
    expect(state().saving).toBe('waiting')
    // Kept on this computer at once
    expect(ns.noteDraft('acc', note.id)).toEqual({ content: 'Shopping\nmilk\nbread', etag: note.etag })
    server.calls = []
    await vi.advanceTimersByTimeAsync(1200)
    expect(server.calls).toEqual([`PUT /notes/${note.id} "${note.etag}"`])
    expect(server.notes.get(note.id)?.content).toBe('Shopping\nmilk\nbread')
    expect(state().saving).toBe('saved')
    expect(ns.noteDraft('acc', note.id)).toBeUndefined()
  })

  it('saves what was typed while a save was under way next, over the new version', async () => {
    const note = await openKept('Shopping')
    goOnline()
    // The first save is answered only once typing has gone on
    let release!: () => void
    const held = new Promise<void>((r) => (release = r))
    const answer = server.handle.bind(server)
    let first = true
    server.handle = async (req) => {
      if (req.method === 'PUT' && first) {
        first = false
        await held
      }
      return answer(req)
    }
    await type(note.id, 'Shopping\nmilk')
    // … while more is typed
    notes.typeInNote('acc', note.id, 'Shopping\nmilk\nbread')
    release()
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(1200)
    expect(server.notes.get(note.id)?.content).toBe('Shopping\nmilk\nbread')
    const puts = server.calls.filter((c) => c.startsWith('PUT /'))
    expect(puts).toHaveLength(2)
    // The second over the version the first one made, not refused as changed elsewhere
    expect(puts[1]).not.toContain(note.etag)
    expect(h.toasts).toEqual([])
    expect(ns.noteDraft('acc', note.id)).toBeUndefined()
  })
})

describe('a note written in offline', () => {
  it('is kept on this computer, and saved over the version it was typed on when back', async () => {
    const note = await openKept('Shopping\nmilk')
    server.calls = []
    await type(note.id, 'Shopping\nmilk\nbread')
    expect(server.calls).toEqual([])
    expect(state().saving).toBe('offline')
    expect(off.pendingChanges('acc')).toMatchObject([{ kind: 'note.save', base: note.etag }])

    goOnline()
    await off.replayPending('acc')
    expect(server.calls).toEqual([`PUT /notes/${note.id} "${note.etag}"`])
    expect(server.notes.get(note.id)?.content).toBe('Shopping\nmilk\nbread')
    expect(state().saving).toBe('saved')
    expect(ns.noteDraft('acc', note.id)).toBeUndefined()
  })

  it('keeps both changes when it was changed elsewhere meanwhile, on other lines', async () => {
    const note = await openKept('Shopping\nmilk\n\nTodo\nbank')
    await type(note.id, 'Shopping\nmilk\nbread\n\nTodo\nbank')
    server.change(note.id, 'Shopping\nmilk\n\nTodo\nbank\ndentist')

    goOnline()
    await off.replayPending('acc')
    // (and stays so: the text as written isn't saved again over the merged one)
    await vi.advanceTimersByTimeAsync(5000)
    const both = 'Shopping\nmilk\nbread\n\nTodo\nbank\ndentist'
    expect(server.notes.get(note.id)?.content).toBe(both)
    expect(server.notes.size).toBe(1)
    expect(state().open?.content).toBe(both)
    expect(notes.typedText('acc', note.id)).toBeUndefined()
    expect(ns.noteDraft('acc', note.id)).toBeUndefined()
    expect(h.toasts).toContain(
      '“Shopping” was changed elsewhere while you were offline. Both changes are kept.'
    )
  })

  it('becomes a note of its own when the same lines were changed elsewhere', async () => {
    const note = await openKept('Shopping\nmilk')
    await type(note.id, 'Shopping\noat milk')
    server.change(note.id, 'Shopping\nsoy milk')

    goOnline()
    await off.replayPending('acc')
    expect(server.notes.get(note.id)?.content).toBe('Shopping\nsoy milk')
    const copy = [...server.notes.values()].find((n) => n.id !== note.id)
    expect(copy).toMatchObject({ title: 'Shopping (your version)', content: 'Shopping\noat milk' })
    expect(ns.noteDraft('acc', note.id)).toBeUndefined()
  })

  it('becomes a note of its own when it was deleted elsewhere', async () => {
    const note = await openKept('Shopping\nmilk')
    await type(note.id, 'Shopping\nmilk\nbread')
    server.notes.delete(note.id)

    goOnline()
    await off.replayPending('acc')
    expect([...server.notes.values()]).toMatchObject([{ content: 'Shopping\nmilk\nbread' }])
    expect(h.toasts[0]).toMatch(/was deleted elsewhere\. What you wrote is kept as “Shopping”/)
  })

  it('is saved once after a restart, from what was kept on this computer', async () => {
    const note = await openKept('Shopping\nmilk')
    await type(note.id, 'Shopping\nmilk\nbread')

    await boot('online')
    server.calls = []
    await off.replayPending('acc')
    expect(server.calls).toEqual([`PUT /notes/${note.id} "${note.etag}"`])
    expect(server.notes.get(note.id)?.content).toBe('Shopping\nmilk\nbread')

    await boot('online')
    await off.replayPending('acc')
    expect(server.calls).toHaveLength(1)
  })

  it('is kept while the server is busy', async () => {
    const note = await openKept('Shopping')
    await type(note.id, 'Shopping\nmilk')
    goOnline()
    server.fault = () => ({ ok: false, status: 503, data: null, headers: { 'retry-after': '60' } })
    await off.replayPending('acc')
    expect(off.pendingChanges('acc')).toHaveLength(1)
    expect(ns.noteDraft('acc', note.id)?.content).toBe('Shopping\nmilk')
  })
})

describe('a note made offline', () => {
  it('is made once when back, with its text, and what waits for it takes its new id', async () => {
    await notes.newNote('acc', { content: 'Ideas' })
    const temp = state().open!.id
    expect(temp).toBeLessThan(0)
    await type(temp, 'Ideas\nbike shed')
    const made = state().notes!.find((n) => n.id === temp)!
    await notes.setNoteFavorite('acc', made, true)
    expect(off.pendingChanges('acc')).toHaveLength(1)

    goOnline()
    await off.replayPending('acc')
    const created = [...server.notes.values()]
    expect(created).toMatchObject([{ content: 'Ideas\nbike shed', favorite: true }])
    expect(state().open?.id).toBe(created[0].id)
    expect(state().notes?.map((n) => n.id)).toEqual([created[0].id])
    expect(ns.noteDraft('acc', temp)).toBeUndefined()
  })

  it('changed again after it was made elsewhere, goes to the note it became', async () => {
    await notes.newNote('acc', { content: 'Ideas' })
    const temp = state().open!.id
    goOnline()
    // Made, then a change waits behind it (offline again)
    const replay = off.replayPending('acc')
    await replay
    const id = [...server.notes.keys()][0]
    expect(state().open?.id).toBe(id)
    goOffline()
    await type(id, 'Ideas\nmore')
    goOnline()
    await off.replayPending('acc')
    expect(server.notes.get(id)?.content).toBe('Ideas\nmore')
    expect(server.notes.size).toBe(1)
    expect(temp).toBeLessThan(0)
  })

  it('is never sent when it’s deleted before the connection is back', async () => {
    await notes.newNote('acc', { content: 'Ideas' })
    const made = state().notes![0]
    notes.deleteNote('acc', made)
    ;(app.useApp.getState().modal as unknown as { onConfirm: () => void }).onConfirm()
    await vi.advanceTimersByTimeAsync(0)
    expect(off.pendingChanges('acc')).toEqual([])

    goOnline()
    await off.replayPending('acc')
    expect(server.calls).toEqual([])
  })

  it('is made once after a restart, with the text typed before quitting', async () => {
    await notes.newNote('acc', { content: 'Ideas' })
    const temp = state().open!.id
    await type(temp, 'Ideas\nbike shed')

    await boot('online')
    await off.replayPending('acc')
    expect([...server.notes.values()]).toMatchObject([{ content: 'Ideas\nbike shed' }])
    await boot('online')
    await off.replayPending('acc')
    expect(server.notes.size).toBe(1)
  })
})

describe('a note made offline whose answer was lost', () => {
  /** The server makes the note, and the answer never comes back */
  const loseFirstAnswer = (): void => {
    const answer = server.handle.bind(server)
    let first = true
    server.handle = async (req) => {
      if (req.method === 'POST' && first) {
        first = false
        await answer(req)
        // As a request that ran out of time ends
        return { ok: false, status: 0, data: null, headers: {}, error: 'aborted' }
      }
      return answer(req)
    }
  }

  it('isn’t made twice when it’s tried again', async () => {
    await notes.newNote('acc', { content: 'Ideas' })
    const temp = state().open!.id
    await type(temp, 'Ideas\nbike shed')
    goOnline()
    loseFirstAnswer()
    await off.replayPending('acc')
    expect(server.notes.size).toBe(1)
    expect(off.pendingChanges('acc')).toHaveLength(1)

    await off.replayPending('acc')
    expect([...server.notes.values()]).toMatchObject([{ content: 'Ideas\nbike shed' }])
    expect(off.pendingChanges('acc')).toEqual([])
    expect(state().open?.id).toBe([...server.notes.keys()][0])
  })

  it('isn’t made twice after a restart either, and gets what was typed since', async () => {
    await notes.newNote('acc', { content: 'Ideas' })
    const temp = state().open!.id
    await type(temp, 'Ideas\nbike shed')
    goOnline()
    loseFirstAnswer()
    await off.replayPending('acc')
    goOffline()
    await type(temp, 'Ideas\nbike shed\nred')

    await boot('online')
    await off.replayPending('acc')
    expect(server.notes.size).toBe(1)
    expect([...server.notes.values()][0].content).toBe('Ideas\nbike shed\nred')
  })

  it('is made when the first try didn’t reach the server', async () => {
    await notes.newNote('acc', { content: 'Ideas' })
    goOnline()
    let first = true
    server.fault = (req) =>
      req.method === 'POST' && first
        ? ((first = false),
          { ok: false, status: 0, data: null, headers: {}, error: 'net::ERR_CONNECTION_REFUSED' })
        : undefined
    await off.replayPending('acc')
    expect(server.notes.size).toBe(0)
    await off.replayPending('acc')
    expect(server.notes.size).toBe(1)
  })
})

describe('a note deleted offline', () => {
  it('is deleted when back, and that it was gone already is fine', async () => {
    const one = await openKept('One')
    const two = server.add('Two')
    goOnline()
    await notes.loadNotes('acc')
    goOffline()
    for (const n of [one, two]) {
      notes.deleteNote(
        'acc',
        state().notes!.find((x) => x.id === n.id)!
      )
      ;(app.useApp.getState().modal as unknown as { onConfirm: () => void }).onConfirm()
      await vi.advanceTimersByTimeAsync(0)
    }
    expect(state().notes).toEqual([])
    server.notes.delete(two.id)

    goOnline()
    await off.replayPending('acc')
    expect(server.notes.size).toBe(0)
    expect(off.pendingChanges('acc')).toEqual([])
    expect(off.useOffline.getState().problems.acc).toBeUndefined()
  })
})
