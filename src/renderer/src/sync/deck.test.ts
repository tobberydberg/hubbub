import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OcsResponse } from '@shared/ipc'
import { fakeOffline, memoryStorage, type FakeOffline } from './offline-test-kit'

// Deck in Hubbub against a Deck that behaves as Nextcloud's does: the boards are read with their ETag
// (nothing again when nothing changed), a card is changed over the card as the server has it now (a
// field changed elsewhere meanwhile isn't overwritten), and cards made, changed, moved and deleted
// offline are sent when the server can be reached again.

const h = vi.hoisted(() => ({ toasts: [] as string[] }))

vi.mock('@renderer/store/app', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@renderer/store/app')>()),
  showToast: (text: string) => void h.toasts.push(text)
}))

// Files' own openers (how an attachment opens and downloads): not what these tests are about, and a large
// part of Hubbub to load before each test
const opened = vi.hoisted(() => [] as string[])
vi.mock('./file-browser', () => ({
  openFile: (_a: string, f: { path: string }) => void opened.push(`open ${f.path}`),
  openPlace: (_a: string, p: { path: string }) => void opened.push(`folder ${p.path}`)
}))
vi.mock('./actions', () => ({ showView: (_a: string, v: string) => void opened.push(`view ${v}`) }))
vi.mock('./files', () => ({
  downloadToComputer: async (_a: string, path: string) => void opened.push(`download ${path}`)
}))
vi.mock('./files-outside', () => ({
  openOnComputer: async (_a: string, f: { path: string }) => void opened.push(`computer ${f.path}`)
}))

interface Req {
  method: string
  path: string
  body?: Record<string, unknown>
  query?: Record<string, unknown>
  ifNoneMatch?: string
}

type RawCard = Record<string, unknown> & { id: number; stackId: number; order: number; archived: boolean }

/** Nextcloud Deck's REST API (one board, two lists and a done list), and its settings */
class FakeDeck {
  calls: string[] = []
  version = 1
  cards = new Map<number, RawCard>()
  stacks = [
    { id: 10, boardId: 1, title: 'To do', order: 0, isDoneColumn: false },
    { id: 20, boardId: 1, title: 'Doing', order: 1, isDoneColumn: false },
    { id: 30, boardId: 1, title: 'Done', order: 2, isDoneColumn: true }
  ]
  config: Record<string, unknown> = { calendar: true }
  acl: Record<string, unknown>[] = []
  labels: Record<string, unknown>[] = [{ id: 5, title: 'Later', color: 'F1DB50' }]
  /** Per card: its attachments, as Deck 1.1 lists them */
  attachments = new Map<number, Record<string, unknown>[]>()
  /** Deck's OCS API for lists (reorder, done list): not in an older Deck */
  ocsStacks = true
  /** What the next upload answers */
  uploadAnswer: OcsResponse | null = null
  /** What you may do on the board */
  rights = { PERMISSION_EDIT: true, PERMISSION_MANAGE: true, PERMISSION_SHARE: true }
  down = false
  private ids = 100

  add(stackId: number, title: string, more: Partial<RawCard> = {}): RawCard {
    const id = ++this.ids
    const order = [...this.cards.values()].filter((c) => c.stackId === stackId).length
    const c: RawCard = {
      id,
      stackId,
      title,
      description: '',
      type: 'plain',
      owner: { uid: 'alice', displayname: 'Alice' },
      order,
      archived: false,
      done: null,
      duedate: null,
      labels: [],
      assignedUsers: [],
      ...more
    }
    this.cards.set(id, c)
    this.version++
    return c
  }

  /** A file shared with a card (uploaded, or from Files) */
  attach(cardId: number, path: string): Record<string, unknown> {
    const list = this.attachments.get(cardId) ?? []
    const a = {
      id: 60 + list.length,
      cardId,
      type: 'file',
      data: path.split('/').pop(),
      createdAt: 1796851859 + list.length,
      createdBy: 'alice',
      deletedAt: 0,
      extendedData: { path, fileid: 900 + list.length, filesize: 10, mimetype: 'text/plain' }
    }
    this.attachments.set(cardId, [...list, a])
    return a
  }

  /** Deck's upload (through the main process) */
  upload(cardId: number, name: string): OcsResponse {
    if (this.uploadAnswer) return this.uploadAnswer
    return { ok: true, status: 200, data: this.attach(cardId, `/Deck/${name}`), headers: {} }
  }

  /** Someone changes a card elsewhere */
  change(id: number, fields: Record<string, unknown>): void {
    Object.assign(this.cards.get(id)!, fields)
    this.version++
  }

  private inStack(stackId: number): RawCard[] {
    return [...this.cards.values()]
      .filter((c) => c.stackId === stackId && !c.archived)
      .sort((a, b) => a.order - b.order)
  }

  async handle(req: Req): Promise<OcsResponse> {
    const ok = (data: unknown, headers: Record<string, string> = {}): OcsResponse => ({
      ok: true,
      status: 200,
      data: structuredClone(data),
      headers
    })
    const no = (status: number): OcsResponse => ({
      ok: false,
      status,
      data: null,
      headers: {},
      error: `HTTP ${status}`
    })
    if (this.down) return { ok: false, status: 0, data: null, headers: {}, error: 'fetch failed' }
    const path = req.path
      .replace('/index.php/apps/deck/api/v1.1', 'v1.1:')
      .replace('/ocs/v2.php/apps/files_sharing/api/v1/shares', 'shares:')
      .replace('/index.php/apps/deck/api/v1.0', '')
      .replace('/ocs/v2.php/apps/deck/api/v1.0', 'ocs:')
    this.calls.push(`${req.method} ${path}${req.ifNoneMatch ? ` ${req.ifNoneMatch}` : ''}`)
    const etag = `"v${this.version}"`
    const board = {
      id: 1,
      title: 'deck-plans',
      color: '0082c9',
      archived: false,
      owner: { uid: 'alice', displayname: 'Alice' },
      permissions: this.rights,
      acl: this.acl,
      labels: this.labels,
      users: [{ uid: 'bob', displayname: 'Bob' }],
      settings: { calendar: true },
      ETag: `v${this.version}`
    }
    if (path === 'ocs:/config') return req.method === 'GET' ? ok(this.config) : no(405)
    const setting = /^ocs:\/config\/(.+)$/.exec(path)
    if (setting) {
      this.config[setting[1]] = req.body?.value
      return ok(req.body?.value)
    }
    if (req.method === 'GET' && path === '/boards') {
      if (req.ifNoneMatch === etag) return { ok: true, status: 304, data: null, headers: {} }
      return ok([board], { etag })
    }
    if (req.method === 'GET' && path === '/boards/1') return ok(board, { etag })
    const att = /^v1\.1:\/boards\/1\/stacks\/\d+\/cards\/(\d+)\/attachments(?:\/(\w+)\/(\d+))?$/.exec(path)
    if (att) {
      const list = this.attachments.get(Number(att[1])) ?? []
      if (req.method === 'GET') return ok(list)
      const gone = list.find((a) => a.type === att[2] && a.id === Number(att[3]))
      if (!gone) return no(404)
      this.attachments.set(
        Number(att[1]),
        list.filter((a) => a !== gone)
      )
      return ok(gone)
    }
    if (path === 'shares:' && req.method === 'POST') {
      const b = req.body ?? {}
      if (b.shareType !== 12) return no(400)
      return ok(this.attach(Number(b.shareWith), String(b.path)))
    }
    const label = /^\/boards\/1\/labels(?:\/(\d+))?$/.exec(path)
    if (label) {
      if (!this.rights.PERMISSION_MANAGE) return no(403)
      const b = req.body ?? {}
      const taken = this.labels.some((l) => l.title === b.title && l.id !== Number(label[1]))
      if (req.method !== 'DELETE' && taken) return no(400)
      if (req.method === 'POST') {
        const made = { id: 40 + this.labels.length, title: b.title, color: b.color, boardId: 1 }
        this.labels.push(made)
        this.version++
        return ok(made)
      }
      const l = this.labels.find((x) => x.id === Number(label[1]))
      if (!l) return no(404)
      if (req.method === 'PUT') Object.assign(l, { title: b.title, color: b.color })
      else {
        this.labels = this.labels.filter((x) => x !== l)
        for (const c of this.cards.values())
          c.labels = (c.labels as { id: number }[]).filter((x) => x.id !== l.id)
      }
      this.version++
      return ok(l)
    }
    const ocsStack = /^ocs:\/stacks\/(\d+)\/(reorder|done)$/.exec(path)
    if (ocsStack) {
      if (!this.ocsStacks) return no(404)
      if (!this.rights.PERMISSION_MANAGE) return no(403)
      const stack = this.stacks.find((x) => x.id === Number(ocsStack[1]))!
      if (ocsStack[2] === 'done') {
        const on = !!req.body?.isDone
        if (on) for (const x of this.stacks) x.isDoneColumn = false
        stack.isDoneColumn = on
        if (on)
          for (const c of this.cards.values())
            if (c.stackId === stack.id && !c.done) c.done = '2026-12-09T10:00:00Z'
      } else {
        // As Deck does: the place it ends up, the others numbered again around it
        const rest = [...this.stacks].sort((a, b) => a.order - b.order).filter((x) => x !== stack)
        rest.splice(Number(req.body?.order), 0, stack)
        rest.forEach((x, i) => (x.order = i))
      }
      this.version++
      return ok(null)
    }
    const restStack = /^\/boards\/1\/stacks\/(\d+)$/.exec(path)
    if (restStack && req.method === 'PUT') {
      const stack = this.stacks.find((x) => x.id === Number(restStack[1]))!
      Object.assign(stack, { title: req.body?.title, order: Number(req.body?.order) })
      this.version++
      return ok(stack)
    }
    const acl = /^\/boards\/1\/acl(?:\/(\d+))?$/.exec(path)
    if (acl) {
      if (!this.rights.PERMISSION_SHARE) return no(403)
      const b = req.body ?? {}
      const rights = {
        permissionEdit: !!b.permissionEdit,
        permissionShare: !!b.permissionShare,
        permissionManage: !!b.permissionManage
      }
      if (req.method === 'POST') {
        const who = String(b.participant)
        const entry = {
          id: 200 + this.acl.length,
          type: b.type,
          participant: { uid: who, displayname: who.toUpperCase(), type: b.type },
          ...rights
        }
        this.acl.push(entry)
        this.version++
        return ok(entry)
      }
      const entry = this.acl.find((x) => x.id === Number(acl[1]))
      if (!entry) return no(404)
      if (req.method === 'PUT') Object.assign(entry, rights)
      else this.acl = this.acl.filter((x) => x !== entry)
      this.version++
      return ok(entry)
    }
    if (req.method === 'GET' && path === '/boards/1/stacks')
      return ok(this.stacks.map((s) => ({ ...s, cards: this.inStack(s.id) })))
    const m = /^\/boards\/1\/stacks\/(\d+)\/cards(?:\/(\d+))?(\/reorder)?$/.exec(path)
    if (!m) return no(404)
    const stackId = Number(m[1])
    if (req.method === 'POST') {
      const b = req.body ?? {}
      return ok(
        this.add(stackId, String(b.title), {
          order: Number(b.order),
          description: b.description ?? '',
          duedate: b.duedate ?? null
        })
      )
    }
    const c = this.cards.get(Number(m[2]))
    if (!c) return no(404)
    if (req.method === 'GET') return ok(c)
    if (req.method === 'DELETE') {
      this.cards.delete(c.id)
      this.version++
      return ok(c)
    }
    if (m[3]) {
      // As Deck does: the list in the path is where it goes, the others are numbered again around it
      const order = Number(req.body?.order)
      const rest = this.inStack(stackId).filter((x) => x.id !== c.id)
      rest.splice(order, 0, c)
      c.stackId = stackId
      rest.forEach((x, i) => (x.order = i))
      this.version++
      return ok(rest)
    }
    const b = req.body ?? {}
    if (b.archived === true && c.archived) return no(400)
    Object.assign(c, {
      title: b.title,
      description: b.description,
      duedate: b.duedate,
      done: b.done ?? null,
      stackId,
      ...('archived' in b ? { archived: b.archived } : {})
    })
    this.version++
    return ok(c)
  }
}

type Offline = typeof import('./offline')
type Deck = typeof import('./deck')
type Board = typeof import('./deck-board')
type Attachments = typeof import('./deck-attachments')
type App = typeof import('@renderer/store/app')

let store: FakeOffline
let server: FakeDeck
let off: Offline
let deck: Deck
let board2: Board
let attach: Attachments
let app: App

async function boot(status: 'online' | 'offline'): Promise<void> {
  vi.resetModules()
  vi.stubGlobal('window', {
    hubbub: {
      offline: store,
      ocs: (req: Req) => server.handle(req),
      deckAttachments: {
        upload: async (_a: string, card: { cardId: number }, name: string) =>
          server.upload(card.cardId, name),
        download: async () => '/Downloads/x'
      },
      app: { openNextcloud: async () => undefined }
    },
    addEventListener: () => undefined,
    dispatchEvent: () => true
  })
  off = await import('./offline')
  deck = await import('./deck')
  board2 = await import('./deck-board')
  attach = await import('./deck-attachments')
  app = await import('@renderer/store/app')
  app.useApp.setState((s) => {
    s.networkOnline = true
    s.accounts.acc = {
      status,
      view: 'room',
      info: { userId: 'alice', serverUrl: 'https://cloud.example.test/' },
      rooms: {},
      caps: { deck: { apiVersions: ['1.0', '1.1'] } }
    } as never
  })
}

const goOnline = (): void => app.useApp.setState((s) => void (s.accounts.acc.status = 'online'))
const goOffline = (): void => app.useApp.setState((s) => void (s.accounts.acc.status = 'offline'))
const state = (): ReturnType<Deck['deckOf']> => deck.deckOf('acc')
const titles = (stackId: number): string[] =>
  (state().stacks[1] ?? []).find((s) => s.id === stackId)?.cards.map((c) => c.title) ?? []
const cardNamed = (title: string) =>
  (state().stacks[1] ?? []).flatMap((s) => s.cards).find((c) => c.title === title)!
const serverTitles = (stackId: number): string[] =>
  [...server.cards.values()]
    .filter((c) => c.stackId === stackId && !c.archived)
    .sort((a, b) => a.order - b.order)
    .map((c) => String(c.title))

/** Deck shows the board, as read while online */
async function openBoard(): Promise<void> {
  goOnline()
  await deck.loadBoards('acc')
  deck.showBoard('acc', 1)
  await vi.advanceTimersByTimeAsync(0)
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.stubGlobal('navigator', { onLine: true })
  vi.stubGlobal('localStorage', memoryStorage())
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  h.toasts = []
  store = fakeOffline()
  server = new FakeDeck()
  server.add(10, 'Plan')
  server.add(10, 'Write')
  server.add(20, 'Review')
  await boot('online')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('reading', () => {
  it('reads the boards with their ETag, and nothing again until one changed', async () => {
    expect(deck.hasDeck('acc')).toBe(true)
    await openBoard()
    expect(state().boards.map((b) => b.title)).toEqual(['deck-plans'])
    expect(titles(10)).toEqual(['Plan', 'Write'])
    expect(state().boards[0].users.map((u) => u.uid)).toEqual(['alice', 'bob'])
    server.calls = []
    await deck.loadBoards('acc')
    expect(server.calls).toEqual([`GET /boards "v${server.version}"`])
    // Changed elsewhere: the board shown is read again
    server.add(20, 'Ship')
    server.calls = []
    await deck.loadBoards('acc')
    expect(server.calls).toContain('GET /boards/1/stacks')
    expect(titles(20)).toEqual(['Review', 'Ship'])
  })

  it('shows what was kept on this computer when the server can’t be reached', async () => {
    await openBoard()
    await vi.advanceTimersByTimeAsync(1500)
    await boot('offline')
    deck.showBoard('acc', 1)
    await deck.loadBoards('acc')
    expect(state().boards.map((b) => b.title)).toEqual(['deck-plans'])
    expect(titles(10)).toEqual(['Plan', 'Write'])
    expect(off.useOffline.getState().cached.acc).toContain('deck')
  })

  it('links a board and a card in Deck on the web', () => {
    expect(deck.deckWebLink('acc')).toBe('https://cloud.example.test/apps/deck/')
    expect(deck.deckWebLink('acc', 1, 7)).toBe('https://cloud.example.test/apps/deck/board/1/card/7')
    expect(deck.deckWebLink('acc', 1, -3)).toBe('https://cloud.example.test/apps/deck/board/1')
  })
})

describe('changing a card', () => {
  it('writes the change over the card as the server has it, keeping what changed elsewhere', async () => {
    await openBoard()
    const plan = cardNamed('Plan')
    server.change(plan.id, { description: 'Written elsewhere' })
    server.calls = []
    expect(
      await deck.saveCard('acc', 1, plan, { title: 'Plan it', due: Date.parse('2026-12-20T10:00:00Z') })
    ).toBe(true)
    expect(server.calls).toEqual([
      `GET /boards/1/stacks/10/cards/${plan.id}`,
      `PUT /boards/1/stacks/10/cards/${plan.id}`
    ])
    expect(server.cards.get(plan.id)).toMatchObject({
      title: 'Plan it',
      description: 'Written elsewhere',
      duedate: '2026-12-20T10:00:00.000Z'
    })
    expect(cardNamed('Plan it').description).toBe('Written elsewhere')
  })

  it('doesn’t overwrite a field changed elsewhere meanwhile, and says so', async () => {
    await openBoard()
    const plan = cardNamed('Plan')
    server.change(plan.id, { title: 'Plan B' })
    server.calls = []
    expect(await deck.saveCard('acc', 1, plan, { title: 'Plan A' })).toBe(false)
    expect(server.calls.filter((c) => c.startsWith('PUT'))).toEqual([])
    expect(server.cards.get(plan.id)?.title).toBe('Plan B')
    expect(h.toasts.join()).toMatch(/changed elsewhere/)
  })

  it('archives a card, and brings it back', async () => {
    await openBoard()
    const write = cardNamed('Write')
    await deck.archiveCard('acc', 1, write, true)
    expect(server.cards.get(write.id)?.archived).toBe(true)
    await deck.archiveCard('acc', 1, { ...write, archived: true }, false)
    expect(server.cards.get(write.id)?.archived).toBe(false)
  })

  it('marks a card done from Tasks, through Deck', async () => {
    await openBoard()
    const review = cardNamed('Review')
    expect(await deck.setDeckCardDone('acc', 1, 20, review.id, true)).toBe(true)
    expect(server.cards.get(review.id)?.done).toBeTruthy()
    server.calls = []
    // Already so: nothing written
    expect(await deck.setDeckCardDone('acc', 1, 20, review.id, true)).toBe(true)
    expect(server.calls.filter((c) => c.startsWith('PUT'))).toEqual([])
  })
})

describe('moving cards', () => {
  it('moves a card to another list, asking Deck by the list it goes to', async () => {
    await openBoard()
    const plan = cardNamed('Plan')
    server.calls = []
    await deck.moveCardTo('acc', 1, plan.id, 20, 0)
    expect(server.calls).toEqual([`PUT /boards/1/stacks/20/cards/${plan.id}/reorder`])
    expect(titles(20)).toEqual(['Plan', 'Review'])
    expect(serverTitles(20)).toEqual(['Plan', 'Review'])
    // Into the done list it's done
    await deck.moveCardTo('acc', 1, plan.id, 30, 0)
    expect(cardNamed('Plan').done).not.toBeNull()
    // Where it is already: nothing
    server.calls = []
    await deck.moveCardTo('acc', 1, plan.id, 30, 0)
    expect(server.calls).toEqual([])
  })
  it('isn’t undone by a read of the board begun before the move', async () => {
    await openBoard()
    const plan = cardNamed('Plan')
    // The board is being read, and answers only after the card was moved
    let release!: () => void
    const held = new Promise<void>((r) => (release = r))
    const answer = server.handle.bind(server)
    server.handle = async (req) => {
      if (req.method === 'GET' && req.path.endsWith('/boards/1/stacks')) {
        const res = await answer(req)
        await held
        return res
      }
      return answer(req)
    }
    const reading = deck.loadBoard('acc', 1)
    await vi.advanceTimersByTimeAsync(0)
    await deck.moveCardTo('acc', 1, plan.id, 20, 0)
    release()
    await reading
    expect(titles(20)).toEqual(['Plan', 'Review'])
    // … and read again a moment later, as the server has it now
    server.handle = answer
    await vi.advanceTimersByTimeAsync(2000)
    expect(titles(20)).toEqual(['Plan', 'Review'])
  })
})

describe('offline', () => {
  it('makes, changes and moves a card offline, and sends it as one when the connection is back', async () => {
    await openBoard()
    goOffline()
    server.calls = []
    const id = await deck.createCard('acc', 1, 10, 'Buy milk')
    expect(id).toBeLessThan(0)
    expect(titles(10)).toEqual(['Plan', 'Write', 'Buy milk'])
    await deck.saveCard('acc', 1, cardNamed('Buy milk'), { description: 'Two litres' })
    await deck.moveCardTo('acc', 1, id!, 20, 0)
    expect(titles(20)).toEqual(['Buy milk', 'Review'])
    expect(server.calls).toEqual([])
    // One change waits: making it, with what was changed
    const queue = off.pendingChanges('acc')
    expect(queue).toHaveLength(1)
    expect(queue[0]).toMatchObject({
      kind: 'deck.card',
      op: 'create',
      data: { stackId: 20, order: 0, fields: { title: 'Buy milk', description: 'Two litres' } }
    })
    goOnline()
    await off.replayPending('acc')
    expect(server.calls[0]).toBe('POST /boards/1/stacks/20/cards')
    const made = [...server.cards.values()].find((c) => c.title === 'Buy milk')!
    expect(made).toMatchObject({ description: 'Two litres', stackId: 20 })
    // Shown with its own id now
    expect(cardNamed('Buy milk').id).toBe(made.id)
    expect(off.pendingChanges('acc')).toEqual([])
  })

  it('sends a change made offline over the card as it is then, and reports one that clashes', async () => {
    await openBoard()
    goOffline()
    const plan = cardNamed('Plan')
    const write = cardNamed('Write')
    await deck.saveCard('acc', 1, plan, { title: 'Plan offline' })
    await deck.saveCard('acc', 1, write, { description: 'Notes' })
    await deck.moveCardTo('acc', 1, write.id, 20, 1)
    expect(off.pendingChanges('acc').map((c) => c.kind)).toEqual(['deck.card', 'deck.card', 'deck.move'])
    // Meanwhile, elsewhere
    server.change(plan.id, { title: 'Plan elsewhere' })
    server.change(write.id, { title: 'Write it' })
    goOnline()
    await off.replayPending('acc')
    expect(server.cards.get(plan.id)?.title).toBe('Plan elsewhere')
    expect(server.cards.get(write.id)).toMatchObject({ title: 'Write it', description: 'Notes', stackId: 20 })
    expect(off.useOffline.getState().problems.acc?.map((p) => p.label)).toEqual([
      'Changed the card “Plan offline”'
    ])
    expect(off.pendingChanges('acc')).toEqual([])
  })

  it('takes back a card made offline and deleted before it was sent', async () => {
    await openBoard()
    goOffline()
    const id = await deck.createCard('acc', 1, 10, 'Oops')
    await deck.removeCard('acc', 1, cardNamed('Oops'))
    expect(titles(10)).toEqual(['Plan', 'Write'])
    expect(off.pendingChanges('acc')).toEqual([])
    expect(id).toBeLessThan(0)
  })

  it('deletes a card offline, and finds it gone already without a fuss', async () => {
    await openBoard()
    goOffline()
    const write = cardNamed('Write')
    await deck.removeCard('acc', 1, write)
    expect(titles(10)).toEqual(['Plan'])
    server.cards.delete(write.id)
    goOnline()
    await off.replayPending('acc')
    expect(off.pendingChanges('acc')).toEqual([])
    expect(off.useOffline.getState().problems.acc ?? []).toEqual([])
  })

  it('needs the connection for lists, tags and comments', async () => {
    await openBoard()
    goOffline()
    expect(await deck.createStack('acc', 1, 'Later')).toBe(false)
    expect(h.toasts.join()).toMatch(/needs a connection/)
  })
})

describe('sharing a board', () => {
  const board = () => state().boards[0]
  const confirm = async (): Promise<void> => {
    const modal = app.useApp.getState().modal
    if (modal?.type !== 'confirm') throw new Error('No confirmation asked')
    await modal.onConfirm()
  }

  it('shares a board to see only, changes what they may do, and stops sharing', async () => {
    await openBoard()
    expect(board().shares).toEqual([])
    expect(await board2.shareBoard('acc', board(), 0, 'bob')).toBe(true)
    expect(server.acl).toMatchObject([
      { type: 0, participant: { uid: 'bob' }, permissionEdit: false, permissionManage: false }
    ])
    expect(board().shares?.map((s) => s.who.uid)).toEqual(['bob'])
    expect(board().shared).toBe(true)
    // Read again: the people to assign cards to changed
    expect(server.calls).toContain('GET /boards/1')

    const bob = board().shares![0]
    expect(await board2.changeShare('acc', board(), bob, { edit: true, share: false, manage: true })).toBe(
      true
    )
    expect(server.acl[0]).toMatchObject({
      permissionEdit: true,
      permissionShare: false,
      permissionManage: true
    })
    expect(board().shares![0]).toMatchObject({ edit: true, manage: true })

    board2.unshareBoard('acc', board(), board().shares![0])
    expect(server.acl).toHaveLength(1)
    await confirm()
    expect(server.acl).toEqual([])
    expect(board().shares).toEqual([])
    expect(board().shared).toBe(false)
  })

  it('shows what a share allowed again when Deck refuses the change', async () => {
    server.acl.push({
      id: 7,
      type: 1,
      participant: { uid: 'sales', displayname: 'Sales' },
      permissionEdit: false,
      permissionShare: false,
      permissionManage: false
    })
    await openBoard()
    server.rights = { PERMISSION_EDIT: true, PERMISSION_MANAGE: false, PERMISSION_SHARE: false }
    const sales = board().shares![0]
    expect(await board2.changeShare('acc', board(), sales, { edit: true, share: false, manage: false })).toBe(
      false
    )
    expect(board().shares![0].edit).toBe(false)
    expect(h.toasts.join()).toMatch(/didn’t work/)
  })

  it('needs the connection', async () => {
    await openBoard()
    goOffline()
    expect(await board2.shareBoard('acc', board(), 1, 'sales')).toBe(false)
    expect(server.acl).toEqual([])
    expect(h.toasts.join()).toMatch(/needs a connection/)
  })
})

describe('a board’s lists', () => {
  const lists = () => sortStacksOf(state().stacks[1] ?? [])
  const serverLists = () => [...server.stacks].sort((a, b) => a.order - b.order).map((x) => x.title)
  const sortStacksOf = (stacks: { title: string; order: number }[]) =>
    [...stacks].sort((a, b) => a.order - b.order).map((x) => x.title)

  it('moves a list, as Deck numbers them', async () => {
    await openBoard()
    expect(await board2.moveStackTo('acc', 1, 30, 0)).toBe(true)
    expect(lists()).toEqual(['Done', 'To do', 'Doing'])
    expect(serverLists()).toEqual(['Done', 'To do', 'Doing'])
    expect(server.calls).toContain('PUT ocs:/stacks/30/reorder')
    // Where it is already: nothing sent
    server.calls = []
    expect(await board2.moveStackTo('acc', 1, 30, 0)).toBe(false)
    expect(server.calls).toEqual([])
  })

  it('writes each list’s place in a Deck without the API to move one', async () => {
    server.ocsStacks = false
    await openBoard()
    expect(await board2.moveStackTo('acc', 1, 10, 2)).toBe(true)
    expect(serverLists()).toEqual(['Doing', 'Done', 'To do'])
    expect(lists()).toEqual(['Doing', 'Done', 'To do'])
  })

  it('puts the lists back when Deck refuses', async () => {
    await openBoard()
    server.rights = { PERMISSION_EDIT: true, PERMISSION_MANAGE: false, PERMISSION_SHARE: false }
    expect(await board2.moveStackTo('acc', 1, 30, 0)).toBe(false)
    expect(lists()).toEqual(['To do', 'Doing', 'Done'])
    expect(h.toasts.join()).toMatch(/didn’t work/)
  })

  it('sets the board’s done list, and reads the cards Deck marked done', async () => {
    await openBoard()
    const doing = state().stacks[1].find((x) => x.id === 20)!
    expect(await board2.setDoneList('acc', doing, true)).toBe(true)
    expect(state().stacks[1].map((x) => [x.title, x.doneColumn])).toEqual([
      ['To do', false],
      ['Doing', true],
      ['Done', false]
    ])
    expect(cardNamed('Review').done).not.toBeNull()
    expect(await board2.setDoneList('acc', state().stacks[1][1], false)).toBe(true)
    expect(server.stacks.every((x) => !x.isDoneColumn)).toBe(true)
  })
})

describe('a board’s tags', () => {
  const board = () => state().boards[0]
  const tagsOf = (title: string) => cardNamed(title).labels.map((l) => `${l.title}:${l.color}`)

  it('reads the board for its tags when its dialog opens (the list of boards hasn’t them)', async () => {
    await openBoard()
    deck.patch('acc', (a) => ({ boards: a.boards.map((b) => ({ ...b, labels: [] })) }))
    board2.openBoardDialog('acc', { kind: 'tags', boardId: 1 })
    await vi.advanceTimersByTimeAsync(0)
    expect(state().dialog).toEqual({ kind: 'tags', boardId: 1 })
    expect(board().labels.map((l) => l.title)).toEqual(['Later'])
    board2.openBoardDialog('acc', null)
    expect(state().dialog).toBeNull()
  })

  it('makes a tag, and refuses a name the board has already', async () => {
    await openBoard()
    const made = await board2.createTag('acc', 1, '  Urgent ', 'FF7A66')
    expect(made).toMatchObject({ title: 'Urgent', color: 'FF7A66' })
    expect(board().labels.map((l) => l.title)).toEqual(['Later', 'Urgent'])
    expect(await board2.createTag('acc', 1, 'later', '31CC7C')).toBeNull()
    expect(h.toasts.pop()).toMatch(/has a tag called “later” already/)
    expect(server.labels).toHaveLength(2)
  })

  it('renames and recolours a tag on the board and on its cards', async () => {
    server.add(10, 'Tagged', { labels: [{ id: 5, title: 'Later', color: 'F1DB50' }] })
    await openBoard()
    const later = board().labels[0]
    expect(await board2.updateTag('acc', 1, later, { title: 'Someday' })).toBe(true)
    expect(await board2.updateTag('acc', 1, board().labels[0], { color: '317CCC' })).toBe(true)
    expect(server.labels[0]).toMatchObject({ title: 'Someday', color: '317CCC' })
    expect(board().labels[0]).toMatchObject({ title: 'Someday', color: '317CCC' })
    expect(tagsOf('Tagged')).toEqual(['Someday:317CCC'])
    // Nothing changed: nothing sent
    server.calls = []
    expect(await board2.updateTag('acc', 1, board().labels[0], { title: 'Someday ' })).toBe(false)
    expect(server.calls).toEqual([])
  })

  it('shows the tag as it was when Deck refuses the change', async () => {
    server.add(10, 'Tagged', { labels: [{ id: 5, title: 'Later', color: 'F1DB50' }] })
    await openBoard()
    server.rights = { PERMISSION_EDIT: true, PERMISSION_MANAGE: false, PERMISSION_SHARE: false }
    expect(await board2.updateTag('acc', 1, board().labels[0], { title: 'Never' })).toBe(false)
    expect(board().labels[0].title).toBe('Later')
    expect(tagsOf('Tagged')).toEqual(['Later:F1DB50'])
  })

  it('deletes a tag, asking first and saying how many cards have it, and takes it off them', async () => {
    server.add(10, 'Tagged', { labels: [{ id: 5, title: 'Later', color: 'F1DB50' }] })
    await openBoard()
    board2.deleteTag('acc', 1, board().labels[0])
    const modal = app.useApp.getState().modal
    if (modal?.type !== 'confirm') throw new Error('No confirmation asked')
    expect(modal.body).toMatch(/comes off the card that has it/)
    await modal.onConfirm()
    expect(server.labels).toEqual([])
    expect(board().labels).toEqual([])
    expect(tagsOf('Tagged')).toEqual([])
  })
})

describe('a card’s attachments', () => {
  const listed = (cardId: number) =>
    (attach.useDeckAttachments.getState().byCard[`acc/${cardId}`] ?? []).map((a) => a.name)
  const file = (name: string, size = 10): File =>
    new File([new Uint8Array(size)], name, { type: 'text/plain' })

  it('reads them, uploads from the computer and attaches from Files, counting them on the card', async () => {
    await openBoard()
    const plan = cardNamed('Plan')
    server.attach(plan.id, '/Deck/old.txt')
    await attach.loadAttachments('acc', 1, plan)
    expect(listed(plan.id)).toEqual(['old.txt'])
    expect(cardNamed('Plan').attachments).toBe(1)

    expect(await attach.uploadAttachments('acc', 1, cardNamed('Plan'), [file('notes.txt')])).toBe(1)
    expect(
      await attach.attachFromFiles('acc', 1, cardNamed('Plan'), [
        { path: '/Documents/spec.pdf', name: 'spec.pdf', folder: false, hasPreview: false, shareable: true }
      ])
    ).toBe(1)
    // Newest first
    expect(listed(plan.id)).toEqual(['spec.pdf', 'notes.txt', 'old.txt'])
    expect(cardNamed('Plan').attachments).toBe(3)
    expect(attach.useDeckAttachments.getState().uploading[`acc/${plan.id}`]).toEqual([])
  })

  it('says when a file is too big, for Hubbub or for the server, and what else went wrong', async () => {
    await openBoard()
    const plan = cardNamed('Plan')
    const big = file('huge.iso')
    Object.defineProperty(big, 'size', { value: 2 * 1024 ** 3 })
    expect(await attach.uploadAttachments('acc', 1, plan, [big])).toBe(0)
    expect(h.toasts.pop()).toMatch(/too big to upload from Hubbub/)
    server.uploadAnswer = { ok: false, status: 413, data: null, headers: {}, error: 'HTTP 413' }
    expect(await attach.uploadAttachments('acc', 1, plan, [file('big.zip')])).toBe(0)
    expect(h.toasts.pop()).toMatch(/bigger than the server takes/)
    server.uploadAnswer = { ok: false, status: 400, data: null, headers: {}, error: 'Invalid file name' }
    expect(await attach.uploadAttachments('acc', 1, plan, [file('x.txt')])).toBe(0)
    expect(h.toasts.pop()).toMatch(/couldn’t be attached: Invalid file name/)
    expect(server.attachments.get(plan.id)).toBeUndefined()
  })

  it('takes one off the card, asking first', async () => {
    await openBoard()
    const plan = cardNamed('Plan')
    server.attach(plan.id, '/Deck/a.txt')
    server.attach(plan.id, '/Deck/b.txt')
    await attach.loadAttachments('acc', 1, plan)
    const a = attach.useDeckAttachments.getState().byCard[`acc/${plan.id}`]!.find((x) => x.name === 'a.txt')!
    attach.removeAttachment('acc', 1, cardNamed('Plan'), a)
    const modal = app.useApp.getState().modal
    if (modal?.type !== 'confirm') throw new Error('No confirmation asked')
    expect(modal.body).toMatch(/stays in Files/)
    await modal.onConfirm()
    expect(listed(plan.id)).toEqual(['b.txt'])
    expect(server.attachments.get(plan.id)?.map((x) => x.data)).toEqual(['b.txt'])
    expect(cardNamed('Plan').attachments).toBe(1)
  })

  it('opens one as Files does, a folder in Files, and downloads one Deck keeps itself through Deck', async () => {
    await openBoard()
    const plan = cardNamed('Plan')
    server.attach(plan.id, '/Deck/a.txt')
    await attach.loadAttachments('acc', 1, plan)
    const [a] = attach.useDeckAttachments.getState().byCard[`acc/${plan.id}`]!
    opened.length = 0
    attach.openAttachment('acc', 1, plan, a)
    attach.openAttachmentOnComputer('acc', a)
    await attach.downloadAttachment('acc', 1, plan, a)
    attach.openAttachment('acc', 1, plan, { ...a, mime: 'httpd/unix-directory', path: '/Shared' })
    expect(opened).toEqual([
      'open /Deck/a.txt',
      'computer /Deck/a.txt',
      'download /Deck/a.txt',
      'folder /Shared',
      'view files'
    ])
    await attach.downloadAttachment('acc', 1, plan, {
      ...a,
      type: 'deck_file',
      path: undefined,
      name: 'old.txt'
    })
    expect(h.toasts.pop()).toMatch(/“old.txt” is in your Downloads folder/)
  })

  it('needs the connection', async () => {
    await openBoard()
    goOffline()
    expect(await attach.uploadAttachments('acc', 1, cardNamed('Plan'), [file('a.txt')])).toBe(0)
    expect(h.toasts.join()).toMatch(/needs a connection/)
  })
})

describe('your Deck settings', () => {
  it('reads and changes whether boards show in Calendar and Tasks', async () => {
    expect(await deck.loadDeckConfig('acc')).toEqual({ calendar: true })
    expect(await deck.setDeckCalendar('acc', false)).toBe(true)
    expect(server.config.calendar).toBe(false)
    expect(state().config?.calendar).toBe(false)
    await openBoard()
    expect(await deck.setBoardCalendar('acc', state().boards[0], false)).toBe(true)
    expect(server.config['board:1:calendar']).toBe(false)
    expect(state().boards[0].calendar).toBe(false)
  })

  it('keeps the setting as it was when it can’t be changed', async () => {
    await deck.loadDeckConfig('acc')
    goOffline()
    expect(await deck.setDeckCalendar('acc', false)).toBe(false)
    expect(state().config?.calendar).toBe(true)
  })
})
