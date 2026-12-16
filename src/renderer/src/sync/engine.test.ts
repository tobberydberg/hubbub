import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ServerNotification } from '@renderer/api/talk'

// The per-server sync loop (connecting, refreshing the conversations, backing off, Nextcloud
// notifications), which conversation is followed, read markers and message notifications, against a
// stand-in for Talk. Every test starts from fresh modules: the engine keeps its loops in module state.

type Fn = (...args: never[]) => unknown

const h = vi.hoisted(() => {
  const kept = new Map<string, string>()
  globalThis.localStorage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
    clear: () => kept.clear()
  } as Storage
  return {
    currentUser: vi.fn<(accountId: string) => Promise<unknown>>(),
    capabilities: vi.fn<(accountId: string) => Promise<unknown>>(),
    rooms: vi.fn<(accountId: string) => Promise<unknown[]>>(),
    notifications: vi.fn<(accountId: string, etag?: string) => Promise<unknown>>(),
    messages: vi.fn<(token: string, query: Record<string, unknown>) => Promise<unknown>>(),
    context: vi.fn<(token: string, id: number, limit: number) => Promise<unknown>>(),
    markRead: vi.fn<(token: string, id: number) => Promise<unknown>>(),
    tags: vi.fn<() => Promise<unknown>>(),
    notify: vi.fn<(opts: Record<string, unknown>, onClick?: () => void) => Promise<void>>(),
    fromServer: vi.fn<(accountId: string, n: Record<string, unknown>) => void>(),
    serverReminder: vi.fn<(accountId: string, n: Record<string, unknown>, fresh: boolean) => Promise<void>>(),
    cacheGet: vi.fn<(accountId: string, bucket: string, key: string) => Promise<unknown>>(),
    discardGone: vi.fn<(accountId: string, rooms: Record<string, unknown>) => void>(),
    cachePut: vi.fn<(accountId: string, bucket: string, key: string, value: unknown) => Promise<void>>(),
    abort: vi.fn<(id: string) => Promise<void>>(),
    setBadge: vi.fn<(n: number, unread: boolean) => Promise<void>>(),
    accountsList: vi.fn<() => Promise<unknown[]>>(),
    missingApps: vi.fn<(accountId: string, has: Record<string, boolean>) => void>(),
    ownStatus: vi.fn<(accountId: string) => Promise<void>>(),
    actions: {
      jumpToMessage: vi.fn(),
      openRoom: vi.fn(),
      openThread: vi.fn(),
      selectAccount: vi.fn()
    },
    focused: true,
    visibility: 'visible',
    listeners: {} as Record<string, (() => void)[]>
  }
})

vi.mock('@renderer/api/talk', () => ({
  talk: (accountId: string) => ({
    currentUser: () => h.currentUser(accountId),
    capabilities: () => h.capabilities(accountId),
    rooms: () => h.rooms(accountId),
    notifications: (etag?: string) => h.notifications(accountId, etag),
    messages: (token: string, query: Record<string, unknown>) => h.messages(token, query),
    context: (token: string, id: number, limit: number) => h.context(token, id, limit),
    markRead: (token: string, id: number) => h.markRead(token, id),
    tags: () => h.tags()
  }),
  setMissingApps: (accountId: string, has: Record<string, boolean>) => h.missingApps(accountId, has),
  TalkError: class TalkError extends Error {
    constructor(
      message: string,
      readonly status: number,
      readonly retryAfterMs?: number
    ) {
      super(message)
    }
  }
}))
const noop = (): undefined => undefined
const later = async (): Promise<undefined> => undefined
vi.mock('./actions', () => ({
  closeGoneRhs: noop,
  jumpToMessage: (...a: unknown[]) => h.actions.jumpToMessage(...a),
  openRoom: (...a: unknown[]) => h.actions.openRoom(...a),
  openThread: (...a: unknown[]) => h.actions.openThread(...a),
  selectAccount: (...a: unknown[]) => h.actions.selectAccount(...a),
  startActivityMemory: noop
}))
vi.mock('./desktop-notify', () => ({
  desktopNotify: (o: Record<string, unknown>, onClick?: () => void) => h.notify(o, onClick),
  kindLabel: (k: string) => `kind:${k}`
}))
vi.mock('./server-notify', () => ({
  notifyFromServer: (a: string, n: Record<string, unknown>) => h.fromServer(a, n)
}))
vi.mock('./event-reminders', () => ({
  serverReminder: (a: string, n: Record<string, unknown>, fresh: boolean) => h.serverReminder(a, n, fresh),
  serverRemindersLeft: () => undefined
}))
vi.mock('./offline', () => ({
  cacheGet: (a: string, b: string, k: string) => h.cacheGet(a, b, k),
  cachePut: async (a: string, b: string, k: string, v: unknown) => void h.cachePut(a, b, k, v),
  startOffline: noop
}))
vi.mock('./features', () => ({ startFeatureWatch: noop, startTalkWatch: noop }))
vi.mock('@renderer/store/downloads', () => ({ startDownloads: noop }))
vi.mock('./statuses', () => ({ startStatuses: noop }))
vi.mock('./call-log', () => ({ startCallLog: noop }))
vi.mock('./status', () => ({
  notePresenceInRooms: noop,
  refreshOwnStatus: (accountId: string) => h.ownStatus(accountId),
  startHeartbeat: noop
}))
vi.mock('./absence', () => ({ loadOwnAbsence: later }))
vi.mock('./visited', () => ({ rememberVisited: noop }))
vi.mock('./threads', () => ({
  followsThread: async () => false,
  initThreadBaseline: noop,
  refreshSubscribedThreads: later,
  scanRecentConversations: later,
  unreadThreads: () => []
}))
vi.mock('./calendar', () => ({
  nextcloudCalendarUrl: () => '',
  openEvent: noop,
  showCalendar: noop,
  upcomingEvents: () => []
}))
vi.mock('./calendar-access', () => ({ calendarOn: () => true }))
vi.mock('./push', async () => {
  const { create } = await import('zustand')
  return { startLivePush: later, usePush: create(() => ({ connected: {} as Record<string, boolean> })) }
})
vi.mock('./focus', () => ({ focusAllows: () => true }))
vi.mock('./recordings', () => ({ isRecordingNotice: () => false, onRecordingNotice: later }))
vi.mock('./deep-link', () => ({ startDeepLinks: noop }))
vi.mock('./attachments', () => ({
  discardGoneDrafts: (a: string, rooms: Record<string, unknown>) => h.discardGone(a, rooms),
  startWaitingFiles: noop
}))
vi.mock('./chat-outbox', () => ({ cleanCopies: async () => undefined }))
vi.mock('@renderer/calls/ringing', () => ({ detectIncomingCalls: noop }))
vi.mock('@renderer/calls/popout-window', () => ({ callWindowFocused: () => false }))

import type { ChatMessage, Room } from '@shared/talk-types'
import { NotificationLevel, RoomType } from '@shared/talk-types'

let engine: typeof import('./engine')
let store: typeof import('@renderer/store/app')
let TalkError: typeof import('@renderer/api/talk').TalkError
let prefs: typeof import('@renderer/store/prefs').usePrefs

const info = (id = 'acc', label = 'Work'): Record<string, unknown> => ({
  id,
  label,
  serverUrl: `https://${id}.example.com`
})
const user = { id: 'alice', displayname: 'Alice' }
const caps = (features: string[] = []): Record<string, unknown> => ({ features, config: {} })
const msg = (id: number, extra: Partial<ChatMessage> = {}): ChatMessage =>
  ({
    id,
    token: 'room1',
    actorType: 'users',
    actorId: 'bob',
    actorDisplayName: 'Bob',
    message: `m${id}`,
    messageParameters: [],
    messageType: 'comment',
    systemMessage: '',
    timestamp: id,
    ...extra
  }) as ChatMessage
const room = (token: string, extra: Partial<Room> = {}): Room =>
  ({
    id: 1,
    token,
    type: RoomType.Group,
    name: token,
    displayName: `Room ${token}`,
    unreadMessages: 0,
    unreadMention: false,
    unreadMentionDirect: false,
    lastReadMessage: 0,
    notificationLevel: NotificationLevel.Default,
    ...extra
  }) as Room
const waiting = (): Promise<never> => new Promise<never>(() => undefined)
const nothingNew = { messages: [], lastGiven: null, notModified: true, lastCommonRead: null }
const app = (): ReturnType<typeof store.useApp.getState> => store.useApp.getState()
const acc = (id = 'acc'): ReturnType<typeof app>['accounts'][string] => app().accounts[id]
const pollsOf = (token: string): Record<string, unknown>[] =>
  h.messages.mock.calls
    .filter(([t, q]) => t === token && q.lookIntoFuture && q.timeout === 30)
    .map((c) => c[1])
const flush = async (): Promise<void> => void (await vi.advanceTimersByTimeAsync(0))

/** Adds a server and lets it connect */
async function connected(id = 'acc', rooms: Room[] = [room('room1')]): Promise<void> {
  h.rooms.mockResolvedValue(rooms)
  engine.addAccountState(info(id) as never)
  await flush()
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.spyOn(Math, 'random').mockReturnValue(0.5) // no spread on the waits
  h.focused = true
  h.visibility = 'visible'
  h.listeners = {}
  for (const f of [
    h.currentUser,
    h.capabilities,
    h.rooms,
    h.notifications,
    h.messages,
    h.context,
    h.markRead,
    h.tags,
    h.notify,
    h.fromServer,
    h.serverReminder,
    h.cacheGet,
    h.cachePut,
    h.discardGone,
    h.abort,
    h.setBadge,
    h.accountsList,
    h.missingApps,
    h.ownStatus,
    ...Object.values(h.actions)
  ] as ReturnType<typeof vi.fn<Fn>>[])
    f.mockReset()
  h.currentUser.mockResolvedValue(user)
  h.capabilities.mockResolvedValue(caps())
  h.rooms.mockResolvedValue([])
  h.notifications.mockResolvedValue({ list: [], etag: 'e0', notModified: false })
  h.messages.mockImplementation(() => waiting())
  h.markRead.mockResolvedValue(undefined)
  h.notify.mockResolvedValue(undefined)
  h.serverReminder.mockResolvedValue(undefined)
  h.cacheGet.mockResolvedValue(undefined)
  h.abort.mockResolvedValue(undefined)
  h.ownStatus.mockResolvedValue(undefined)
  const on = (type: string, fn: () => void): void => void (h.listeners[type] ??= []).push(fn)
  vi.stubGlobal('window', {
    localStorage,
    addEventListener: on,
    hubbub: {
      abortRequest: h.abort,
      app: { focusWindow: later, openExternal: later, setBadge: h.setBadge },
      embed: { close: later },
      accounts: { list: h.accountsList },
      updates: { onStatus: noop }
    }
  })
  vi.stubGlobal('document', {
    hasFocus: () => h.focused,
    get visibilityState() {
      return h.visibility
    },
    addEventListener: on
  })
  // Settings are kept in storage: each test starts with the defaults
  localStorage.clear()
  vi.resetModules()
  engine = await import('./engine')
  store = await import('@renderer/store/app')
  TalkError = (await import('@renderer/api/talk')).TalkError
  prefs = (await import('@renderer/store/prefs')).usePrefs
})

afterEach(() => {
  for (const id of Object.keys(app().accounts)) engine.removeAccountState(id)
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('connecting to a server', () => {
  it('shows it online with its conversations once it answered', async () => {
    expect(h.currentUser).not.toHaveBeenCalled()
    await connected('acc', [room('room1'), room('room2')])
    expect(acc()).toMatchObject({ status: 'online', roomsLoaded: true, user, error: undefined })
    expect(Object.keys(acc().rooms)).toEqual(['room1', 'room2'])
    expect(app().accountOrder).toEqual(['acc'])
  })

  it('shows who you are, as last known, while the server doesn’t answer', async () => {
    h.currentUser.mockReturnValue(waiting())
    h.cacheGet.mockResolvedValue({ user, caps: caps(['threads']) })
    engine.addAccountState(info() as never)
    await flush()
    expect(acc()).toMatchObject({ status: 'connecting', user, caps: caps(['threads']) })
  })

  it('is asked less and less often while it can’t be reached, and as usual again once it answers', async () => {
    h.currentUser.mockRejectedValue(new Error('Network error'))
    engine.addAccountState(info() as never)
    await flush()
    expect(acc()).toMatchObject({ status: 'offline', error: 'Network error', errorStatus: undefined })
    const tries = (): number => h.currentUser.mock.calls.length
    // A server in the background: 30 s, then 60 s, then 120 s
    for (const wait of [30_000, 60_000, 120_000]) {
      const before = tries()
      await vi.advanceTimersByTimeAsync(wait - 1)
      expect(tries()).toBe(before)
      await vi.advanceTimersByTimeAsync(1)
      expect(tries()).toBe(before + 1)
    }
    h.currentUser.mockResolvedValue(user)
    await vi.advanceTimersByTimeAsync(240_000)
    expect(acc().status).toBe('online')
    // Its conversations every 30 s from then on
    h.rooms.mockClear()
    await vi.advanceTimersByTimeAsync(90_000)
    expect(h.rooms).toHaveBeenCalledTimes(3)
  })

  it('refreshes the server you look at every 15 s, the others every 30 s', async () => {
    await connected('acc')
    await connected('other')
    store.setApp({ activeAccountId: 'acc' })
    await vi.advanceTimersByTimeAsync(30_000)
    h.rooms.mockClear()
    await vi.advanceTimersByTimeAsync(60_000)
    const count = (id: string): number => h.rooms.mock.calls.filter(([a]) => a === id).length
    expect(count('acc')).toBe(4)
    expect(count('other')).toBe(2)
  })

  it('waits as long as a busy server asked, whatever else asks for a refresh', async () => {
    await connected()
    h.rooms.mockRejectedValueOnce(new TalkError('Service Unavailable', 503, 600_000))
    await vi.advanceTimersByTimeAsync(30_000)
    expect(acc()).toMatchObject({ status: 'offline', errorStatus: 503 })
    h.rooms.mockClear()
    await engine.getSync('acc')?.poke()
    engine.reconnectAll()
    engine.wakeAll()
    await vi.advanceTimersByTimeAsync(600_000 - 30_000 - 1)
    expect(h.rooms).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(30_001)
    expect(h.currentUser).toHaveBeenCalledTimes(2)
    expect(acc().status).toBe('online')
  })

  it('starts one refresh, however often it is asked for one during it', async () => {
    await connected()
    let answer: (rooms: Room[]) => void = noop
    h.rooms.mockClear().mockReturnValueOnce(new Promise((r) => (answer = r)))
    const sync = engine.getSync('acc')
    const pokes = [sync?.poke(), sync?.poke(), sync?.poke()]
    await flush()
    expect(h.rooms).toHaveBeenCalledTimes(1)
    answer([room('room1')])
    await Promise.all(pokes)
    expect(h.rooms).toHaveBeenCalledTimes(1)
    // And one timer for the next one
    h.rooms.mockClear()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(h.rooms).toHaveBeenCalledTimes(1)
  })

  it('tells you once that you were signed out, not again at every try', async () => {
    h.currentUser.mockRejectedValue(new TalkError('Unauthorized', 401))
    engine.addAccountState(info('acc', 'Work') as never)
    await flush()
    expect(acc()).toMatchObject({ status: 'unauthorized', errorStatus: 401 })
    expect(h.notify).toHaveBeenCalledTimes(1)
    expect(h.notify.mock.calls[0][0].title).toContain('Work')
    // It is still tried (a password set again elsewhere), without telling you again
    await vi.advanceTimersByTimeAsync(20 * 60_000)
    expect(h.currentUser.mock.calls.length).toBeGreaterThan(3)
    expect(acc().status).toBe('unauthorized')
    expect(h.notify).toHaveBeenCalledTimes(1)
  })

  it('tells you again when you are signed out after signing in again', async () => {
    h.currentUser.mockRejectedValueOnce(new TalkError('Unauthorized', 401))
    await connected()
    expect(h.notify).toHaveBeenCalledTimes(1)
    await engine.getSync('acc')?.poke()
    expect(acc().status).toBe('online')
    h.rooms.mockRejectedValueOnce(new TalkError('Unauthorized', 401))
    await vi.advanceTimersByTimeAsync(30_000)
    expect(acc().status).toBe('unauthorized')
    expect(h.notify).toHaveBeenCalledTimes(2)
  })

  it('closes the conversation that is gone from your list', async () => {
    prefs.getState().set({ lastRooms: { acc: 'left' } })
    await connected('acc', [room('room1')])
    expect(acc().activeToken).toBeNull()
  })

  it('stops for good when the server is removed', async () => {
    await connected('acc')
    await connected('other')
    store.setApp((s) => {
      s.activeAccountId = 'acc'
      s.chats['acc/room1'] = store.emptyChat()
    })
    engine.removeAccountState('acc')
    expect(app().accounts.acc).toBeUndefined()
    expect(app().chats['acc/room1']).toBeUndefined()
    expect(app().activeAccountId).toBe('other')
    h.rooms.mockClear()
    h.notifications.mockClear()
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(h.rooms.mock.calls.some(([a]) => a === 'acc')).toBe(false)
    expect(h.notifications.mock.calls.some(([a]) => a === 'acc')).toBe(false)
  })

  it('tries the servers that can’t be reached again at once when asked, and leaves the others', async () => {
    await connected('up')
    h.currentUser.mockImplementation(async (id) => {
      if (id === 'down') throw new Error('offline')
      return user
    })
    await connected('down')
    expect(acc('down').status).toBe('offline')
    h.currentUser.mockClear()
    h.rooms.mockClear()
    engine.reconnectAll()
    await flush()
    expect(h.currentUser.mock.calls).toEqual([['down']])
    expect(h.rooms).not.toHaveBeenCalled()
  })
})

describe('a server without Talk', () => {
  const noTalk = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    features: [],
    config: {},
    talk: false,
    userStatus: true,
    ...extra
  })

  it('is online without conversations, and Talk is never asked', async () => {
    h.capabilities.mockResolvedValue(noTalk())
    await connected('acc')
    expect(acc()).toMatchObject({ status: 'online', roomsLoaded: true, rooms: {}, activeToken: null })
    expect(h.rooms).not.toHaveBeenCalled()
    expect(h.tags).not.toHaveBeenCalled()
    expect(h.missingApps).toHaveBeenCalledWith('acc', { talk: false, userStatus: true })
    // Its status, as with Talk: the User status app is a different one
    expect(h.ownStatus).toHaveBeenCalledWith('acc')
  })

  it('without the User status app, your status isn’t asked for either', async () => {
    h.capabilities.mockResolvedValue(noTalk({ userStatus: false }))
    await connected('acc')
    expect(h.missingApps).toHaveBeenCalledWith('acc', { talk: false, userStatus: false })
    expect(h.ownStatus).not.toHaveBeenCalled()
  })

  it('is asked what it has instead of its conversations, and connects as usual once Talk is there', async () => {
    h.capabilities.mockResolvedValue(noTalk())
    await connected('acc', [room('room1')])
    h.capabilities.mockClear()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(h.capabilities).toHaveBeenCalledTimes(1)
    expect(h.rooms).not.toHaveBeenCalled()
    // Talk installed meanwhile
    h.capabilities.mockResolvedValue(caps())
    await vi.advanceTimersByTimeAsync(30_000)
    expect(acc().status).toBe('online')
    expect(Object.keys(acc().rooms)).toEqual(['room1'])
    expect(acc().caps?.talk).not.toBe(false)
  })

  it('goes on without Talk when Talk is removed, instead of failing', async () => {
    await connected('acc', [room('room1')])
    h.rooms.mockRejectedValue(new TalkError('Not Found', 404))
    h.capabilities.mockResolvedValue(noTalk())
    await vi.advanceTimersByTimeAsync(30_000)
    expect(acc()).toMatchObject({ status: 'online', rooms: {}, error: undefined })
    expect(h.missingApps).toHaveBeenLastCalledWith('acc', { talk: false, userStatus: true })
    // And isn't asked for conversations again
    h.rooms.mockClear()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(h.rooms).not.toHaveBeenCalled()
  })

  it('a conversation list that isn’t found while Talk is still there fails as before', async () => {
    await connected('acc', [room('room1')])
    h.rooms.mockRejectedValue(new TalkError('Not Found', 404))
    await vi.advanceTimersByTimeAsync(30_000)
    expect(acc()).toMatchObject({ status: 'offline', errorStatus: 404 })
  })

  it('shows as offline when it can’t be reached, and signed out when it says so', async () => {
    h.capabilities.mockResolvedValue(noTalk())
    await connected('acc')
    h.capabilities.mockRejectedValue(new TalkError('Unauthorized', 401))
    await vi.advanceTimersByTimeAsync(30_000)
    expect(acc().status).toBe('unauthorized')
  })

  it('still has its Nextcloud notifications checked', async () => {
    h.capabilities.mockResolvedValue(noTalk())
    await connected('acc')
    h.notifications.mockClear()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(h.notifications).toHaveBeenCalledTimes(2)
  })
})

describe('Nextcloud notifications', () => {
  /** The next check, without the push server, while the window is in use */
  const NEXT = 30_000
  const spreed = (id: number, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    notification_id: id,
    app: 'spreed',
    object_type: 'chat',
    object_id: 'room1/1',
    subject: 'Bob mentioned you',
    ...extra
  })

  it('are checked at once on connecting, then every 30 s, with the ETag of the last answer', async () => {
    h.notifications.mockResolvedValueOnce({ list: [], etag: 'e1', notModified: false })
    await connected()
    expect(h.notifications.mock.calls).toEqual([['acc', undefined]])
    await vi.advanceTimersByTimeAsync(NEXT - 1)
    expect(h.notifications).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(h.notifications.mock.calls).toEqual([
      ['acc', undefined],
      ['acc', 'e1']
    ])
  })

  it('refresh the conversations at once when a new Talk notification comes, not for the ones there before', async () => {
    const pushed = async (): Promise<void> => {
      engine.getSync('acc')?.checkNotificationsNow()
      await flush()
    }
    await connected()
    h.notifications.mockResolvedValueOnce({ list: [spreed(5)], etag: 'e1', notModified: false })
    await pushed()
    expect(acc().notifications?.map((n) => n.notification_id)).toEqual([5])
    h.rooms.mockClear()
    h.notifications.mockResolvedValueOnce({ list: [spreed(5), spreed(6)], etag: 'e2', notModified: false })
    await pushed()
    expect(h.rooms).toHaveBeenCalledTimes(1)
    // Newest first
    expect(acc().notifications?.map((n) => n.notification_id)).toEqual([6, 5])
    // Nothing changed: the list stays, nothing is refreshed
    h.rooms.mockClear()
    h.notifications.mockResolvedValueOnce({ list: [], etag: 'e2', notModified: true })
    await pushed()
    expect(h.rooms).not.toHaveBeenCalled()
    expect(acc().notifications).toHaveLength(2)
  })

  it('show a “remind me later” reminder, which opens its message', async () => {
    await connected()
    await vi.advanceTimersByTimeAsync(NEXT)
    h.notifications.mockResolvedValueOnce({
      list: [spreed(9, { object_type: 'reminder', object_id: 'room1/42', message: 'Lunch?' })],
      notModified: false
    })
    await vi.advanceTimersByTimeAsync(NEXT)
    expect(h.notify).toHaveBeenCalledTimes(1)
    const [shown, onClick] = h.notify.mock.calls[0]
    expect(shown).toMatchObject({ body: 'Lunch?', tag: 'reminder/9', kind: 'kind:reminder' })
    onClick?.()
    expect(h.actions.selectAccount).toHaveBeenCalledWith('acc')
    expect(h.actions.jumpToMessage).toHaveBeenCalledWith('acc', 'room1', 42)
  })

  it('don’t show the text of a reminder from a sensitive conversation', async () => {
    await connected('acc', [room('room1', { isSensitive: true })])
    await vi.advanceTimersByTimeAsync(NEXT)
    h.notifications.mockResolvedValueOnce({
      list: [spreed(9, { object_type: 'reminder', object_id: 'room1/42', message: 'Salary talk' })],
      notModified: false
    })
    await vi.advanceTimersByTimeAsync(NEXT)
    expect(h.notify.mock.calls[0][0].body).toBeUndefined()
  })

  it('show no “remind me later” reminders when they are turned off', async () => {
    prefs.getState().set({ notifyMessageReminders: false })
    await connected()
    await vi.advanceTimersByTimeAsync(NEXT)
    h.notifications.mockResolvedValueOnce({
      list: [spreed(9, { object_type: 'reminder', object_id: 'room1/42' })],
      notModified: false
    })
    await vi.advanceTimersByTimeAsync(NEXT)
    expect(h.notify).not.toHaveBeenCalled()
  })

  it('hand calendar reminders to the Reminders window, new ones as new', async () => {
    const dav = (id: number): Record<string, unknown> => ({
      notification_id: id,
      app: 'dav',
      object_type: 'dav',
      object_id: 'abc',
      subject: 'Standup (in 5 minutes)'
    })
    h.notifications.mockResolvedValueOnce({ list: [dav(3)], notModified: false })
    await connected()
    await vi.advanceTimersByTimeAsync(NEXT)
    h.notifications.mockResolvedValueOnce({ list: [dav(3), dav(4)], notModified: false })
    await vi.advanceTimersByTimeAsync(NEXT)
    expect(h.serverReminder.mock.calls.map(([, n, fresh]) => [n.notification_id, fresh])).toEqual([
      [3, false],
      [3, false],
      [4, true]
    ])
  })

  it('hand the server’s other new notifications (Deck, shares, …) to be shown by kind', async () => {
    const deck = { notification_id: 7, app: 'deck', object_type: 'card', object_id: '1', subject: 'Card' }
    h.notifications.mockResolvedValueOnce({ list: [deck], notModified: false })
    await connected()
    await vi.advanceTimersByTimeAsync(NEXT)
    expect(h.fromServer).not.toHaveBeenCalled()
    h.notifications.mockResolvedValueOnce({
      list: [deck, { ...deck, notification_id: 8 }],
      notModified: false
    })
    await vi.advanceTimersByTimeAsync(NEXT)
    expect(h.fromServer.mock.calls.map(([, n]) => n.notification_id)).toEqual([8])
  })

  it('show no reminders that were there before Hubbub started', async () => {
    h.notifications.mockResolvedValueOnce({
      list: [spreed(9, { object_type: 'reminder', object_id: 'room1/42' })],
      notModified: false
    })
    await connected()
    await vi.advanceTimersByTimeAsync(NEXT)
    expect(h.notify).not.toHaveBeenCalled()
  })

  it('are no longer asked for when the server has no notifications app', async () => {
    h.notifications.mockRejectedValueOnce(new TalkError('Not Found', 404))
    await connected()
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    // Not on showing the window either, nor when the server is back after it couldn't be reached
    engine.getSync('acc')?.look()
    store.setApp((s) => void (s.accounts.acc.status = 'offline'))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(acc().status).toBe('online')
    expect(h.notifications).toHaveBeenCalledTimes(1)
  })

  it('go on after other failures', async () => {
    h.notifications.mockRejectedValueOnce(new TalkError('Bad Gateway', 502))
    await connected()
    await vi.advanceTimersByTimeAsync(2 * NEXT)
    expect(h.notifications).toHaveBeenCalledTimes(3)
  })

  it('aren’t asked for while the server can’t be reached', async () => {
    await connected()
    h.notifications.mockClear()
    store.setApp((s) => void (s.accounts.acc.status = 'offline'))
    h.currentUser.mockReturnValue(waiting())
    await vi.advanceTimersByTimeAsync(2 * NEXT)
    expect(h.notifications).not.toHaveBeenCalled()
  })

  it('are checked at once after the computer woke up', async () => {
    await connected()
    h.rooms.mockClear()
    h.notifications.mockClear()
    engine.wakeAll()
    await flush()
    expect(h.notifications).toHaveBeenCalledTimes(1)
    expect(h.rooms).toHaveBeenCalledTimes(1)
  })
})

describe('the conversation that is followed', () => {
  /** A connected server you look at, with room1 open and loaded */
  async function open(features: string[] = []): Promise<void> {
    h.capabilities.mockResolvedValue(caps(features))
    prefs.getState().set({ lastRooms: { acc: 'room1' } })
    await connected('acc', [room('room1'), room('room2')])
    store.setApp((s) => {
      s.activeAccountId = 'acc'
      for (const token of ['room1', 'room2'])
        s.chats[store.chatKey('acc', token)] = { ...store.emptyChat(), loaded: true, newestId: 100 }
    })
  }
  const switchTo = (token: string): void => {
    store.setApp((s) => void (s.accounts.acc.activeToken = token))
    engine.ensureActivePolling()
  }

  it('is the open one, and only that one, after switching', async () => {
    await open()
    engine.ensureActivePolling()
    engine.ensureActivePolling()
    await flush()
    expect(pollsOf('room1')).toHaveLength(1)
    const firstRequest = pollsOf('room1')[0].requestId
    switchTo('room2')
    await flush()
    expect(h.abort).toHaveBeenCalledWith(firstRequest)
    expect(pollsOf('room2')).toHaveLength(1)
    expect(pollsOf('room1')).toHaveLength(1)
  })

  it('is loaded first when it isn’t yet, and then followed from its newest message', async () => {
    await open()
    store.setApp((s) => void delete s.chats['acc/room1'])
    h.messages.mockResolvedValueOnce({
      messages: [msg(120), msg(121)],
      lastGiven: 120,
      notModified: false,
      lastCommonRead: null
    })
    engine.ensureActivePolling()
    await flush()
    expect(h.messages.mock.calls[0][1]).toMatchObject({ lookIntoFuture: false })
    expect(pollsOf('room1')).toEqual([expect.objectContaining({ lastKnownMessageId: 121 })])
  })

  it('isn’t started for a conversation you left while it was loading', async () => {
    await open()
    store.setApp((s) => void delete s.chats['acc/room1'])
    let answer: (v: unknown) => void = noop
    h.messages.mockReturnValueOnce(new Promise((r) => (answer = r)))
    engine.ensureActivePolling()
    await flush()
    switchTo('room2')
    answer({ messages: [msg(120)], lastGiven: 120, notModified: false, lastCommonRead: null })
    await flush()
    expect(pollsOf('room1')).toHaveLength(0)
    expect(pollsOf('room2')).toHaveLength(1)
  })

  it('isn’t started twice when you leave a conversation and come back while it loads', async () => {
    await open()
    store.setApp((s) => void delete s.chats['acc/room1'])
    const answers: ((v: unknown) => void)[] = []
    h.messages.mockImplementation((_t, q) =>
      q.lookIntoFuture ? waiting() : new Promise((r) => answers.push(r))
    )
    engine.ensureActivePolling()
    await flush()
    switchTo('room2')
    switchTo('room1')
    await flush()
    for (const answer of answers)
      answer({ messages: [msg(120)], lastGiven: 120, notModified: false, lastCommonRead: null })
    await flush()
    expect(pollsOf('room1')).toHaveLength(1)
  })

  it('stops while the server can’t be reached, and starts again when it is back', async () => {
    await open()
    engine.ensureActivePolling()
    await flush()
    store.setApp((s) => void (s.accounts.acc.status = 'offline'))
    engine.ensureActivePolling()
    expect(h.abort).toHaveBeenCalledTimes(1)
    store.setApp((s) => void (s.accounts.acc.status = 'online'))
    engine.ensureActivePolling()
    await flush()
    expect(pollsOf('room1')).toHaveLength(2)
  })

  it('starts over after the computer woke up: the request in flight is dead', async () => {
    await open()
    engine.ensureActivePolling()
    await flush()
    engine.wakeAll()
    await flush()
    expect(h.abort).toHaveBeenCalledTimes(1)
    expect(pollsOf('room1')).toHaveLength(2)
  })

  it('follows a native thread open beside it by the thread’s id', async () => {
    await open(['threads'])
    store.setApp((s) => {
      s.chats['acc/room1'].byId[50] = msg(50, { isThread: true, threadId: 50 })
      s.rhs = { type: 'thread', accountId: 'acc', token: 'room1', rootId: 50 }
    })
    h.messages.mockImplementation((_t, q) => (q.lookIntoFuture ? waiting() : Promise.resolve(nothingNew)))
    engine.ensureActivePolling()
    await flush()
    const polls = pollsOf('room1')
    expect(polls).toHaveLength(2)
    expect(polls.map((q) => q.threadId)).toEqual([undefined, 50])
    // Closing the thread stops just its poller
    store.setApp({ rhs: null })
    engine.ensureActivePolling()
    expect(h.abort).toHaveBeenCalledTimes(1)
    expect(h.abort).toHaveBeenCalledWith(polls[1].requestId)
  })

  it('follows nothing while another view than a conversation shows', async () => {
    await open()
    store.setApp((s) => void (s.accounts.acc.view = 'calendar' as never))
    engine.ensureActivePolling()
    await flush()
    expect(pollsOf('room1')).toHaveLength(0)
  })
})

describe('marking the open conversation read', () => {
  async function open(unread = 3): Promise<void> {
    prefs.getState().set({ lastRooms: { acc: 'room1' } })
    await connected('acc', [
      room('room1', { unreadMessages: unread, unreadMention: true, lastReadMessage: 97 })
    ])
    store.setApp((s) => {
      s.activeAccountId = 'acc'
      s.chats['acc/room1'] = { ...store.emptyChat(), loaded: true, newestId: 100 }
    })
  }

  it('marks it read up to its newest message, shortly after it is shown', async () => {
    await open()
    engine.scheduleMarkRead()
    engine.scheduleMarkRead()
    await vi.advanceTimersByTimeAsync(399)
    expect(h.markRead).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(h.markRead.mock.calls).toEqual([['room1', 100]])
    expect(acc().rooms.room1).toMatchObject({ unreadMessages: 0, unreadMention: false, lastReadMessage: 100 })
  })

  it('leaves it unread while the window is in the background', async () => {
    await open()
    h.focused = false
    engine.scheduleMarkRead()
    await vi.advanceTimersByTimeAsync(1000)
    expect(h.markRead).not.toHaveBeenCalled()
    expect(acc().rooms.room1.unreadMessages).toBe(3)
  })

  it('doesn’t ask the server when nothing is unread', async () => {
    await open(0)
    store.setApp((s) => void (s.accounts.acc.rooms.room1.lastReadMessage = 100))
    engine.scheduleMarkRead()
    await vi.advanceTimersByTimeAsync(1000)
    expect(h.markRead).not.toHaveBeenCalled()
  })

  it('leaves a conversation you marked unread as it is until you leave it', async () => {
    await open()
    engine.ensureActivePolling()
    engine.keepUnreadWhileOpen('acc/room1')
    engine.scheduleMarkRead()
    await vi.advanceTimersByTimeAsync(1000)
    expect(h.markRead).not.toHaveBeenCalled()
    // Away and back: read again
    store.setApp((s) => void (s.accounts.acc.activeToken = 'room2'))
    engine.ensureActivePolling()
    store.setApp((s) => void (s.accounts.acc.activeToken = 'room1'))
    engine.ensureActivePolling()
    engine.scheduleMarkRead()
    await vi.advanceTimersByTimeAsync(1000)
    expect(h.markRead).toHaveBeenCalledWith('room1', 100)
  })

  it('marks new messages read as they arrive in the open conversation', async () => {
    await open(0)
    store.setApp((s) => void (s.accounts.acc.rooms.room1.lastReadMessage = 100))
    h.messages
      .mockResolvedValueOnce({
        messages: [msg(101)],
        lastGiven: 101,
        notModified: false,
        lastCommonRead: null
      })
      .mockImplementation(() => waiting())
    engine.ensureActivePolling()
    await vi.advanceTimersByTimeAsync(400)
    expect(h.markRead).toHaveBeenCalledWith('room1', 101)
  })
})

describe('notifications of new messages', () => {
  /** Connected, with `before` as the conversation was; the next refresh brings `after` */
  async function arrives(after: Partial<Room>, before: Partial<Room> = {}): Promise<void> {
    await connected('acc', [room('room1', { lastMessage: msg(10), ...before })])
    h.rooms.mockResolvedValue([room('room1', { unreadMessages: 1, lastMessage: msg(11), ...after })])
    await engine.getSync('acc')?.poke()
  }

  it('tell you of a direct message, and open the conversation when clicked', async () => {
    await arrives({ type: RoomType.OneToOne, displayName: 'Bob' }, { type: RoomType.OneToOne })
    expect(h.notify).toHaveBeenCalledTimes(1)
    const [shown, onClick] = h.notify.mock.calls[0]
    expect(shown).toMatchObject({ title: 'Bob', body: 'm11', tag: 'acc/room1', kind: 'kind:message' })
    onClick?.()
    expect(h.actions.openRoom).toHaveBeenCalledWith('acc', 'room1')
  })

  it('tell you who wrote in a channel when it mentions you', async () => {
    await arrives({ unreadMention: true })
    expect(h.notify.mock.calls[0][0]).toMatchObject({
      title: 'Room room1',
      body: 'Bob: m11',
      kind: 'kind:mention'
    })
  })

  it('stay quiet for a message in a channel that doesn’t mention you', async () => {
    await arrives({})
    expect(h.notify).not.toHaveBeenCalled()
  })

  it('stay quiet for your own message', async () => {
    await arrives({ type: RoomType.OneToOne, lastMessage: msg(11, { actorId: 'alice' }) })
    expect(h.notify).not.toHaveBeenCalled()
  })

  it('stay quiet in a muted conversation', async () => {
    await arrives({ type: RoomType.OneToOne, notificationLevel: NotificationLevel.Never })
    expect(h.notify).not.toHaveBeenCalled()
  })

  it('stay quiet for a message you already see', async () => {
    prefs.getState().set({ lastRooms: { acc: 'room1' } })
    store.setApp({ activeAccountId: 'acc' })
    await arrives({ type: RoomType.OneToOne })
    expect(h.notify).not.toHaveBeenCalled()
  })

  it('stay quiet for what was there when Hubbub started, and for a message seen before', async () => {
    h.rooms.mockResolvedValue([
      room('room1', { type: RoomType.OneToOne, unreadMessages: 4, lastMessage: msg(11) })
    ])
    engine.addAccountState(info() as never)
    await flush()
    await engine.getSync('acc')?.poke()
    expect(h.notify).not.toHaveBeenCalled()
  })

  it('leave the text out for a sensitive conversation', async () => {
    await arrives({ type: RoomType.OneToOne, isSensitive: true })
    expect(h.notify.mock.calls[0][0].body).toBe('New message')
  })

  it('stay quiet when messages are turned off as a kind', async () => {
    prefs.getState().set({ notifyChat: false })
    await arrives({ type: RoomType.OneToOne })
    expect(h.notify).not.toHaveBeenCalled()
  })

  it('stay quiet when notifications are off', async () => {
    prefs.getState().set({ notificationsEnabled: false })
    await arrives({ type: RoomType.OneToOne })
    expect(h.notify).not.toHaveBeenCalled()
  })
})

describe('counting for the badge', () => {
  it('counts every unread direct message, and a channel with a mention as at least one', () => {
    expect(engine.roomMentionCount(room('a', { type: RoomType.OneToOne, unreadMessages: 3 }))).toBe(3)
    expect(engine.roomMentionCount(room('b', { unreadMessages: 5, unreadMention: true }))).toBe(1)
    expect(engine.roomMentionCount(room('c', { unreadMessages: 0, unreadMention: true }))).toBe(1)
    expect(engine.roomMentionCount(room('d', { unreadMessages: 5 }))).toBe(0)
  })

  it('counts a channel’s unread messages you were notified of, not all that are unread', () => {
    const note = (object_id: string, over: Partial<ServerNotification> = {}): ServerNotification => ({
      notification_id: Math.random(),
      app: 'spreed',
      object_type: 'chat',
      object_id,
      subject: '',
      ...over
    })
    const ch = room('ch', { unreadMessages: 14, unreadMention: true, lastReadMessage: 100 })
    const notes = [
      note('ch/101'),
      note('ch/105'),
      note('ch/120'),
      // Read already, another conversation, or not a message
      note('ch/99'),
      note('other/130'),
      note('ch/140', { object_type: 'reminder' }),
      note('ch/141', { app: 'files_sharing' })
    ]
    expect(engine.roomMentionCount(ch, notes)).toBe(3)
    // Never more than is unread, and a mention without its notification is still one
    expect(engine.roomMentionCount({ ...ch, unreadMessages: 2 }, notes)).toBe(2)
    expect(engine.roomMentionCount(ch, [])).toBe(1)
    // A channel without a mention has no number, whatever was notified
    expect(engine.roomMentionCount({ ...ch, unreadMention: false }, notes)).toBe(0)
    const a = { rooms: { ch }, notifications: notes } as never
    expect(engine.accountTotals(a)).toEqual({ mentions: 3, unread: true })
  })

  it('leaves out archived and muted conversations', () => {
    const dm = { type: RoomType.OneToOne, unreadMessages: 3 }
    expect(engine.roomMentionCount(room('a', { ...dm, isArchived: true }))).toBe(0)
    expect(engine.roomMentionCount(room('b', { ...dm, notificationLevel: NotificationLevel.Never }))).toBe(0)
  })

  it('sums a server’s mentions, and says whether anything else is unread', () => {
    const a = {
      rooms: {
        dm: room('dm', { type: RoomType.OneToOne, unreadMessages: 2 }),
        ch: room('ch', { unreadMessages: 7 }),
        muted: room('muted', { unreadMessages: 4, notificationLevel: NotificationLevel.Never })
      }
    } as never
    expect(engine.accountTotals(a)).toEqual({ mentions: 2, unread: true })
    const quiet = { rooms: { muted: room('muted', { unreadMessages: 4, notificationLevel: 3 }) } } as never
    expect(engine.accountTotals(quiet)).toEqual({ mentions: 0, unread: false })
  })
})

describe('starting up', () => {
  async function boot(): Promise<void> {
    h.accountsList.mockResolvedValue([info('acc'), info('other')])
    await engine.bootstrap()
    await flush()
  }

  it('starts every server and opens the one used last', async () => {
    prefs.getState().set({ lastAccountId: 'other' })
    await boot()
    expect(app()).toMatchObject({ initialized: true, activeAccountId: 'other' })
    expect(app().accountOrder).toEqual(['acc', 'other'])
    expect(acc('acc').status).toBe('online')
  })

  it('reconnects at once when the network is back', async () => {
    h.currentUser.mockRejectedValue(new Error('offline'))
    await boot()
    for (const fn of h.listeners.offline) fn()
    expect(app().networkOnline).toBe(false)
    h.currentUser.mockClear().mockResolvedValue(user)
    for (const fn of h.listeners.online) fn()
    await flush()
    expect(app().networkOnline).toBe(true)
    expect(h.currentUser).toHaveBeenCalledTimes(2)
    expect(acc('acc').status).toBe('online')
  })

  it('shows the conversations kept on this computer until the server answers, whose list replaces them', async () => {
    h.cacheGet.mockImplementation(async (_a, bucket, key) =>
      bucket === 'state' && key === 'rooms'
        ? { v: 1, rooms: [room('room1', { unreadMessages: 2 }), room('left'), { token: 'broken' }] }
        : undefined
    )
    h.currentUser.mockRejectedValue(new Error('net::ERR_INTERNET_DISCONNECTED'))
    await boot()
    expect(acc('acc')).toMatchObject({ status: 'offline', roomsLoaded: false, roomsKept: true })
    expect(Object.keys(acc('acc').rooms)).toEqual(['room1', 'left'])
    expect(acc('acc').rooms.room1.unreadMessages).toBe(2)
    // Files waiting in message boxes aren't taken for those of conversations gone
    expect(h.discardGone).not.toHaveBeenCalledWith('acc', expect.anything())

    // The server answers: its list, nothing of the kept one left (a conversation left meanwhile is gone)
    h.currentUser.mockResolvedValue(user)
    h.rooms.mockResolvedValue([room('room1', { lastMessage: msg(9), hasCall: true }), room('new')])
    for (const fn of h.listeners.online) fn()
    await flush()
    expect(acc('acc')).toMatchObject({ status: 'online', roomsLoaded: true, roomsKept: false })
    expect(Object.keys(acc('acc').rooms)).toEqual(['room1', 'new'])
    expect(h.discardGone).toHaveBeenCalledWith('acc', acc('acc').rooms)
    // … and kept for next time, without what was said in it or a call going on
    const kept = h.cachePut.mock.calls.filter((c) => c[0] === 'acc' && c[2] === 'rooms')
    expect(kept).toHaveLength(1)
    const value = kept[0][3] as { v: number; rooms: Room[] }
    expect(value.v).toBe(1)
    expect(value.rooms.map((r) => r.token)).toEqual(['room1', 'new'])
    expect(value.rooms[0]).not.toHaveProperty('lastMessage')
    expect(value.rooms[0]).not.toHaveProperty('hasCall')

    // An unchanged list isn't written again at every refresh
    for (const fn of h.listeners.focus) fn()
    await flush()
    expect(h.cachePut.mock.calls.filter((c) => c[0] === 'acc' && c[2] === 'rooms')).toHaveLength(1)
  })

  it('leaves the server’s list alone when the kept one comes later', async () => {
    let give: (v: unknown) => void = () => undefined
    h.cacheGet.mockImplementation((_a, _b, key) =>
      key === 'rooms' ? new Promise((r) => (give = r)) : Promise.resolve(undefined)
    )
    h.rooms.mockResolvedValue([room('room1')])
    await boot()
    give({ v: 1, rooms: [room('old')] })
    await flush()
    expect(Object.keys(acc('acc').rooms)).toEqual(['room1'])
    expect(acc('acc').roomsKept).toBe(false)
  })

  it('refreshes the server you look at when the window gets the focus', async () => {
    await boot()
    await vi.advanceTimersByTimeAsync(10_000)
    h.rooms.mockClear()
    h.notifications.mockClear()
    for (const fn of h.listeners.focus) fn()
    await flush()
    expect(h.rooms.mock.calls).toEqual([['acc']])
    expect(h.notifications.mock.calls).toEqual([['acc', 'e0']])
    // Not again for a focus right after (the window shown and focused at once)
    for (const fn of h.listeners.focus) fn()
    await flush()
    expect(h.rooms).toHaveBeenCalledTimes(1)
    expect(h.notifications).toHaveBeenCalledTimes(1)
  })

  it('asks every server again at once after the computer slept', async () => {
    await boot()
    h.rooms.mockClear()
    // Asleep for ten minutes: the clock jumps, the timers come late
    vi.setSystemTime(Date.now() + 10 * 60_000)
    // The next wake check (15 s) asks both, the one in the background (every 30 s) too
    await vi.advanceTimersByTimeAsync(14_000)
    expect(h.rooms).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(h.rooms.mock.calls.filter(([a]) => a === 'other')).toHaveLength(1)
    expect(h.rooms.mock.calls.filter(([a]) => a === 'acc').length).toBeGreaterThanOrEqual(1)
  })

  it('follows the open conversation as soon as its server is online', async () => {
    prefs.getState().set({ lastRooms: { acc: 'room1' } })
    h.rooms.mockResolvedValue([room('room1')])
    h.messages.mockImplementation((_t, q) =>
      q.lookIntoFuture
        ? waiting()
        : Promise.resolve({ messages: [msg(5)], lastGiven: 5, notModified: false, lastCommonRead: null })
    )
    await boot()
    expect(pollsOf('room1')).toEqual([expect.objectContaining({ lastKnownMessageId: 5 })])
  })

  it('shows the unread count on the app’s badge', async () => {
    h.rooms.mockResolvedValue([room('dm', { type: RoomType.OneToOne, unreadMessages: 2 })])
    await boot()
    expect(h.setBadge).toHaveBeenLastCalledWith(4, true)
  })
})

describe('how often the servers are asked', () => {
  const MIN = 60_000
  let push: typeof import('./push').usePush
  let pace: typeof import('./pace')
  let call: typeof import('@renderer/store/call').useCall

  /** Two servers, "acc" on screen, both connected and settled */
  async function boot(): Promise<void> {
    push = (await import('./push')).usePush
    // The stand-in for push.ts outlives the test before
    push.setState({ connected: {} })
    pace = await import('./pace')
    call = (await import('@renderer/store/call')).useCall
    h.accountsList.mockResolvedValue([info('acc'), info('other')])
    await engine.bootstrap()
    await flush()
    await vi.advanceTimersByTimeAsync(10_000)
  }
  const count = (fn: { mock: { calls: unknown[][] } }, id = 'acc'): number =>
    fn.mock.calls.filter(([a]) => a === id).length
  /** What's asked for in the next `ms` */
  async function during(ms: number): Promise<{ notifications: number; rooms: number; other: number }> {
    h.notifications.mockClear()
    h.rooms.mockClear()
    await vi.advanceTimersByTimeAsync(ms)
    return { notifications: count(h.notifications), rooms: count(h.rooms), other: count(h.rooms, 'other') }
  }
  function setPush(id: string, connected: boolean): void {
    push.setState((s) => ({ connected: { ...s.connected, [id]: connected } }))
    engine.getSync(id)?.pushChanged(connected)
  }
  function fire(type: string): void {
    for (const fn of h.listeners[type] ?? []) fn()
  }

  it('without the push server, in use: notifications every 30 s, conversations every 15 s', async () => {
    await boot()
    expect(await during(10 * MIN)).toEqual({ notifications: 20, rooms: 40, other: 20 })
  })

  it('without the push server, shown while another app is in use: every 60 s and 30 s', async () => {
    await boot()
    h.focused = false
    fire('blur')
    expect(await during(10 * MIN)).toEqual({ notifications: 10, rooms: 20, other: 20 })
  })

  it('with the push server: notifications only every 5 minutes, conversations every 15 s even without the focus', async () => {
    await boot()
    setPush('acc', true)
    expect(await during(10 * MIN)).toEqual({ notifications: 2, rooms: 40, other: 20 })
    h.focused = false
    fire('blur')
    expect(await during(10 * MIN)).toEqual({ notifications: 2, rooms: 40, other: 20 })
  })

  it('checks the notifications at once when the push server says so', async () => {
    await boot()
    setPush('acc', true)
    await vi.advanceTimersByTimeAsync(MIN)
    h.notifications.mockClear()
    engine.getSync('acc')?.checkNotificationsNow()
    await flush()
    expect(count(h.notifications)).toBe(1)
  })

  it('every 5 minutes while the window is hidden, and everything at once when it shows again', async () => {
    await boot()
    h.visibility = 'hidden'
    fire('visibilitychange')
    // Without the push server the conversations are still read every 30 s, so calls ring
    expect(await during(10 * MIN)).toEqual({ notifications: 2, rooms: 20, other: 20 })
    setPush('acc', true)
    setPush('other', true)
    await during(MIN)
    expect(await during(10 * MIN)).toEqual({ notifications: 2, rooms: 2, other: 2 })
    h.notifications.mockClear()
    h.rooms.mockClear()
    h.visibility = 'visible'
    fire('visibilitychange')
    await flush()
    expect(count(h.notifications)).toBe(1)
    expect(count(h.rooms)).toBe(1)
    // With the push server, notifications come by push
    expect(await during(MIN)).toEqual({ notifications: 0, rooms: 4, other: 2 })
  })

  it('every 5 minutes while the computer isn’t used, with or without the push server, and at once when it is again', async () => {
    await boot()
    setPush('acc', true)
    pace.setComputerIdle(true)
    // The other server has no push server: its conversations are read every 30 s, so calls ring
    expect(await during(10 * MIN)).toEqual({ notifications: 2, rooms: 2, other: 20 })
    h.notifications.mockClear()
    h.rooms.mockClear()
    // A push still checks at once
    engine.getSync('acc')?.checkNotificationsNow()
    await flush()
    expect(count(h.notifications)).toBe(1)
    await vi.advanceTimersByTimeAsync(10_000)
    h.notifications.mockClear()
    h.rooms.mockClear()
    pace.setComputerIdle(false)
    await flush()
    expect(count(h.rooms)).toBe(1)
  })

  it('as usual during a call, though the keyboard and mouse aren’t used', async () => {
    await boot()
    call.setState({ active: { accountId: 'acc', token: 'room1' } as never })
    pace.setComputerIdle(true)
    expect(await during(MIN)).toEqual({ notifications: 2, rooms: 4, other: 2 })
    call.setState({ active: null })
  })

  it('falls back to checking often straight away when the push server goes, and checks once when it is back', async () => {
    await boot()
    setPush('acc', true)
    expect((await during(MIN)).notifications).toBe(0)
    // Gone: the last check was over 30 s ago, so at once, then every 30 s
    setPush('acc', false)
    expect(await during(0)).toMatchObject({ notifications: 1 })
    expect((await during(MIN)).notifications).toBe(2)
    // Back: one check now, then every 5 minutes
    await vi.advanceTimersByTimeAsync(10_000)
    h.notifications.mockClear()
    setPush('acc', true)
    await flush()
    expect(count(h.notifications)).toBe(1)
    expect((await during(4 * MIN)).notifications).toBe(0)
    expect((await during(MIN)).notifications).toBe(1)
  })

  it('asks the server put on screen every 15 s from then on, the one before every 30 s', async () => {
    await boot()
    store.setApp({ activeAccountId: 'other' })
    const next = await during(MIN)
    expect(next.other).toBe(4)
    expect(next.rooms).toBe(2)
  })

  it('refreshes the conversations at once when the notification of a call goes, so the ringing stops', async () => {
    await boot()
    setPush('acc', true)
    const callNotice = {
      notification_id: 7,
      app: 'spreed',
      object_type: 'call',
      object_id: 'room1',
      subject: 'Bob would like to talk with you'
    }
    h.notifications.mockResolvedValueOnce({ list: [callNotice], etag: 'e1', notModified: false })
    engine.getSync('acc')?.checkNotificationsNow()
    await flush()
    await vi.advanceTimersByTimeAsync(10_000)
    h.rooms.mockClear()
    // The call ended: Talk took its notification back
    h.notifications.mockResolvedValueOnce({ list: [], etag: 'e2', notModified: false })
    engine.getSync('acc')?.checkNotificationsNow()
    await flush()
    expect(count(h.rooms)).toBe(1)
  })

  it('asks the server of a call that rings every 5 s, until it stops', async () => {
    await boot()
    h.visibility = 'hidden'
    fire('visibilitychange')
    call.setState({ incoming: [{ accountId: 'acc', token: 'room1', caller: 'Bob', since: Date.now() }] })
    const ringing = await during(MIN)
    expect(ringing.rooms).toBeGreaterThanOrEqual(12)
    expect(ringing.rooms).toBeLessThanOrEqual(13)
    // The other server, without the push server, every 30 s
    expect(ringing.other).toBe(2)
    call.setState({ incoming: [] })
    // Back to every 30 s while hidden without the push server
    expect((await during(5 * MIN)).rooms).toBe(10)
  })

  it('stays within the budget over an hour with nothing new, with the push server', async () => {
    await boot()
    setPush('acc', true)
    setPush('other', true)
    // In use, the window in front
    const used = await during(60 * MIN)
    expect(used.notifications).toBeLessThanOrEqual(15)
    expect(used.rooms).toBeLessThanOrEqual(250)
    // Nobody at the computer
    pace.setComputerIdle(true)
    const idle = await during(60 * MIN)
    expect(idle.notifications).toBeLessThanOrEqual(15)
    expect(idle.rooms).toBeLessThanOrEqual(15)
    expect(idle.other).toBeLessThanOrEqual(15)
  })
})
