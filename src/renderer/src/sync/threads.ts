import { t } from '@renderer/i18n'
import { useMemo } from 'react'
import { NotificationLevel, RoomType, type ThreadInfo } from '@shared/talk-types'
import { isGroupMessage } from '@renderer/lib/rooms'
import { talk } from '@renderer/api/talk'
import {
  collectThreads,
  fromThreadInfo,
  isThreadUnread,
  mergeThread,
  threadKey,
  type ThreadSummary
} from '@renderer/lib/threads'
import { chatKey, setApp, showToast, useApp, type AccountState, type ChatState } from '@renderer/store/app'
import { belongsTo } from '@renderer/lib/messages'
import { useThreadPrefs } from '@renderer/store/threads'
import { isOn } from '@renderer/lib/features'
import { usePrefs } from '@renderer/store/prefs'
import { catchUp, loadInitial } from './chat'

/** How far back and how wide the Threads view looks for reply chains the user took part in. */
const SCAN_MAX_ROOMS = 30
const SCAN_MAX_AGE = 30 * 86_400
const SCAN_PAGE = 200
const SCAN_CONCURRENCY = 3

export interface ThreadEntry extends ThreadSummary {
  key: string
  following: boolean
  unread: boolean
}

function hasThreads(a: AccountState | undefined): boolean {
  return !!a?.caps?.features.includes('threads')
}

/** Replies that existed before Hubbub started tracking threads should not all show up as unread. */
export function initThreadBaseline(accountId: string): void {
  const a = useApp.getState().accounts[accountId]
  if (!a?.roomsLoaded) return
  let newest = 0
  for (const r of Object.values(a.rooms)) {
    if (r.lastMessage && !Array.isArray(r.lastMessage)) newest = Math.max(newest, r.lastMessage.id)
  }
  useThreadPrefs.getState().initBaseline(accountId, newest)
}

/** Loads the native threads the user follows (Talk 22+). */
export async function refreshSubscribedThreads(accountId: string): Promise<void> {
  if (!hasThreads(useApp.getState().accounts[accountId])) return
  try {
    const list = await talk(accountId).subscribedThreads(100)
    setApp((s) => {
      const a = s.accounts[accountId]
      if (a) a.subscribedThreads = list
    })
  } catch (err) {
    console.warn('Failed to load followed threads', err)
  }
}

/** Scans running, per account */
const scanning = new Map<string, Promise<void>>()

/**
 * Fetches recent history of recently active conversations (read-only: no read markers are set) so
 * reply chains the user took part in can be listed. Conversations already loaded are only caught up.
 */
export function scanRecentConversations(accountId: string): Promise<void> {
  const running = scanning.get(accountId)
  if (running) return running
  const scan = (async () => {
    const s = useApp.getState()
    const a = s.accounts[accountId]
    if (!a) return
    const cutoff = Date.now() / 1000 - SCAN_MAX_AGE
    const rooms = Object.values(a.rooms)
      .filter((r) => !r.isArchived && r.lastActivity > cutoff)
      .sort((x, y) => y.lastActivity - x.lastActivity)
      .slice(0, SCAN_MAX_ROOMS)
      .filter((r) => {
        const chat = s.chats[chatKey(accountId, r.token)]
        const newest = r.lastMessage && !Array.isArray(r.lastMessage) ? r.lastMessage.id : 0
        return !chat?.loaded || newest > chat.newestId
      })
    const queue = [...rooms]
    const worker = async (): Promise<void> => {
      for (let r = queue.shift(); r; r = queue.shift()) {
        const chat = useApp.getState().chats[chatKey(accountId, r.token)]
        if (chat?.loaded) await catchUp(accountId, r.token)
        else await loadInitial(accountId, r.token, SCAN_PAGE)
      }
    }
    await Promise.all(Array.from({ length: SCAN_CONCURRENCY }, worker))
  })().finally(() => scanning.delete(accountId))
  scanning.set(accountId, scan)
  return scan
}

// Collecting threads walks every loaded message; cache per chat object (immer keeps unchanged ones).
const threadCache = new WeakMap<ChatState, { selfId?: string; threads: ThreadSummary[] }>()

function threadsOf(token: string, chat: ChatState, selfId: string | undefined): ThreadSummary[] {
  const hit = threadCache.get(chat)
  if (hit && hit.selfId === selfId) return hit.threads
  const threads = collectThreads(token, chat, selfId)
  threadCache.set(chat, { selfId, threads })
  return threads
}

/** Whether the user follows a thread: an explicit choice wins, then the server's state, then involvement. */
export function isFollowing(
  a: AccountState,
  t: Pick<ThreadSummary, 'token' | 'rootId' | 'native' | 'involved'>,
  overrides: Record<string, boolean> | undefined
): boolean {
  const key = threadKey(t.token, t.rootId)
  const explicit = overrides?.[key]
  if (explicit !== undefined) return explicit
  // In a direct message every reply is for you, as every message there is
  const room = a.rooms[t.token]
  if (room && (room.type === RoomType.OneToOne || isGroupMessage(room))) return true
  if (t.native && a.subscribedThreads) {
    return a.subscribedThreads.some((x) => x.thread.roomToken === t.token && x.thread.id === t.rootId)
  }
  return t.involved
}

/** All known threads of an account (followed or not), newest activity first. */
export function useThreads(account: AccountState | undefined): ThreadEntry[] {
  const accountId = account?.info.id ?? ''
  const chats = useApp((s) => s.chats)
  const follows = useThreadPrefs((s) => s.follows[accountId])
  const seen = useThreadPrefs((s) => s.seen[accountId])
  const baseline = useThreadPrefs((s) => s.baseline[accountId] ?? 0)

  return useMemo(
    () => (account ? threadEntries(account, chats, follows, seen, baseline) : []),
    [account, chats, follows, seen, baseline]
  )
}

/** The threads you follow with replies you haven't seen, for the Threads item and the badges */
export function unreadThreads(account: AccountState): ThreadEntry[] {
  // Switched off in Settings → Features: no Threads to be unread in
  if (!isOn(usePrefs.getState().features, 'threads')) return []
  const id = account.info.id
  const prefs = useThreadPrefs.getState()
  return threadEntries(
    account,
    useApp.getState().chats,
    prefs.follows[id],
    prefs.seen[id],
    prefs.baseline[id] ?? 0
  ).filter((t) => t.following && t.unread)
}

function threadEntries(
  account: AccountState,
  chats: Record<string, ChatState>,
  follows: Record<string, boolean> | undefined,
  seen: Record<string, number> | undefined,
  baseline: number
): ThreadEntry[] {
  const prefix = `${account.info.id}/`
  const selfId = account.user?.id
  const byKey = new Map<string, ThreadSummary>()
  const add = (t: ThreadSummary): void => {
    const k = threadKey(t.token, t.rootId)
    const prev = byKey.get(k)
    byKey.set(k, prev ? mergeThread(prev, t) : t)
  }
  for (const info of account.subscribedThreads ?? []) add(fromThreadInfo(info))
  for (const [key, chat] of Object.entries(chats)) {
    if (!key.startsWith(prefix)) continue
    const token = key.slice(prefix.length)
    if (!account.rooms[token]) continue
    for (const t of threadsOf(token, chat, selfId)) add(t)
  }
  return [...byKey.entries()]
    .filter(([, t]) => account.rooms[t.token])
    .map(([key, t]) => ({
      ...t,
      key,
      following: isFollowing(account, t, follows),
      unread: isThreadUnread(t, seen?.[key], baseline, selfId)
    }))
    .sort((x, y) => y.lastActivity - x.lastActivity || y.lastReplyId - x.lastReplyId)
}

/**
 * The open thread the user just marked as unread: like a conversation, it stays unread until the user
 * leaves it or replies, instead of being marked seen again straight away.
 */
let keptUnread: string | null = null

/**
 * Whether the user follows a thread, to be told about its new replies: their own choice, else Talk's (a
 * native thread you started or replied to), else whether they took part in the reply chain. Talk's list
 * of followed threads may be a minute old, so it's fetched again when the thread isn't in it, and a
 * conversation that isn't loaded yet is read (without marking anything read).
 */
export async function followsThread(
  accountId: string,
  token: string,
  rootId: number,
  native: boolean
): Promise<boolean> {
  const explicit = useThreadPrefs.getState().follows[accountId]?.[threadKey(token, rootId)]
  if (explicit !== undefined) return explicit
  if (native) {
    const listed = (): boolean =>
      !!useApp
        .getState()
        .accounts[accountId]?.subscribedThreads?.some(
          (x) => x.thread.roomToken === token && x.thread.id === rootId
        )
    if (listed()) return true
    await refreshSubscribedThreads(accountId)
    return listed()
  }
  const key = chatKey(accountId, token)
  if (!useApp.getState().chats[key]?.loaded) await loadInitial(accountId, token, SCAN_PAGE)
  else await catchUp(accountId, token)
  const s = useApp.getState()
  const chat = s.chats[key]
  const selfId = s.accounts[accountId]?.user?.id
  return !!chat && threadsOf(token, chat, selfId).some((t) => t.rootId === rootId && t.involved)
}

/** Remembers the newest reply the user has seen in a thread. */
export function markThreadSeen(accountId: string, token: string, rootId: number, replyId: number): void {
  const key = threadKey(token, rootId)
  if (replyId > 0 && keptUnread !== `${accountId}/${key}`)
    useThreadPrefs.getState().markSeen(accountId, key, replyId)
}

/** Mattermost's "Mark as Unread" on a reply: the thread is unread from this reply on. */
export function markThreadUnreadFrom(
  accountId: string,
  token: string,
  rootId: number,
  replyId: number
): void {
  const chat = useApp.getState().chats[chatKey(accountId, token)]
  const before = chat?.ids
    .filter((id) => id < replyId && chat.byId[id] && belongsTo(chat.byId[id], rootId, chat.byId))
    .at(-1)
  const key = threadKey(token, rootId)
  keptUnread = `${accountId}/${key}`
  useThreadPrefs.getState().setSeen(accountId, key, before ?? rootId)
}

/** The thread was left or replied to: it is marked seen again as usual */
export function releaseThreadUnread(accountId: string, token: string, rootId: number): void {
  if (keptUnread === `${accountId}/${threadKey(token, rootId)}`) keptUnread = null
}

/**
 * Follows or unfollows a thread. Native Talk threads store this on the server (the thread's
 * notification level); reply chains are followed locally.
 */
export async function setThreadFollow(
  accountId: string,
  thread: { token: string; rootId: number; native: boolean },
  follow: boolean
): Promise<void> {
  const key = threadKey(thread.token, thread.rootId)
  const prefs = useThreadPrefs.getState()
  prefs.setFollow(accountId, key, follow)
  if (!thread.native) return
  try {
    const level = follow ? NotificationLevel.Default : NotificationLevel.Never
    const info: ThreadInfo = await talk(accountId).setThreadNotificationLevel(
      thread.token,
      thread.rootId,
      level
    )
    setApp((s) => {
      const a = s.accounts[accountId]
      if (!a?.subscribedThreads) return
      const rest = a.subscribedThreads.filter(
        (x) => !(x.thread.roomToken === thread.token && x.thread.id === thread.rootId)
      )
      a.subscribedThreads = follow ? [info, ...rest] : rest
    })
    // The server is now the source of truth again
    useThreadPrefs.getState().setFollow(accountId, key, null)
  } catch (err) {
    prefs.setFollow(accountId, key, null)
    const error = err instanceof Error ? err.message : String(err)
    showToast(
      follow
        ? t('notices:threads.couldNotFollow', { error })
        : t('notices:threads.couldNotUnfollow', { error }),
      'error'
    )
  }
}

/** Replying to a reply chain follows it again, like in Mattermost (native threads keep the server's choice). */
export function followAfterReply(accountId: string, token: string, rootId: number): void {
  releaseThreadUnread(accountId, token, rootId)
  const key = threadKey(token, rootId)
  if (useThreadPrefs.getState().follows[accountId]?.[key] === false) {
    useThreadPrefs.getState().setFollow(accountId, key, null)
  }
}
