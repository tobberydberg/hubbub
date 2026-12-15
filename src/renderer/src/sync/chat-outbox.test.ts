import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatMessage } from '@shared/talk-types'
import type { UploadRequest } from '@shared/ipc'
import type { ChatOutboxData } from '@renderer/lib/chat-outbox'
import { fakeOffline, memoryStorage, type FakeOffline } from './offline-test-kit'

// Chat messages written without a connection (text and files) wait in the outbox, in the order written,
// kept across a restart with copies of their files, and go by themselves when the server can be reached:
// once each, also after a try whose answer never came. One the server refuses is held with the reason,
// and the messages after it to the same conversation wait behind it.

const h = vi.hoisted(() => ({
  toasts: [] as string[],
  api: {
    send: null as unknown as ReturnType<
      typeof vi.fn<(token: string, o: Record<string, unknown>) => Promise<unknown>>
    >,
    messages: null as unknown as ReturnType<
      typeof vi.fn<(token: string, q: Record<string, unknown>) => Promise<unknown>>
    >,
    shareFile: null as unknown as ReturnType<
      typeof vi.fn<
        (token: string, path: string, ref: string, meta: Record<string, unknown>) => Promise<unknown>
      >
    >,
    postAttachment: null as unknown as ReturnType<
      typeof vi.fn<
        (
          token: string,
          path: string,
          name: string,
          ref: string,
          meta: Record<string, unknown>
        ) => Promise<unknown>
      >
    >,
    attachmentFolder: null as unknown as ReturnType<
      typeof vi.fn<(token: string, names: string[]) => Promise<{ folder: string }>>
    >
  }
}))

vi.mock('@renderer/api/talk', () => ({
  talk: () => h.api,
  TalkError: class TalkError extends Error {}
}))
vi.mock('@renderer/store/app', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@renderer/store/app')>()),
  showToast: (text: string) => void h.toasts.push(text)
}))
vi.mock('./engine', () => ({
  addAccountState: () => undefined,
  removeAccountState: () => undefined,
  getSync: () => undefined,
  keepUnreadWhileOpen: () => undefined,
  scheduleMarkRead: () => undefined
}))
vi.mock('./threads', () => ({ followAfterReply: () => undefined }))
vi.mock('@renderer/calls/call', () => ({
  requestCall: async () => undefined,
  startCall: async () => undefined
}))

type Offline = typeof import('./offline')
type Outbox = typeof import('./chat-outbox')
type Actions = typeof import('./actions')
type BoxFiles = typeof import('./attachments')
type App = typeof import('@renderer/store/app')
type Attachments = typeof import('@renderer/store/attachments')

let store: FakeOffline
let kept: Storage
let off: Offline
let outbox: Outbox
let actions: Actions
let boxFiles: BoxFiles
let app: App
let att: Attachments
/** The copies the main process keeps, by "<server>|<id>" */
let copies: Map<string, { name: string; size: number }>
let main: {
  keep: ReturnType<typeof vi.fn>
  read: ReturnType<typeof vi.fn>
  drop: ReturnType<typeof vi.fn>
  keepOnly: ReturnType<typeof vi.fn>
  upload: ReturnType<typeof vi.fn<(req: UploadRequest) => Promise<Record<string, unknown>>>>
  filesChange: ReturnType<typeof vi.fn>
}

const nothingNew = { messages: [], lastGiven: null, notModified: true, lastCommonRead: null }
const posted = (o: Record<string, unknown>, id: number): ChatMessage =>
  ({
    id,
    token: 'room1',
    actorType: 'users',
    actorId: 'alice',
    message: o.message,
    messageParameters: [],
    messageType: 'comment',
    systemMessage: '',
    timestamp: id,
    referenceId: o.referenceId
  }) as ChatMessage
const offlineError = (): Error => new Error('net::ERR_INTERNET_DISCONNECTED')

async function boot(status: 'online' | 'offline' = 'offline'): Promise<void> {
  vi.resetModules()
  vi.stubGlobal('localStorage', kept)
  vi.stubGlobal('window', {
    hubbub: {
      offline: store,
      chatOutbox: { keep: main.keep, read: main.read, drop: main.drop, keepOnly: main.keepOnly },
      upload: main.upload,
      onUploadProgress: () => () => undefined,
      filesChange: main.filesChange
    }
  })
  off = await import('./offline')
  outbox = await import('./chat-outbox')
  actions = await import('./actions')
  boxFiles = await import('./attachments')
  app = await import('@renderer/store/app')
  att = await import('@renderer/store/attachments')
  app.useApp.setState((s) => {
    s.networkOnline = true
    s.accounts.acc = {
      status,
      info: { id: 'acc', label: 'Work' },
      rooms: {
        room1: { token: 'room1', displayName: 'Design team' },
        room2: { token: 'room2', displayName: 'Bob Test' }
      },
      roomsLoaded: true,
      caps: {
        features: ['media-caption'],
        config: { attachments: { 'conversation-subfolders': true, folder: '/Talk' } }
      }
    } as never
    const chat = app.emptyChat()
    chat.loaded = true
    chat.newestId = 10
    s.chats = { [app.chatKey('acc', 'room1')]: chat }
  })
  await off.queueReady('acc')
}

const waiting = (): ChatOutboxData[] => outbox.chatOutbox('acc').map((c) => c.data)
const goOnline = async (): Promise<void> => {
  app.useApp.setState((s) => void (s.accounts.acc.status = 'online'))
  await off.replayPending('acc')
}
const picture = (name = 'photo.png', text = 'png'): File => new File([text], name, { type: 'image/png' })

beforeEach(async () => {
  vi.stubGlobal('navigator', { onLine: true })
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  h.toasts = []
  h.api.send = vi.fn(async (_token, o) => posted(o, 20))
  h.api.messages = vi.fn(async () => nothingNew)
  h.api.shareFile = vi.fn(async () => undefined)
  h.api.postAttachment = vi.fn(async () => undefined)
  h.api.attachmentFolder = vi.fn(async () => ({ folder: '/Talk/Design team-room1/alice' }))
  store = fakeOffline()
  kept = memoryStorage()
  copies = new Map()
  main = {
    keep: vi.fn(async (a: string, id: string, name: string, data: ArrayBuffer) => {
      copies.set(`${a}|${id}`, { name, size: data.byteLength })
      return { name, size: data.byteLength }
    }),
    read: vi.fn(async () => new Uint8Array([1, 2, 3])),
    drop: vi.fn(async (a: string, id: string) => void copies.delete(`${a}|${id}`)),
    keepOnly: vi.fn(async (a: string, ids: string[]) => {
      for (const k of [...copies.keys()])
        if (k.startsWith(`${a}|`) && !ids.includes(k.split('|')[1])) copies.delete(k)
      return 0
    }),
    upload: vi.fn(async (req: UploadRequest) => ({ ok: true, status: 201, path: req.remotePath })),
    filesChange: vi.fn(async () => undefined)
  }
  await boot()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('writing without a connection', () => {
  it('keeps text messages in the outbox, in order, with what they go with', async () => {
    await actions.sendMessage('acc', 'room1', ' First ')
    await actions.sendMessage('acc', 'room1', 'Second', { replyTo: 8, silent: true })
    await actions.sendMessage('acc', 'room1', 'In the thread', { threadId: 5 })
    expect(h.api.send).not.toHaveBeenCalled()
    expect(waiting()).toMatchObject([
      { token: 'room1', room: 'Design team', text: 'First' },
      { text: 'Second', replyTo: 8, silent: true },
      { text: 'In the thread', threadId: 5 }
    ])
    expect(off.pendingChanges('acc').map((c) => c.label)).toEqual([
      'Message to Design team',
      'Message to Design team',
      'Message to Design team'
    ])
    // Kept on this computer as the other changes made offline are, in their versioned form
    expect(store.peek('acc', 'queue', 'queue')).toMatchObject({
      v: 1,
      changes: [{ kind: 'chat.send' }, {}, {}]
    })
  })

  it('keeps a copy of each file and sends them when the connection is back, then lets the copies go', async () => {
    const draftKey = 'acc/room1'
    boxFiles.addFiles('acc', 'room1', draftKey, [
      picture(),
      new File(['%PDF'], 'notes.pdf', { type: 'application/pdf' })
    ])
    await vi.waitFor(() => expect(att.filesOf(draftKey).every((f) => f.copy)).toBe(true))
    // Waiting for the connection, not failed, and nothing went to the server
    expect(att.filesOf(draftKey).map((f) => f.upload?.state)).toEqual(['waiting', 'waiting'])
    expect(main.upload).not.toHaveBeenCalled()
    expect(copies.size).toBe(2)

    await boxFiles.sendFiles('acc', 'room1', draftKey, { caption: 'Plans attached' })
    expect(att.filesOf(draftKey)).toEqual([])
    const [message] = waiting()
    expect(message).toMatchObject({
      text: 'Plans attached',
      files: [{ name: 'photo.png' }, { name: 'notes.pdf' }]
    })
    expect(message.files.every((f) => f.copy)).toBe(true)
    // A thumbnail for the picture, from the file itself while Hubbub runs
    expect(outbox.thumbOf(message.files[0].id)).toMatch(/^blob:/)

    await goOnline()
    // Uploaded from the copies (the main process reads them), into the conversation's draft folder
    expect(main.upload.mock.calls.map(([req]) => [req.copy?.name, req.data])).toEqual([
      ['photo.png', undefined],
      ['notes.pdf', undefined]
    ])
    expect(main.upload.mock.calls[0][0].remotePath).toMatch(
      /^\/Talk\/Design team-room1\/alice\/.+-photo\.png$/
    )
    const posts = h.api.postAttachment.mock.calls
    expect(posts.map((c) => c[2])).toEqual(['photo.png', 'notes.pdf'])
    // As one sending, the text with the last file
    expect(posts[0][3]).toMatch(/^hbfiles-[0-9a-f]{16}-1-2-/)
    expect(posts[1][3]).toMatch(/^hbfiles-[0-9a-f]{16}-2-2-/)
    expect(posts[1][4]).toEqual({ caption: 'Plans attached' })
    expect(h.api.send).not.toHaveBeenCalled()
    expect(waiting()).toEqual([])
    expect(copies.size).toBe(0)
  })

  it('makes a file wait as a copy when its upload fails for want of a connection', async () => {
    app.useApp.setState((s) => void (s.accounts.acc.status = 'online'))
    main.upload.mockResolvedValueOnce({ ok: false, status: 0, error: 'The server stopped answering' })
    boxFiles.addFiles('acc', 'room1', 'acc/room1', [picture()])
    await vi.waitFor(() => expect(att.filesOf('acc/room1')[0].copy).toBeDefined())
    expect(att.filesOf('acc/room1')[0].upload?.state).toBe('waiting')
    // Back: it goes up from the copy, which then goes
    boxFiles.uploadWaiting('acc')
    await vi.waitFor(() => expect(att.filesOf('acc/room1')[0].upload?.state).toBe('done'))
    expect(main.upload.mock.calls[1][0].copy).toBeDefined()
    expect(att.filesOf('acc/room1')[0].copy).toBeUndefined()
    expect(copies.size).toBe(0)
  })

  it('says how much is kept past about 500 MB, once each time it goes over, without stopping anything', async () => {
    const MB = 1024 * 1024
    const film = (id: string, size: number) => ({
      id,
      name: `${id}.mov`,
      size,
      file: new File(['x'], `${id}.mov`)
    })
    await outbox.queueMessage('acc', 'room1', { text: '', files: [film('a', 300 * MB)] })
    expect(h.toasts).toEqual([])
    await outbox.queueMessage('acc', 'room1', { text: '', files: [film('b', 300 * MB)] })
    expect(h.toasts).toEqual([
      '600 MB of files wait to be sent. They’re kept on this computer until you’re back online.'
    ])
    // Still over: not said again
    await outbox.queueMessage('acc', 'room1', { text: '', files: [film('c', 100 * MB)] })
    expect(h.toasts).toHaveLength(1)
    expect(waiting()).toHaveLength(3)
    // Below again, then over again: said again
    await outbox.removeWaiting('acc', outbox.chatOutbox('acc')[1].id)
    await outbox.removeWaiting('acc', outbox.chatOutbox('acc')[1].id)
    await outbox.queueMessage('acc', 'room2', { text: '', files: [film('d', 250 * MB)] })
    expect(h.toasts).toHaveLength(2)
    expect(h.toasts[1]).toContain('550 MB')
  })
})

describe('after a restart', () => {
  it('still has the messages and their copies, and sends them once each, in order', async () => {
    await actions.sendMessage('acc', 'room1', 'One')
    await actions.postFiles(
      'acc',
      'room1',
      [{ id: 'p', name: 'photo.png', mime: 'image/png', file: picture() }],
      {
        caption: 'Two'
      }
    )
    await actions.sendMessage('acc', 'room1', 'Three')
    const before = waiting()

    // Quit and start again, still offline
    await boot('offline')
    expect(waiting()).toEqual(before)
    // The picture's thumbnail comes from its copy now
    const file = before[1].files[0]
    expect(await outbox.loadThumb('acc', file)).toMatch(/^blob:/)
    expect(main.read).toHaveBeenCalledWith('acc', file.copy!.id, 'photo.png')

    await goOnline()
    const order = [
      ...h.api.send.mock.calls.map((c) => [c[1].message, c[1].referenceId]),
      ...h.api.postAttachment.mock.calls.map((c) => [c[4].caption, c[3]])
    ]
    expect(order.map((o) => o[0]).sort()).toEqual(['One', 'Three', 'Two'])
    // In the order written: One, the picture with Two, Three
    expect(h.api.send.mock.invocationCallOrder[0]).toBeLessThan(
      h.api.postAttachment.mock.invocationCallOrder[0]
    )
    expect(h.api.postAttachment.mock.invocationCallOrder[0]).toBeLessThan(
      h.api.send.mock.invocationCallOrder[1]
    )
    expect(h.api.send).toHaveBeenCalledTimes(2)
    // With the reference ids they were written with
    expect(h.api.send.mock.calls[0][1].referenceId).toBe(before[0].referenceId)
    expect(waiting()).toEqual([])
    expect(h.toasts).toContain('The 3 changes you made offline are done')
  })

  it('keeps files waiting in a message box, by their copy', async () => {
    vi.useFakeTimers()
    boxFiles.addFiles('acc', 'room1', 'acc/room1', [picture()])
    await vi.waitFor(() => expect(att.filesOf('acc/room1')[0].copy).toBeDefined())
    await vi.advanceTimersByTimeAsync(500)
    vi.useRealTimers()
    await boot('offline')
    const [f] = att.filesOf('acc/room1')
    expect(f).toMatchObject({ name: 'photo.png', mime: 'image/png', upload: { state: 'waiting' } })
    expect(f.copy).toBeDefined()
    expect(f.file).toBeUndefined()
  })

  it('takes away the copies nothing refers to, and keeps the rest', async () => {
    await actions.postFiles('acc', 'room1', [{ id: 'p', name: 'a.png', file: picture('a.png') }])
    boxFiles.addFiles('acc', 'room2', 'acc/room2', [picture('b.png')])
    await vi.waitFor(() => expect(att.filesOf('acc/room2')[0].copy).toBeDefined())
    copies.set('acc|left-over', { name: 'old.png', size: 1 })
    await outbox.cleanCopies()
    expect(main.keepOnly).toHaveBeenCalledTimes(1)
    expect([...copies.values()].map((c) => c.name).sort()).toEqual(['a.png', 'b.png'])
    // Once per start
    await outbox.cleanCopies()
    expect(main.keepOnly).toHaveBeenCalledTimes(1)
  })

  it('keeps every copy of a server whose kept outbox can’t be read', async () => {
    store.get = async () => {
      throw new Error('EIO')
    }
    await outbox.cleanCopies()
    expect(main.keepOnly).not.toHaveBeenCalled()
  })
})

describe('when the connection is back', () => {
  it('sends a message that failed as it was meant: reference id, thread title and "notify nobody" too', async () => {
    app.useApp.setState((s) => void (s.accounts.acc.status = 'online'))
    h.api.send.mockRejectedValueOnce(offlineError()).mockRejectedValueOnce(offlineError())
    await actions.sendMessage('acc', 'room1', 'Kick-off notes', { threadTitle: 'Kick-off', silent: true })
    await vi.waitFor(() => expect(h.api.send).toHaveBeenCalledTimes(2))
    await off.replayPending('acc')
    const first = h.api.send.mock.calls[0][1]
    expect(first).toMatchObject({ message: 'Kick-off notes', threadTitle: 'Kick-off', silent: true })
    // Tried once more at once, then after a while: the same message each time
    await off.replayPending('acc')
    expect(h.api.send).toHaveBeenCalledTimes(3)
    expect(h.api.send.mock.calls.map((c) => c[1])).toEqual([first, first, first])
    expect(waiting()).toEqual([])
  })

  it('stops at a connection error and keeps everything for next time', async () => {
    await actions.sendMessage('acc', 'room1', 'One')
    await actions.sendMessage('acc', 'room2', 'Two')
    h.api.send.mockRejectedValueOnce(offlineError())
    await goOnline()
    expect(h.api.send).toHaveBeenCalledTimes(1)
    expect(waiting().map((d) => d.text)).toEqual(['One', 'Two'])
    expect(off.pendingChanges('acc').every((c) => !c.error)).toBe(true)
  })

  it('doesn’t send a message twice when a try reached the server but its answer didn’t come back', async () => {
    app.useApp.setState((s) => void (s.accounts.acc.status = 'offline'))
    let sentTo: Record<string, unknown> = {}
    h.api.send.mockImplementationOnce(async (_token, o) => {
      sentTo = o
      throw new Error('net::ERR_TIMED_OUT')
    })
    // Online: tried at once, and into the outbox when no answer came; the connection goes meanwhile
    app.useApp.setState((s) => void (s.accounts.acc.status = 'online'))
    const sending = actions.sendMessage('acc', 'room1', 'Lunch?')
    app.useApp.setState((s) => void (s.accounts.acc.status = 'offline'))
    await sending
    expect(waiting()).toMatchObject([{ text: 'Lunch?', tried: true, referenceId: sentTo.referenceId }])

    // The server had it: it comes with what's new, once the connection is back
    h.api.messages.mockResolvedValueOnce({
      messages: [posted(sentTo, 21)],
      lastGiven: 21,
      notModified: false,
      lastCommonRead: null
    })
    await goOnline()
    expect(h.api.messages).toHaveBeenCalledWith('room1', expect.objectContaining({ lookIntoFuture: true }))
    expect(h.api.send).toHaveBeenCalledTimes(1)
    expect(waiting()).toEqual([])
    expect(app.useApp.getState().chats['acc/room1'].ids).toEqual([21])
  })

  it('doesn’t share a file again that went before a try stopped half way', async () => {
    const files = [
      { id: 'a', name: 'a.pdf', file: new File(['a'], 'a.pdf') },
      { id: 'b', name: 'b.pdf', file: new File(['b'], 'b.pdf') }
    ]
    await actions.postFiles('acc', 'room1', files, { caption: 'Both' })
    h.api.postAttachment.mockResolvedValueOnce(undefined).mockRejectedValueOnce(offlineError())
    await goOnline()
    expect(waiting()[0].files.map((f) => [!!f.sent, !!f.uploaded])).toEqual([
      [true, true],
      [false, true]
    ])
    // The first file's copy went once it was sent
    expect(copies.size).toBe(1)

    h.api.postAttachment.mockClear()
    main.upload.mockClear()
    await off.replayPending('acc')
    // Not uploaded again: shared from where it went
    expect(main.upload).not.toHaveBeenCalled()
    expect(h.api.postAttachment.mock.calls.map((c) => c[2])).toEqual(['b.pdf'])
    expect(waiting()).toEqual([])
    expect(copies.size).toBe(0)
  })

  it('sends the text after the files on servers without captions', async () => {
    app.useApp.setState((s) => void (s.accounts.acc.caps = { features: [], config: {} } as never))
    await actions.postFiles('acc', 'room1', [{ id: 'n', name: 'n.pdf', path: '/Documents/n.pdf' }], {
      caption: 'See this',
      threadTitle: 'Plans'
    })
    await goOnline()
    expect(h.api.shareFile.mock.calls[0]).toEqual([
      'room1',
      '/Documents/n.pdf',
      expect.any(String),
      { threadTitle: 'Plans' }
    ])
    expect(h.api.send.mock.calls[0][1]).toMatchObject({ message: 'See this', threadTitle: undefined })
  })

  it('uploads into the Talk folder on servers without draft folders', async () => {
    app.useApp.setState(
      (s) => void (s.accounts.acc.caps = { features: ['media-caption'], config: {} } as never)
    )
    await actions.postFiles('acc', 'room1', [{ id: 'n', name: 'n.pdf', file: new File(['n'], 'n.pdf') }])
    await goOnline()
    expect(main.upload.mock.calls[0][0].remotePath).toBe('/Talk/n.pdf')
    expect(h.api.shareFile.mock.calls[0][1]).toBe('/Talk/n.pdf')
  })
})

describe('when the server refuses one', () => {
  it('holds it with the reason; those after it to the same conversation wait, others go', async () => {
    await actions.postFiles('acc', 'room1', [
      { id: 'big', name: 'film.mov', file: new File(['x'], 'film.mov') }
    ])
    await actions.sendMessage('acc', 'room1', 'After the film')
    await actions.sendMessage('acc', 'room2', 'Elsewhere')
    main.upload.mockResolvedValueOnce({ ok: false, status: 507, error: 'Insufficient Storage' })
    await goOnline()

    const queue = off.pendingChanges('acc')
    expect(queue.map((c) => [c.data && (c.data as ChatOutboxData).text, c.error])).toEqual([
      ['', 'There’s no room left in your Nextcloud for film.mov.'],
      ['After the film', undefined]
    ])
    expect(h.api.send.mock.calls.map((c) => c[1].message)).toEqual(['Elsewhere'])
    expect(h.toasts).toContain(
      'Message to Design team: not done. There’s no room left in your Nextcloud for film.mov.'
    )
    expect(outbox.mustWait('acc', 'room1')).toBe(true)

    // Room again (the quota raised): tried again by hand, both go in order
    await outbox.retryHeld('acc', [queue[0].id])
    expect(h.api.postAttachment.mock.calls.map((c) => c[2])).toEqual(['film.mov'])
    expect(h.api.send.mock.calls.map((c) => c[1].message)).toEqual(['Elsewhere', 'After the film'])
    expect(waiting()).toEqual([])
  })

  it('doesn’t take a conversation missing from the list kept on this computer for gone', async () => {
    await actions.sendMessage('acc', 'room1', 'Hello?')
    // Started offline: the kept list, which doesn't have it (yet), and not the server's
    app.useApp.setState((s) => {
      s.accounts.acc.roomsLoaded = false
      s.accounts.acc.roomsKept = true
      delete s.accounts.acc.rooms.room1
    })
    await goOnline()
    expect(h.api.send.mock.calls.map((c) => c[1].message)).toEqual(['Hello?'])
    expect(waiting()).toEqual([])
  })

  it('holds one to a conversation that’s gone', async () => {
    await actions.sendMessage('acc', 'room1', 'Hello?')
    app.useApp.setState((s) => void delete s.accounts.acc.rooms.room1)
    await goOnline()
    expect(off.pendingChanges('acc')[0].error).toBe('The conversation is gone, or you’re no longer in it.')
    expect(h.api.send).not.toHaveBeenCalled()
  })

  it('holds a text the server refuses, from the start, when it was sent online', async () => {
    app.useApp.setState((s) => void (s.accounts.acc.status = 'online'))
    h.api.send.mockRejectedValueOnce(Object.assign(new Error('Not allowed'), { status: 403 }))
    await actions.sendMessage('acc', 'room1', 'Hi')
    expect(off.pendingChanges('acc')[0]).toMatchObject({ error: 'Not allowed', data: { text: 'Hi' } })
  })
})

describe('taking a message back', () => {
  it('removes it, with its copies and what was uploaded for it', async () => {
    await actions.postFiles('acc', 'room1', [
      { id: 'a', name: 'a.png', file: picture('a.png') },
      {
        id: 'b',
        name: 'b.png',
        upload: { state: 'done', sent: 1, total: 1, path: '/Talk/d/b.png', draft: true }
      }
    ])
    const [c] = outbox.chatOutbox('acc')
    expect(await outbox.removeWaiting('acc', c.id)).toBe(true)
    expect(waiting()).toEqual([])
    expect(copies.size).toBe(0)
    expect(main.filesChange).toHaveBeenCalledWith('acc', { kind: 'delete', path: '/Talk/d/b.png' })
    await goOnline()
    expect(h.api.postAttachment).not.toHaveBeenCalled()
  })

  it('puts it back in its message box to change it: text before what’s there, reply, files', async () => {
    app.useApp.setState((s) => {
      s.chats['acc/room1'].byId[8] = posted({ message: 'Question', referenceId: 'q' }, 8)
      s.drafts['acc/room1'] = 'Half written'
    })
    await actions.postFiles(
      'acc',
      'room1',
      [{ id: 'a', name: 'a.png', mime: 'image/png', file: picture('a.png') }],
      {
        caption: 'Answer',
        replyTo: 8
      }
    )
    const [c] = outbox.chatOutbox('acc')
    expect(await outbox.editWaiting('acc', c.id)).toBe(true)
    expect(waiting()).toEqual([])
    const s = app.useApp.getState()
    expect(s.drafts['acc/room1']).toBe('Answer\nHalf written')
    expect(s.replyTo['acc/room1']?.id).toBe(8)
    const [f] = att.filesOf('acc/room1')
    expect(f).toMatchObject({
      id: 'a',
      name: 'a.png',
      upload: { state: 'waiting' },
      preview: expect.stringMatching(/^blob:/)
    })
    // The copy stays with the file in the box
    expect(f.copy).toEqual(c.data.files[0].copy)
    expect(copies.size).toBe(1)
  })

  it('puts a thread’s message back in the thread’s box', async () => {
    await actions.sendMessage('acc', 'room1', 'In the thread', { threadId: 5 })
    await outbox.editWaiting('acc', outbox.chatOutbox('acc')[0].id)
    expect(app.useApp.getState().drafts['acc/room1#5']).toBe('In the thread')
  })

  it('can’t take back the one being sent', async () => {
    await actions.sendMessage('acc', 'room1', 'Now')
    let release: () => void = () => undefined
    h.api.send.mockImplementationOnce((_t, o) => new Promise((r) => (release = () => r(posted(o, 30)))))
    app.useApp.setState((s) => void (s.accounts.acc.status = 'online'))
    const sending = off.replayPending('acc')
    await vi.waitFor(() => expect(h.api.send).toHaveBeenCalled())
    const [c] = outbox.chatOutbox('acc')
    expect(outbox.useChatOutbox.getState().sending.acc).toBe(c.id)
    expect(await outbox.removeWaiting('acc', c.id)).toBe(false)
    expect(await outbox.editWaiting('acc', c.id)).toBe(false)
    release()
    await sending
    expect(waiting()).toEqual([])
  })

  it('skips one taken back after the round of sending began', async () => {
    await actions.sendMessage('acc', 'room1', 'First')
    await actions.sendMessage('acc', 'room1', 'Second')
    let release: () => void = () => undefined
    h.api.send.mockImplementationOnce((_t, o) => new Promise((r) => (release = () => r(posted(o, 30)))))
    app.useApp.setState((s) => void (s.accounts.acc.status = 'online'))
    const sending = off.replayPending('acc')
    await vi.waitFor(() => expect(h.api.send).toHaveBeenCalled())
    expect(await outbox.removeWaiting('acc', outbox.chatOutbox('acc')[1].id)).toBe(true)
    release()
    await sending
    expect(h.api.send.mock.calls.map((c) => c[1].message)).toEqual(['First'])
    expect(waiting()).toEqual([])
  })
})

describe('a removed server', () => {
  it('leaves no messages or files waiting behind', async () => {
    await actions.sendMessage('acc', 'room1', 'Bye')
    boxFiles.addFiles('acc', 'room2', 'acc/room2', [picture()])
    att.attachFiles('other/room1', [picture('o.png')])
    outbox.forgetChatOutbox('acc')
    expect(off.pendingChanges('acc')).toEqual([])
    expect(Object.keys(att.useAttachments.getState().byDraft)).toEqual(['other/room1'])
  })
})
