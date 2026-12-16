import { t } from '@renderer/i18n'
import type { AccountInfo } from '@shared/ipc'
import { NotificationLevel, RoomType, type ChatMessage, type Room } from '@shared/talk-types'
import { setMissingApps, talk, TalkError, type ServerNotification } from '@renderer/api/talk'
import { detectIncomingCalls } from '@renderer/calls/ringing'
import {
  isCollapsedReply,
  isFullMessage,
  isThreadReply,
  rootOf,
  previewText,
  toRenderable
} from '@renderer/lib/messages'
import {
  chatKey,
  chatRooms,
  hasFeature,
  setApp,
  useApp,
  type AccountState,
  type AppState
} from '@renderer/store/app'
import { unreadInThreads } from '@renderer/lib/unread'
import { isOn } from '@renderer/lib/features'
import { keptRooms, readKeptRooms } from '@renderer/lib/kept-rooms'
import { startFeatureWatch, startTalkWatch } from './features'
import { startDownloads } from '@renderer/store/downloads'
import { startStatuses } from './statuses'
import { startCallLog } from './call-log'
import { useThreadPrefs } from '@renderer/store/threads'
import { usePrefs } from '@renderer/store/prefs'
import { isGroupMessage } from '@renderer/lib/rooms'
import { useCall } from '@renderer/store/call'
import { callWindowFocused } from '@renderer/calls/popout-window'
import {
  closeGoneRhs,
  jumpToMessage,
  openRoom,
  openThread,
  selectAccount,
  startActivityMemory
} from './actions'
import { catchUp, ChatPoller, loadForPolling, loadInitial, loadThread } from './chat'
import { PollLoop } from './poll-loop'
import { retryDelay, watchWake } from './backoff'
import { notePresenceInRooms, refreshOwnStatus, startHeartbeat } from './status'
import { loadOwnAbsence } from './absence'
import { rememberVisited } from './visited'
import {
  followsThread,
  initThreadBaseline,
  refreshSubscribedThreads,
  scanRecentConversations,
  unreadThreads
} from './threads'
import { serverReminder, serverRemindersLeft } from './event-reminders'
import { notifyFromServer } from './server-notify'
import { startLivePush, usePush } from './push'
import { attention, notificationsInterval, PACE, roomsInterval, watchAttention } from './pace'
import { desktopNotify, kindLabel } from './desktop-notify'
import { focusAllows } from './focus'
import { isRecordingNotice, onRecordingNotice } from './recordings'
import { startDeepLinks } from './deep-link'
import { discardGoneDrafts, startWaitingFiles } from './attachments'
import { cleanCopies } from './chat-outbox'
import { cacheGet, cachePut, startOffline } from './offline'

// How often the conversations and notifications are asked for: see pace.ts. A new Talk notification (a
// call, a mention) refreshes the conversations at once.
const THREADS_INTERVAL = 60_000
/** After signing in, conversations are read for threads once the rest has loaded */
const THREADS_FIRST_SCAN = 5_000

// --- Account sync -------------------------------------------------------------

class AccountSync {
  private timer: ReturnType<typeof setTimeout> | null = null
  private stopped = false
  private threadsRefreshedAt = 0
  /** Refreshes that failed in a row: each one doubles the wait before the next (see retryDelay) */
  private failures = 0
  /** The server asked not to be asked again before then (Retry-After on 429 or 503) */
  private notBefore = 0
  /** You were told that this server signed you out; not again until you are signed in again */
  private toldSignedOut = false
  /** The refresh in progress: a poke during it waits for it instead of starting a second one */
  private ticking: Promise<void> | null = null
  /** One loop, however many pushes arrive while a check is under way (see PollLoop) */
  private readonly notificationLoop = new PollLoop(
    () => this.checkNotifications(),
    () => notificationsInterval(this.pushed(), attention())
  )
  private notificationsEtag: string | undefined
  /** Highest notification id seen; null until the first check */
  private lastNotificationId: number | null = null
  /** When the conversations and the notifications were last asked for */
  private roomsAt = 0
  private notificationsAt = 0
  /** When the timer for the next refresh was set */
  private scheduledAt = 0
  /** The server has no notifications app: they aren't asked for again unless the computer wakes */
  private noNotifications = false

  constructor(readonly accountId: string) {}

  async start(): Promise<void> {
    // Coming online checks the notifications at once (see refresh); until then, from time to time
    await this.tick()
    if (!this.noNotifications) this.notificationLoop.start()
  }

  stop(): void {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    this.notificationLoop.stop()
  }

  /** Talk's "remind me later" arrives as a Nextcloud notification for a message */
  private showReminder(n: ServerNotification): void {
    const [token, messageId] = n.object_id.split('/')
    const account = useApp.getState().accounts[this.accountId]
    if (!account || !token) return
    const room = account.rooms[token]
    const prefs = usePrefs.getState()
    if (!prefs.notificationsEnabled || !prefs.notifyMessageReminders) return
    void desktopNotify(
      {
        title: n.subject || t('notices:notifications.reminder'),
        kind: kindLabel('reminder'),
        body: room?.isSensitive ? undefined : n.message,
        silent: !usePrefs.getState().notifySound,
        tag: `reminder/${n.notification_id}`
      },
      () => {
        void window.hubbub.app.focusWindow()
        selectAccount(this.accountId)
        if (messageId) void jumpToMessage(this.accountId, token, Number(messageId))
        else openRoom(this.accountId, token)
      }
    )
  }

  /** False when the server has no notifications to ask for */
  private async checkNotifications(): Promise<boolean> {
    this.notificationsAt = Date.now()
    try {
      if (useApp.getState().accounts[this.accountId]?.status === 'online') {
        const res = await talk(this.accountId).notifications(this.notificationsEtag)
        this.noNotifications = false
        if (!res.notModified) {
          this.notificationsEtag = res.etag
          // Talk takes back the notification of a call when the call ends: then the ringing stops at once,
          // not at the next refresh of the conversations
          const now = new Set(res.list.map((n) => n.notification_id))
          const before = useApp.getState().accounts[this.accountId]?.notifications ?? []
          const callGone = before.some(
            (n) => n.app === 'spreed' && n.object_type === 'call' && !now.has(n.notification_id)
          )
          const list = [...res.list].sort((a, b) => b.notification_id - a.notification_id)
          update(this.accountId, (a) => void (a.notifications = list))
          const last = this.lastNotificationId
          const newTalk =
            last === null ? [] : res.list.filter((n) => n.app === 'spreed' && n.notification_id > last)
          const fresh = newTalk.length > 0
          for (const n of newTalk) {
            if (n.object_type === 'reminder') this.showReminder(n)
            else if (isRecordingNotice(n)) void onRecordingNotice(this.accountId, n)
          }
          // The server's other notifications, for the kinds turned on (Deck, shares, mentions, …)
          if (last !== null)
            for (const n of res.list) if (n.notification_id > last) notifyFromServer(this.accountId, n)
          // Nextcloud's event reminders: new ones show, all are joined to the reminders Hubbub shows
          for (const n of res.list)
            if (n.app === 'dav')
              void serverReminder(this.accountId, n, last !== null && n.notification_id > last)
          serverRemindersLeft(this.accountId, new Set(res.list.map((n) => n.notification_id)))
          this.lastNotificationId = Math.max(last ?? 0, ...res.list.map((n) => n.notification_id))
          if (fresh || callGone) await this.poke()
        }
      }
    } catch (err) {
      // Without the notifications app the regular refresh still runs
      if (err instanceof TalkError && err.status === 404) {
        this.noNotifications = true
        return false
      }
    }
    return true
  }

  /** Checks notifications now (the push server said there's a new one) */
  checkNotificationsNow(): void {
    void this.notificationLoop.now()
  }

  /** Whether the server's push server is connected */
  private pushed(): boolean {
    return !!usePush.getState().connected[this.accountId]
  }

  /** The push server connected (check once now, then rely on it) or went away (back to checking often) */
  pushChanged(connected: boolean): void {
    if (connected && !this.noNotifications && Date.now() - this.notificationsAt >= PACE.fresh)
      void this.notificationLoop.now()
    this.retime()
  }

  /** The window was shown or got the focus: both asked for at once, unless that was just done */
  look(): void {
    if (Date.now() - this.roomsAt >= PACE.fresh) void this.poke()
    if (!this.noNotifications && Date.now() - this.notificationsAt >= PACE.fresh)
      void this.notificationLoop.now()
  }

  /**
   * How often to ask changed (the window, the computer, the server on screen, the push server): the waits
   * under way are made the new length, counted from the last time (at once when that has passed).
   * A server being waited for after failures keeps its wait.
   */
  retime(): void {
    this.notificationLoop.retime()
    if (this.stopped || !this.timer || this.ticking || this.failures > 0 || Date.now() < this.notBefore)
      return
    clearTimeout(this.timer)
    const wait = Math.max(this.scheduledAt + this.roomsWait() - Date.now(), 0)
    this.timer = setTimeout(() => void this.tick(), wait)
  }

  /** The usual wait between refreshes of the conversations */
  private roomsWait(): number {
    const onScreen = useApp.getState().activeAccountId === this.accountId
    const wait = roomsInterval(this.pushed(), attention(), onScreen)
    // While a call rings, asked often, so the ringing stops soon after the caller hangs up
    const ringing = useCall.getState().incoming.some((c) => c.accountId === this.accountId)
    return ringing ? Math.min(wait, PACE.ringing) : wait
  }

  /** Refresh now and restart the timer; not before the time a server asked us to wait until. */
  async poke(): Promise<void> {
    if (this.ticking) return this.ticking
    if (this.stopped || Date.now() < this.notBefore) return
    if (this.timer) clearTimeout(this.timer)
    await this.tick()
  }

  /** The computer woke up: what was in flight is stale, so everything is asked for again */
  wake(): void {
    void this.poke()
    void this.notificationLoop.now()
  }

  private schedule(): void {
    if (this.stopped) return
    if (this.timer) clearTimeout(this.timer)
    // A server that can't be reached is asked less and less often; one that said when, not before then
    const asked = Math.max(this.notBefore - Date.now(), 0)
    this.scheduledAt = Date.now()
    this.timer = setTimeout(
      () => void this.tick(),
      retryDelay(this.roomsWait(), this.failures, { retryAfterMs: asked })
    )
  }

  private tick(): Promise<void> {
    this.ticking ??= this.refresh().finally(() => (this.ticking = null))
    return this.ticking
  }

  private async refresh(): Promise<void> {
    const state = useApp.getState().accounts[this.accountId]
    if (!state) return
    const wasOnline = state.status === 'online'
    if (state.status !== 'online') await this.connect()
    else if (state.caps?.talk === false) await this.recheckApps()
    else await this.refreshRooms()
    this.roomsAt = Date.now()
    // Just connected (at the start, or back after the server couldn't be reached): notifications at once
    const online = useApp.getState().accounts[this.accountId]?.status === 'online'
    if (online && !wasOnline && !this.noNotifications && !this.stopped) void this.notificationLoop.now()
    const active = useApp.getState().activeAccountId === this.accountId
    if (active && Date.now() - this.threadsRefreshedAt > THREADS_INTERVAL) this.refreshThreads()
    this.schedule()
  }

  private async connect(): Promise<void> {
    const api = talk(this.accountId)
    update(this.accountId, (a) => {
      if (a.status !== 'online') a.status = 'connecting'
    })
    try {
      const [user, caps] = await Promise.all([api.currentUser(), api.capabilities()])
      // Talk's and User status's APIs are asked only of a server that has them (see setMissingApps)
      setMissingApps(this.accountId, { talk: caps.talk !== false, userStatus: caps.userStatus !== false })
      update(this.accountId, (a) => {
        a.user = user
        a.caps = caps
        a.error = undefined
        a.errorStatus = undefined
      })
      // Kept for starting without a connection: what the server can do decides which parts show
      void cachePut(this.accountId, 'state', 'session', { user, caps })
      if (caps.talk === false) {
        // Without Talk there are no conversations: the server is there once it says what it has
        this.connected()
      } else {
        // refreshRooms marks the account online, so conversations only open once rooms are known
        await this.refreshRooms()
        initThreadBaseline(this.accountId)
        this.refreshThreads(THREADS_FIRST_SCAN)
        void this.refreshTags()
      }
      if (caps.userStatus !== false) void refreshOwnStatus(this.accountId)
      void loadOwnAbsence(this.accountId)
      void startLivePush(this.accountId)
    } catch (err) {
      this.failed(err)
    }
  }

  /** A server without Talk, connected: online, with no conversations */
  private connected(): void {
    update(this.accountId, (a) => {
      a.rooms = {}
      a.roomsLoaded = true
      a.status = 'online'
      a.activeToken = null
    })
    this.failures = 0
    this.notBefore = 0
    this.toldSignedOut = false
  }

  /**
   * A server without Talk is asked what it has instead of for its conversations: that it still answers
   * (or signed you out), and whether Talk was installed meanwhile, which connects it as with Talk.
   */
  private async recheckApps(): Promise<void> {
    try {
      const caps = await talk(this.accountId).capabilities()
      if (caps.talk !== false) {
        update(this.accountId, (a) => void (a.status = 'connecting'))
        await this.connect()
        return
      }
      update(this.accountId, (a) => void (a.caps = caps))
      this.connected()
    } catch (err) {
      this.failed(err)
    }
  }

  async refreshRooms(): Promise<void> {
    try {
      const rooms = await talk(this.accountId).rooms()
      const prev = useApp.getState().accounts[this.accountId]
      if (!prev) return
      if (prev.roomsLoaded) {
        detectNotifications(prev, rooms)
        detectIncomingCalls(prev, rooms)
      }
      update(this.accountId, (a) => {
        const next: Record<string, Room> = {}
        for (const r of rooms) next[r.token] = r
        a.rooms = next
        a.roomsLoaded = true
        a.roomsKept = false
        a.status = 'online'
        if (a.activeToken && !next[a.activeToken]) a.activeToken = null
      })
      keepRooms(this.accountId, rooms)
      this.failures = 0
      this.notBefore = 0
      this.toldSignedOut = false
      // A thread (or other panel) of a conversation you left, or that was deleted, closes
      setApp((s) => closeGoneRhs(s, this.accountId))
      // … and files waiting to be sent there
      discardGoneDrafts(this.accountId, useApp.getState().accounts[this.accountId]?.rooms ?? {})
      notePresenceInRooms(this.accountId, rooms)
      rememberVisited(this.accountId, rooms)
    } catch (err) {
      // Talk's API gone (the app removed or turned off): asked again what the server has, at once
      if (err instanceof TalkError && err.status === 404 && (await this.talkGone())) return
      this.failed(err)
    }
  }

  /** Whether the server has no Talk any more (it then shows without it); false when that's not the reason */
  private async talkGone(): Promise<boolean> {
    try {
      const caps = await talk(this.accountId).capabilities()
      if (caps.talk !== false) return false
      setMissingApps(this.accountId, { talk: false, userStatus: caps.userStatus !== false })
      update(this.accountId, (a) => void (a.caps = caps))
      void cachePut(this.accountId, 'state', 'session', {
        user: useApp.getState().accounts[this.accountId]?.user,
        caps
      })
      this.connected()
      return true
    } catch {
      return false
    }
  }

  private failed(err: unknown): void {
    this.failures++
    const busy = err instanceof TalkError && (err.status === 429 || err.status === 503)
    this.notBefore = busy && err.retryAfterMs ? Date.now() + err.retryAfterMs : 0
    const unauthorized = err instanceof TalkError && err.status === 401
    const before = useApp.getState().accounts[this.accountId]
    update(this.accountId, (a) => {
      a.status = unauthorized ? 'unauthorized' : 'offline'
      a.error = err instanceof Error ? err.message : String(err)
      a.errorStatus = err instanceof TalkError && err.status ? err.status : undefined
    })
    // A revoked app password needs the user; tell them once instead of silently retrying
    if (unauthorized && before && !this.toldSignedOut && usePrefs.getState().notificationsEnabled) {
      // Each try first shows the server as connecting again, so its status can't tell
      this.toldSignedOut = true
      void desktopNotify({
        title: t('notices:notifications.signedOutTitle', { name: before.info.label }),
        kind: kindLabel('account'),
        body: t('notices:notifications.signedOutBody'),
        silent: !usePrefs.getState().notifySound
      })
    }
  }

  /**
   * The threads you follow, and new replies in reply chains: those are only found in the conversations'
   * messages, so recently active conversations are read in the background (without marking anything
   * read), as the Threads view does. Afterwards only conversations with new messages are fetched.
   */
  refreshThreads(scanDelay = 0): void {
    this.threadsRefreshedAt = Date.now()
    if (!isOn(usePrefs.getState().features, 'threads')) return
    if (useApp.getState().accounts[this.accountId]?.caps?.talk === false) return
    void refreshSubscribedThreads(this.accountId)
    if (!useApp.getState().accounts[this.accountId]?.caps?.features.includes('threads')) return
    const id = this.accountId
    setTimeout(() => {
      if (useApp.getState().accounts[id]?.status === 'online') void scanRecentConversations(id)
    }, scanDelay)
  }

  async refreshTags(): Promise<void> {
    const a = useApp.getState().accounts[this.accountId]
    if (!a?.caps?.features.includes('conversation-tags')) return
    try {
      const tags = await talk(this.accountId).tags()
      update(this.accountId, (acc) => void (acc.tags = tags))
    } catch {
      // Tags are optional
    }
  }
}

const syncs = new Map<string, AccountSync>()

function update(accountId: string, fn: (a: AccountState) => void): void {
  setApp((s) => {
    const a = s.accounts[accountId]
    if (a) fn(a)
  })
}

export function getSync(accountId: string): AccountSync | undefined {
  return syncs.get(accountId)
}

export function addAccountState(info: AccountInfo): void {
  setApp((s) => {
    s.accounts[info.id] = {
      info,
      status: 'connecting',
      rooms: {},
      roomsLoaded: false,
      tags: [],
      activeToken: usePrefs.getState().lastRooms[info.id] ?? null,
      view: 'room'
    }
    if (!s.accountOrder.includes(info.id)) s.accountOrder.push(info.id)
  })
  const sync = new AccountSync(info.id)
  syncs.set(info.id, sync)
  void sync.start()
  // Until the server answers (it may not, offline): who you are and what it can do, as last known
  void cacheGet<Pick<AccountState, 'user' | 'caps'>>(info.id, 'state', 'session').then((kept) => {
    if (kept?.user && kept.caps)
      update(info.id, (a) => {
        a.user ??= kept.user
        a.caps ??= kept.caps
      })
  })
  // … and the conversations, as last known
  void cacheGet<unknown>(info.id, 'state', ROOMS_KEY).then((kept) => {
    const rooms = readKeptRooms(kept)
    if (!Object.keys(rooms).length) return
    update(info.id, (a) => {
      if (a.roomsLoaded || Object.keys(a.rooms).length) return
      a.rooms = rooms
      a.roomsKept = true
    })
  })
}

const ROOMS_KEY = 'rooms'
/** What was last written of each server's list, so an unchanged list isn't written again at every poll */
const keptRoomsText = new Map<string, string>()

/** Keeps a server's conversation list on this computer, for starting without a connection */
function keepRooms(accountId: string, rooms: Room[]): void {
  const kept = keptRooms(rooms)
  const text = JSON.stringify(kept)
  if (keptRoomsText.get(accountId) === text) return
  keptRoomsText.set(accountId, text)
  void cachePut(accountId, 'state', ROOMS_KEY, kept)
}

export function removeAccountState(accountId: string): void {
  syncs.get(accountId)?.stop()
  syncs.delete(accountId)
  keptRoomsText.delete(accountId)
  stopPollers()
  setApp((s) => {
    delete s.accounts[accountId]
    s.accountOrder = s.accountOrder.filter((id) => id !== accountId)
    for (const key of Object.keys(s.chats)) if (key.startsWith(`${accountId}/`)) delete s.chats[key]
    if (s.activeAccountId === accountId) s.activeAccountId = s.accountOrder[0] ?? null
    if (s.rhs?.accountId === accountId) s.rhs = null
    delete s.chatRhs[accountId]
  })
  ensureActivePolling()
}

/** The computer is back (woke up or was unlocked): every account asks again at once */
export function wakeAll(): void {
  for (const sync of syncs.values()) sync.wake()
  stopPollers()
  ensureActivePolling()
}

/** Tries the servers that can't be reached again now */
export function reconnectAll(): void {
  const accounts = useApp.getState().accounts
  for (const [id, sync] of syncs) {
    if (accounts[id]?.status === 'offline') void sync.poke()
  }
}

export async function bootstrap(): Promise<void> {
  // A whiteboard left over from before the window reloaded
  void window.hubbub.embed.close()
  const accounts = await window.hubbub.accounts.list()
  for (const info of accounts) addAccountState(info)
  const last = usePrefs.getState().lastAccountId
  setApp({
    activeAccountId: accounts.find((a) => a.id === last)?.id ?? accounts[0]?.id ?? null,
    initialized: true
  })

  window.addEventListener('focus', () => {
    const id = useApp.getState().activeAccountId
    if (id) syncs.get(id)?.look()
    scheduleMarkRead()
  })
  document.addEventListener('visibilitychange', () => {
    // Shown again (the window was hidden or minimized): up to date at once, not at the next round
    const id = useApp.getState().activeAccountId
    if (document.visibilityState === 'visible' && id) syncs.get(id)?.look()
    scheduleMarkRead()
  })
  // Hidden, shown, used or left alone: every server is asked as often as that calls for, from now on;
  // coming back to the computer is like showing the window
  watchAttention((now, before) => {
    for (const sync of syncs.values()) sync.retime()
    const id = useApp.getState().activeAccountId
    if (before === 'away' && now !== 'away' && id) syncs.get(id)?.look()
  })
  // Another server on screen: its conversations every 15 s from now on, the one before every 30 s
  useApp.subscribe((s, prev) => {
    if (s.activeAccountId === prev.activeAccountId) return
    for (const id of [s.activeAccountId, prev.activeAccountId]) if (id) syncs.get(id)?.retime()
  })
  // A call that rings: its server is asked often until it stops
  useCall.subscribe((s, prev) => {
    if (s.incoming === prev.incoming) return
    for (const c of s.incoming) syncs.get(c.accountId)?.retime()
  })
  // After sleep the long poll in flight is dead and the timers are late: start over right away
  watchWake(wakeAll)
  // Back online: reconnect now rather than at the next try. Going offline shows at once too.
  window.addEventListener('online', () => {
    setApp({ networkOnline: true })
    reconnectAll()
  })
  window.addEventListener('offline', () => setApp({ networkOnline: false }))
  window.hubbub.updates.onStatus((st) => setApp({ update: st }))

  startThreadUnread()
  startOffline()
  startWaitingFiles()
  void cleanCopies()
  startFeatureWatch()
  startTalkWatch()
  startActivityMemory()
  startDownloads()
  startStatuses()
  startCallLog()
  startHeartbeat()
  startBadgeUpdates()
  startPollingWatcher()
  startDeepLinks()
}

/**
 * Keeps count of each conversation's unread replies that show only in their thread (see lib/unread), so
 * they are unread in Threads instead of in the conversation. A conversation whose newest unread message
 * is such a reply is loaded (nothing is marked read), so its thread is known.
 */
function startThreadUnread(): void {
  let seen: [AppState['accounts'], AppState['chats'], boolean, boolean] | null = null
  const loaded = new Set<string>()
  const check = (): void => {
    const s = useApp.getState()
    const collapse = usePrefs.getState().collapsedThreads
    // Threads switched off in Settings → Features: replies count in their conversation again
    const threadsOn = isOn(usePrefs.getState().features, 'threads')
    if (
      seen &&
      seen[0] === s.accounts &&
      seen[1] === s.chats &&
      seen[2] === collapse &&
      seen[3] === threadsOn
    )
      return
    seen = [s.accounts, s.chats, collapse, threadsOn]
    const changed: [string, Record<string, number>][] = []
    for (const [accountId, a] of Object.entries(s.accounts)) {
      const counts: Record<string, number> = {}
      // Without Talk's threads there is no Threads view, and every message counts in its conversation
      const opts = { collapseReplies: collapse, nativeThreads: threadsOn && hasFeature(a, 'threads') }
      for (const room of opts.nativeThreads ? Object.values(a.rooms) : []) {
        if (room.unreadMessages <= 0) continue
        const key = chatKey(accountId, room.token)
        const chat = s.chats[key]
        const n = unreadInThreads(room, chat, opts, a.user?.id)
        if (n > 0) counts[room.token] = n
        const last = Array.isArray(room.lastMessage) ? undefined : room.lastMessage
        const reply = last && (isThreadReply(last) || (collapse && isFullMessage(last.parent)))
        if (
          reply &&
          last.id > room.lastReadMessage &&
          !chat?.byId[last.id] &&
          !loaded.has(`${key}#${last.id}`)
        ) {
          loaded.add(`${key}#${last.id}`)
          void (chat?.loaded ? catchUp(accountId, room.token) : loadInitial(accountId, room.token))
        }
      }
      const before = a.unreadInThreads ?? {}
      const same =
        Object.keys(before).length === Object.keys(counts).length &&
        Object.entries(counts).every(([token, n]) => before[token] === n)
      if (!same) changed.push([accountId, counts])
    }
    if (changed.length)
      setApp((st) => {
        for (const [id, counts] of changed) {
          const a = st.accounts[id]
          if (a) a.unreadInThreads = counts
        }
      })
  }
  useApp.subscribe(check)
  usePrefs.subscribe(check)
  check()
}

/** Re-evaluates which conversation to poll whenever navigation or connectivity changes. */
function startPollingWatcher(): void {
  let last = ''
  const check = (): void => {
    const s = useApp.getState()
    const a = s.activeAccountId ? s.accounts[s.activeAccountId] : undefined
    const rhs = s.rhs?.type === 'thread' ? `${s.rhs.token}#${s.rhs.rootId}` : ''
    const call = useCall.getState().active
    const callChat = call?.side === 'chat' ? `${call.accountId}/${call.token}` : ''
    const sig = `${s.activeAccountId}|${a?.activeToken}|${a?.view}|${a?.status}|${rhs}|${callChat}`
    if (sig !== last) {
      last = sig
      ensureActivePolling()
    }
  }
  useApp.subscribe(check)
  useCall.subscribe(check)
  check()
}

// --- Active conversation polling ----------------------------------------------

let roomPoller: ChatPoller | null = null
let threadPoller: ChatPoller | null = null
/** The chat of the call, when its panel is open in the call view and it isn't polled already */
let callPoller: ChatPoller | null = null
let callKey: string | null = null
/** Key of the conversation/thread being polled (or loading); null when idle */
let roomKey: string | null = null
let threadKey: string | null = null
/** Counts what was asked to be polled, so a load from before switching away and back starts nothing */
const pollRound = { room: 0, thread: 0, call: 0 }

function stopPollers(): void {
  roomPoller?.stop()
  threadPoller?.stop()
  callPoller?.stop()
  roomPoller = threadPoller = callPoller = null
  roomKey = threadKey = callKey = null
}

/** Makes sure exactly the visible conversation (and open thread) are being polled. */
export function ensureActivePolling(): void {
  const s = useApp.getState()
  const account = s.activeAccountId ? s.accounts[s.activeAccountId] : undefined
  if (!account || account.status !== 'online') {
    stopPollers()
    return
  }
  const accountId = account.info.id
  const token = account.view === 'room' ? account.activeToken : null

  const key = token ? chatKey(accountId, token) : null
  if (roomKey !== key) {
    if (keepUnread !== key) keepUnread = null
    roomPoller?.stop()
    roomPoller = null
    roomKey = key
    if (token && key) {
      const round = ++pollRound.room
      const wanted = (): boolean => roomKey === key && pollRound.room === round
      const begin = (loaded: boolean): void => {
        if (!loaded || !wanted() || roomPoller) return // switched away while history was loading
        roomPoller = new ChatPoller(accountId, token, undefined, () => scheduleMarkRead()).start()
        scheduleMarkRead()
      }
      // A first load that fails is tried again, for as long as this conversation is the one open
      if (!s.chats[key]?.loaded) void loadForPolling(accountId, token, wanted).then(begin)
      else begin(true)
    }
  }

  // The thread panel needs its own poller: native threads poll just the thread, and reply chains
  // opened from the Threads view poll their conversation when it is not the one already polled.
  const rhs = s.rhs?.type === 'thread' && s.rhs.accountId === accountId ? s.rhs : null
  let wantThread: string | null = null
  let native = false
  if (rhs) {
    const root = s.chats[chatKey(accountId, rhs.token)]?.byId[rhs.rootId]
    native = !!account.caps?.features.includes('threads') && (!root || !!root.isThread)
    if (native) wantThread = `${accountId}/${rhs.token}#${rhs.rootId}`
    else if (rhs.token !== token) wantThread = chatKey(accountId, rhs.token)
  }
  if (threadKey !== wantThread) {
    threadPoller?.stop()
    threadPoller = null
    threadKey = wantThread
    if (wantThread && rhs) {
      const want = wantThread
      const round = ++pollRound.thread
      const wanted = (): boolean => threadKey === want && pollRound.thread === round
      const { token: tToken, rootId } = rhs
      const loaded = native
        ? loadThread(accountId, tToken, rootId).then(() => true)
        : loadForPolling(accountId, tToken, wanted)
      void loaded.then((ok) => {
        if (!ok || !wanted() || threadPoller) return
        threadPoller = new ChatPoller(accountId, tToken, native ? rootId : undefined, () => undefined).start()
      })
    }
  }

  // The call's chat in the call view, when it isn't the conversation polled already
  const call = useCall.getState().active
  const callAccount = call ? s.accounts[call.accountId] : undefined
  const wantCall =
    call?.side === 'chat' && callAccount?.status === 'online' ? chatKey(call.accountId, call.token) : null
  const want = wantCall && wantCall !== roomKey ? wantCall : null
  if (callKey !== want) {
    callPoller?.stop()
    callPoller = null
    callKey = want
    if (want && call) {
      const { accountId: cAccount, token: cToken } = call
      const round = ++pollRound.call
      const wanted = (): boolean => callKey === want && pollRound.call === round
      void loadForPolling(cAccount, cToken, wanted).then((ok) => {
        if (!ok || !wanted() || callPoller) return
        callPoller = new ChatPoller(cAccount, cToken, undefined, () =>
          markCallChatRead(cAccount, cToken)
        ).start()
        markCallChatRead(cAccount, cToken)
      })
    }
  }
}

// --- Read markers -------------------------------------------------------------

let markReadTimer: ReturnType<typeof setTimeout> | null = null

/**
 * The open conversation the user just marked as unread. Like in Mattermost, it stays unread until the
 * user leaves it or sends a message, instead of being marked read again straight away.
 */
let keepUnread: string | null = null

export function keepUnreadWhileOpen(key: string | null): void {
  keepUnread = key
}

export function scheduleMarkRead(): void {
  if (markReadTimer) clearTimeout(markReadTimer)
  markReadTimer = setTimeout(markActiveRead, 400)
}

function markActiveRead(): void {
  if (!document.hasFocus() || document.visibilityState !== 'visible') return
  const s = useApp.getState()
  const account = s.activeAccountId ? s.accounts[s.activeAccountId] : undefined
  const token = account?.view === 'room' ? account.activeToken : null
  if (account && token) markRead(account.info.id, token)
}

/** The call's chat, read in the call view (in either window) */
function markCallChatRead(accountId: string, token: string): void {
  if (document.hasFocus() || callWindowFocused()) markRead(accountId, token)
}

/** Marks what's loaded of a conversation as read */
function markRead(accountId: string, token: string): void {
  const s = useApp.getState()
  const account = s.accounts[accountId]
  const room = account?.rooms[token]
  const chat = s.chats[chatKey(accountId, token)]
  if (!account || !room || !chat?.loaded || keepUnread === chatKey(accountId, token)) return
  const newest = Math.max(chat.newestId, 0)
  if (newest <= room.lastReadMessage && room.unreadMessages === 0) return
  update(accountId, (a) => {
    const r = a.rooms[token]
    if (!r) return
    r.unreadMessages = 0
    r.unreadMention = false
    r.unreadMentionDirect = false
    r.lastReadMessage = Math.max(r.lastReadMessage, newest)
  })
  if (newest > 0)
    void talk(accountId)
      .markRead(token, newest)
      .catch(() => undefined)
}

// --- Notifications & badge ----------------------------------------------------

/** Muted, set to never notify, or silenced by Do not disturb */
function silenced(room: Room, account: AccountState): boolean {
  if (room.muteUntil && room.muteUntil * 1000 > Date.now()) return true
  // Do not disturb silences everything but important conversations, as on the user's other devices
  if (account.userStatus === 'dnd' && !room.isImportant) return true
  return room.notificationLevel === NotificationLevel.Never
}

/** Conversations where every message notifies: direct messages, and those set to always notify */
const everyMessage = (room: Room): boolean =>
  room.notificationLevel === NotificationLevel.Always ||
  (room.notificationLevel !== NotificationLevel.Mention &&
    (directMessage(room) || room.type === RoomType.NoteToSelf))

/** Whether a new message mentions the user: by name, @all, a group of theirs, or a reply to them */
function mentionsMe(
  msg: ChatMessage,
  room: Room,
  before: Room | undefined,
  selfId: string | undefined
): boolean {
  if (toRenderable(msg, selfId).mentionsSelf) return true
  if (isFullMessage(msg.parent) && msg.parent.actorType === 'users' && msg.parent.actorId === selfId)
    return true
  // Talk marks group mentions too
  return room.unreadMention && !before?.unreadMention
}

/**
 * Whether a new message notifies: every one in direct messages (one-to-one and group messages, as in
 * Mattermost) and conversations set to always notify, otherwise when it mentions the user. That is the
 * message itself: an older unread mention in the conversation doesn't make every later message notify.
 */
function shouldNotify(room: Room, account: AccountState, mentioned: boolean): boolean {
  if (silenced(room, account)) return false
  return everyMessage(room) || mentioned
}

/** One-to-one conversations and group messages: every message counts like a mention */
const directMessage = (room: Room): boolean => room.type === RoomType.OneToOne || isGroupMessage(room)

function detectNotifications(prev: AccountState, rooms: Room[]): void {
  const prefs = usePrefs.getState()
  if (!prefs.notificationsEnabled || !prefs.notifyChat) return
  const s = useApp.getState()
  for (const room of rooms) {
    const before = prev.rooms[room.token]
    const last = Array.isArray(room.lastMessage) ? undefined : room.lastMessage
    if (!last || last.systemMessage) continue
    const beforeLast = before && !Array.isArray(before.lastMessage) ? before.lastMessage : undefined
    if (beforeLast && last.id <= beforeLast.id) continue
    if (last.actorId === prev.user?.id && last.actorType === 'users') continue
    const focused = document.hasFocus() && s.activeAccountId === prev.info.id
    const open = prev.activeToken === room.token && prev.view === 'room'
    // A reply that shows in its thread, not in the conversation, isn't seen by having the conversation
    // open (which marks it read all the same), only by having its thread open
    const chat = s.chats[chatKey(prev.info.id, room.token)]
    const byId = { ...chat?.byId, [last.id]: last }
    const opts = {
      collapseReplies: prefs.collapsedThreads,
      nativeThreads: !!prev.caps?.features.includes('threads')
    }
    const thread = isCollapsedReply(last, byId, opts) ? rootOf(last, byId) : null
    const threadOpen =
      thread !== null &&
      s.rhs?.type === 'thread' &&
      s.rhs.accountId === prev.info.id &&
      s.rhs.token === room.token &&
      s.rhs.rootId === thread
    if (room.unreadMessages === 0 && !(thread !== null && open)) continue
    const viewing = focused && (thread === null ? open : threadOpen)
    if (viewing) continue
    // A reply in a thread or reply chain of a channel notifies when it mentions you, or when you follow
    // the thread: you started it or replied in it (unless you unfollowed it), as in Mattermost
    const replyRoot =
      thread ?? (isThreadReply(last) || isFullMessage(last.parent) ? rootOf(last, byId) : null)
    if (replyRoot !== null && replyRoot !== last.id && !everyMessage(room)) {
      if (silenced(room, prev)) continue
      if (mentionsMe(last, room, before, prev.user?.id)) {
        showNotification(prev.info, room, last, replyRoot, true)
        continue
      }
      const info = prev.info
      void followsThread(info.id, room.token, replyRoot, isThreadReply(last))
        .then((follows) => follows && showNotification(info, room, last, replyRoot))
        .catch(() => undefined)
      continue
    }
    const mention = mentionsMe(last, room, before, prev.user?.id)
    if (!shouldNotify(room, prev, mention)) continue
    // How many came since the last look, for the Focus chip's list (one notification tells the latest)
    const fresh = Math.max(1, room.unreadMessages - (before?.unreadMessages ?? 0))
    showNotification(prev.info, room, last, thread, mention, fresh)
  }
}

function showNotification(
  account: AccountInfo,
  room: Room,
  msg: ChatMessage,
  thread: number | null,
  mention = false,
  count = 1
): void {
  const multi = useApp.getState().accountOrder.length > 1
  const isDirect = room.type === RoomType.OneToOne
  const title = multi ? `${room.displayName} · ${account.label}` : room.displayName
  // Sensitive conversations show that there is a message, not what it says
  const text = room.isSensitive
    ? t('notices:notifications.newMessage')
    : previewText(msg) || t('notices:notifications.sentAttachment')
  const name = msg.actorDisplayName || t('notices:notifications.someone')
  const open = (): void => {
    void window.hubbub.app.focusWindow()
    selectAccount(account.id)
    openRoom(account.id, room.token)
    if (thread !== null) openThread(account.id, room.token, thread)
  }
  // Focus time: VIPs (and mentions, when allowed) get through, the rest is kept for the Focus chip's list
  // and summed up afterwards
  const userId = msg.actorType === 'users' ? msg.actorId : undefined
  const allowed = focusAllows({
    accountId: account.id,
    kind: 'chat',
    userId,
    mention,
    held: {
      key: `${account.id}/${room.token}`,
      title: room.displayName,
      text: text.length > 200 ? `${text.slice(0, 197)}…` : text,
      author: isDirect ? undefined : name,
      roomToken: room.token,
      userId,
      at: msg.timestamp * 1000,
      count,
      open
    }
  })
  if (!allowed) return
  const said = isDirect ? text : t('notices:notifications.said', { name, text })
  const body = thread !== null ? t('notices:notifications.inThread', { text: said }) : said
  void desktopNotify(
    {
      title,
      kind: kindLabel(mention ? 'mention' : 'message'),
      body: body.length > 200 ? `${body.slice(0, 197)}…` : body,
      silent: !usePrefs.getState().notifySound,
      tag: `${account.id}/${room.token}`
    },
    open
  )
}

/**
 * The number on a conversation: every unread message in a direct message; in a channel, the unread
 * messages you were notified of (mentions, replies to you, everything in a channel set to notify for all
 * messages), from Nextcloud's notifications of them, as Talk tells only that there are some. At least one
 * when Talk says you're mentioned (the notification may have been dismissed), at most what's unread.
 */
export function roomMentionCount(room: Room, notifications?: ServerNotification[]): number {
  if (room.isArchived) return 0
  if (room.notificationLevel === NotificationLevel.Never) return 0
  if (directMessage(room)) return room.unreadMessages
  if (!room.unreadMention) return 0
  const notified = (notifications ?? []).filter((n) => {
    if (n.app !== 'spreed' || n.object_type !== 'chat') return false
    const [token, id] = n.object_id.split('/')
    return token === room.token && Number(id) > room.lastReadMessage
  }).length
  return Math.max(1, Math.min(notified, room.unreadMessages))
}

/**
 * What a server's icon and the app's badge show: mentions and direct messages counted, and whether
 * anything else is unread. A thread with unread replies counts as one, like a message, in direct messages.
 */
export function accountTotals(a: AccountState): { mentions: number; unread: boolean } {
  let mentions = 0
  let unread = false
  for (const r of chatRooms(a)) {
    mentions += roomMentionCount(r, a.notifications)
    if (r.unreadMessages > 0 && r.notificationLevel !== NotificationLevel.Never && !r.isArchived)
      unread = true
  }
  for (const t of unreadThreads(a)) {
    const room = a.rooms[t.token]
    if (!room || room.isArchived || room.notificationLevel === NotificationLevel.Never) continue
    unread = true
    if (directMessage(room)) mentions++
  }
  return { mentions, unread }
}

function startBadgeUpdates(): void {
  let last = ''
  const update = (): void => {
    const s = useApp.getState()
    let mentions = 0
    let unread = false
    for (const a of Object.values(s.accounts)) {
      const t = accountTotals(a)
      mentions += t.mentions
      unread ||= t.unread
    }
    const sig = `${mentions}:${unread}`
    if (sig !== last) {
      last = sig
      void window.hubbub.app.setBadge(mentions, unread)
    }
  }
  useApp.subscribe(update)
  // Reading a thread changes what is unread in Threads
  useThreadPrefs.subscribe(update)
}
