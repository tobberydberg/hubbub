import { t } from '@renderer/i18n'
import type { AccountInfo } from '@shared/ipc'
import { NotificationLevel, RoomType, type ChatMessage, type Room } from '@shared/talk-types'
import { talk } from '@renderer/api/talk'
import {
  buildCategories,
  isDirect,
  meetingTimesFrom,
  moveCategory,
  visibleRooms,
  type SidebarCategory
} from '@renderer/lib/categories'
import { isMeeting } from '@renderer/lib/events'
import { newReferenceId, reactions, rootOf } from '@renderer/lib/messages'
import { batchReferenceIds } from '@renderer/lib/file-batches'
import { isChatPanel, rhsForRoom, rhsGone } from '@renderer/lib/rhs'
import { activityPlace, isActivityPlace, serverHasTalk } from '@renderer/lib/server-parts'
import {
  chatKey,
  chatRooms,
  emptyChat,
  hasFeature,
  placeRhsIn,
  setApp,
  showToast,
  useApp,
  type AccountState,
  type AppState,
  type PendingMessage
} from '@renderer/store/app'
import { updateCall } from '@renderer/store/call'
import { requestCall, startCall, type CallHandover } from '@renderer/calls/call'
import { GROUP_MESSAGE, groupMessageName, isGroupMessage } from '@renderer/lib/rooms'
import { usePrefs, type LocalCategory } from '@renderer/store/prefs'
import { useCalendar } from '@renderer/store/calendar'
import { applyMessages } from './chat'
import { addAccountState, getSync, keepUnreadWhileOpen, removeAccountState, scheduleMarkRead } from './engine'
import { followAfterReply } from './threads'
import type { PendingFile } from '@renderer/store/attachments'
import { trackedUpload } from '@renderer/store/uploads'
import { fileMeta, uploadError, waitsForConnection } from '@renderer/lib/chat-outbox'
import { forgetChatOutbox, mustWait, queueMessage } from './chat-outbox'

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

function account(accountId: string): AccountState | undefined {
  return useApp.getState().accounts[accountId]
}

// --- Navigation ---------------------------------------------------------------

export function selectAccount(accountId: string): void {
  if (!account(accountId)) return
  setApp((s) => {
    s.activeAccountId = accountId
    // The other server's chat panel is put away for when you're back (see placeRhsIn)
    if (s.rhs && s.rhs.accountId !== accountId && !isChatPanel(s.rhs)) s.rhs = null
  })
  usePrefs.getState().set({ lastAccountId: accountId })
  void getSync(accountId)?.poke()
}

export function openRoom(accountId: string, token: string): void {
  updateCall((c) => void (c.expanded = false))
  setApp((s) => {
    const a = s.accounts[accountId]
    if (!a) return
    s.activeAccountId = accountId
    a.activeToken = token
    a.view = 'room'
    if (s.rhs && s.rhs.accountId !== accountId && !isChatPanel(s.rhs)) s.rhs = null
    placeRhsIn(s)
    // A thread stays open beside the new conversation; the conversation's own panels follow to it
    s.rhs = rhsForRoom(s.rhs, accountId, token)
    // The event panel belongs to the calendar
    if (s.rhs?.type === 'event') s.rhs = null
    // Recompute the "New Messages" line each time the room is opened
    const chat = s.chats[chatKey(accountId, token)]
    const room = a.rooms[token]
    if (chat && room) chat.unreadFromId = room.unreadMessages > 0 ? room.lastReadMessage : null
  })
  const prefs = usePrefs.getState()
  prefs.set({ lastAccountId: accountId, lastRooms: { ...prefs.lastRooms, [accountId]: token } })
  scheduleMarkRead()
}

export function showThreadsView(accountId: string): void {
  showChatList(accountId, 'threads')
}

/** One of the lists at the top of the chat's sidebar: Threads, Unread or Drafts */
export function showChatList(accountId: string, list: 'threads' | 'unread' | 'drafts'): void {
  updateCall((c) => void (c.expanded = false))
  setApp((s) => {
    const a = s.accounts[accountId]
    if (a) a.view = list
  })
}

/** What happened in this server's Nextcloud: files, shares, calendars, comments */
export function showActivityView(accountId: string): void {
  updateCall((c) => void (c.expanded = false))
  setApp((s) => {
    const a = s.accounts[accountId]
    if (a) a.view = 'activity'
  })
}

/** The Follow up list: what you said you'd come back to */
export function showFollowUpView(accountId: string): void {
  updateCall((c) => void (c.expanded = false))
  setApp((s) => {
    const a = s.accounts[accountId]
    if (a) a.view = 'followup'
  })
}

/** One of the server's other views: Files, Contacts, Notes, Tasks, Deck, Calls or Mail */
export function showView(
  accountId: string,
  view: 'files' | 'contacts' | 'notes' | 'tasks' | 'deck' | 'calls' | 'mail'
): void {
  updateCall((c) => void (c.expanded = false))
  setApp((s) => {
    const a = s.accounts[accountId]
    if (!a) return
    s.activeAccountId = accountId
    a.view = view
    // The right-hand panel belongs to the chat (put away for later) or the calendar
    placeRhsIn(s)
    s.rhs = null
  })
}

/** Your day at a glance for this server */
export function showTodayView(accountId: string): void {
  updateCall((c) => void (c.expanded = false))
  setApp((s) => {
    const a = s.accounts[accountId]
    if (a) a.view = 'today'
  })
}

/** Today, or the activity feed or Follow up: the views a server without Talk has besides its other parts */
export function showHomeList(accountId: string, list: 'today' | 'activity' | 'followup'): void {
  updateCall((c) => void (c.expanded = false))
  setApp((s) => {
    const a = s.accounts[accountId]
    if (!a) return
    s.activeAccountId = accountId
    a.view = list
    placeRhsIn(s)
    if (s.rhs?.type === 'event') s.rhs = null
  })
}

/** Activity, at the place it was last for this server (the feed, Follow up or Calls) or its first one shown */
export function showActivity(accountId: string): void {
  const a = account(accountId)
  if (!a) return
  const prefs = usePrefs.getState()
  const place = activityPlace(prefs.features, serverHasTalk(a), prefs.activityPlace[accountId])
  if (place === 'calls') showView(accountId, 'calls')
  else if (place) showHomeList(accountId, place)
}

/** Remembers where Activity was for each server, for its button in the left bar to open there next */
export function startActivityMemory(): void {
  useApp.subscribe((s, prev) => {
    if (s.accounts === prev.accounts) return
    for (const [id, a] of Object.entries(s.accounts)) {
      if (a.view === prev.accounts[id]?.view || !isActivityPlace(a.view)) continue
      const prefs = usePrefs.getState()
      if (prefs.activityPlace[id] !== a.view)
        prefs.set({ activityPlace: { ...prefs.activityPlace, [id]: a.view } })
    }
  })
}

export function openThread(accountId: string, token: string, rootId: number): void {
  setApp({ rhs: { type: 'thread', accountId, token, rootId } })
}

export function closeRhs(): void {
  setApp({ rhs: null })
}

/** Closes the right-hand panel (shown or put away) of a conversation the server no longer has for you */
export function closeGoneRhs(s: AppState, accountId: string): void {
  const rooms = s.accounts[accountId]?.rooms
  if (!rooms) return
  if (s.rhs?.accountId === accountId && rhsGone(s.rhs, rooms)) s.rhs = null
  const put = s.chatRhs[accountId]
  if (put && rhsGone(put, rooms)) delete s.chatRhs[accountId]
}

/** The calendar's coming events (in the calendars shown), which say when meeting conversations really are */
function comingEvents(accountId: string) {
  const upcoming = useCalendar.getState().accounts[accountId]?.upcoming
  const hidden = usePrefs.getState().hiddenCalendars[accountId] ?? []
  return Object.entries(upcoming?.byCalendar ?? {})
    .filter(([href]) => !hidden.includes(href))
    .flatMap(([, events]) => events)
}

/** Per server, the conversation kept among the unread at the top of the sidebar while it's open */
const keptUnread: Record<string, string> = {}

export function sidebarCategories(a: AccountState): SidebarCategory[] {
  const prefs = usePrefs.getState()
  const unreadFirst = prefs.unreadConversations === 'top'
  // The conversation opened from Unread stays there, read, until another one is opened (as in Mattermost)
  const open = a.activeToken && a.view === 'room' ? a.activeToken : null
  if (open && (a.rooms[open]?.unreadMessages ?? 0) > 0) keptUnread[a.info.id] = open
  else if (keptUnread[a.info.id] !== open) delete keptUnread[a.info.id]
  return buildCategories({
    rooms: chatRooms(a),
    tags: a.tags,
    useServerTags: !!a.caps?.features.includes('conversation-tags'),
    localCategories: prefs.localCategories[a.info.id] ?? [],
    collapsed: prefs.collapsed[a.info.id] ?? {},
    sortModes: prefs.sortMode[a.info.id] ?? {},
    showArchived: prefs.showArchived,
    hideMeetingsBefore:
      prefs.hidePastMeetingsDays === null ? null : Date.now() / 1000 - prefs.hidePastMeetingsDays * 86_400,
    activeToken: a.activeToken,
    meetingOverrides: prefs.meetingOverrides[a.info.id],
    meetingTimes: meetingTimesFrom(comingEvents(a.info.id)),
    order: prefs.categoryOrder[a.info.id],
    unreadFirst,
    keepUnread: unreadFirst ? keptUnread[a.info.id] : null
  })
}

/** The sidebar's categories that can be moved (all but Unread at the top), in their order */
export const movableCategories = (a: AccountState): SidebarCategory[] =>
  sidebarCategories(a).filter((c) => c.kind !== 'unread')

/** Moves a sidebar category to `index` among the shown ones; null puts them all back in the usual order */
export function moveCategoryTo(accountId: string, id: string | null, index = 0): void {
  const a = account(accountId)
  if (!a) return
  const prefs = usePrefs.getState()
  const next = { ...prefs.categoryOrder }
  if (id === null) delete next[accountId]
  // Among those that move: Unread stays at the top
  else next[accountId] = moveCategory(movableCategories(a), id, index)
  prefs.set({ categoryOrder: next })
}

/** Alt+Up/Down channel navigation in sidebar order. */
export function navigateRooms(direction: 'prev' | 'next', unreadOnly: boolean): void {
  const s = useApp.getState()
  const a = s.activeAccountId ? s.accounts[s.activeAccountId] : undefined
  if (!a) return
  const list = sidebarCategories(a).flatMap((c) => visibleRooms(c, a.activeToken))
  if (!list.length) return
  const idx = list.findIndex((r) => r.token === a.activeToken)
  const step = direction === 'next' ? 1 : -1
  for (let i = 1; i <= list.length; i++) {
    const candidate = list[(idx + step * i + list.length * 2) % list.length]
    if (!unreadOnly || candidate.unreadMessages > 0) {
      openRoom(a.info.id, candidate.token)
      return
    }
  }
}

// --- Accounts -------------------------------------------------------------------

export function accountAdded(info: AccountInfo): void {
  if (account(info.id)) {
    // Re-login of an existing account: reconnect
    setApp((s) => {
      s.accounts[info.id].info = info
    })
    void getSync(info.id)?.poke()
  } else {
    addAccountState(info)
  }
  selectAccount(info.id)
}

export async function removeAccount(accountId: string): Promise<void> {
  removeAccountState(accountId)
  forgetChatOutbox(accountId)
  await window.hubbub.accounts.remove(accountId)
  const prefs = usePrefs.getState()
  const { [accountId]: _a, ...lastRooms } = prefs.lastRooms
  const { [accountId]: _b, ...localCategories } = prefs.localCategories
  const { [accountId]: _c, ...mailListFilters } = prefs.mailListFilters
  prefs.set({ lastRooms, localCategories, mailListFilters })
}

export async function updateAccountInfo(
  accountId: string,
  patch: { label?: string; color?: string }
): Promise<void> {
  const list = await window.hubbub.accounts.update(accountId, patch)
  setApp((s) => {
    for (const info of list) if (s.accounts[info.id]) s.accounts[info.id].info = info
  })
}

export async function reorderAccounts(ids: string[]): Promise<void> {
  setApp({ accountOrder: ids })
  await window.hubbub.accounts.reorder(ids)
}

export async function setUserStatus(accountId: string, status: string): Promise<void> {
  try {
    const st = await talk(accountId).setUserStatus(status)
    setApp((s) => {
      const a = s.accounts[accountId]
      if (!a) return
      a.userStatus = st.status
      if (a.ownStatus) a.ownStatus = { ...a.ownStatus, ...st }
    })
  } catch (err) {
    showToast(t('notices:status.couldNotSet', { error: errorText(err) }), 'error')
  }
}

// --- Messages -------------------------------------------------------------------

export interface SendExtras {
  replyTo?: number
  threadId?: number
  threadTitle?: string
  /** Nobody is notified */
  silent?: boolean
}

export async function sendMessage(
  accountId: string,
  token: string,
  text: string,
  extras: SendExtras = {}
): Promise<void> {
  const message = text.trim()
  if (!message) return
  // Without a connection, or behind messages to the conversation waiting for one: it waits with them
  if (mustWait(accountId, token)) return queueMessage(accountId, token, { ...extras, text: message })
  const key = chatKey(accountId, token)
  const referenceId = newReferenceId()
  setApp((s) => {
    const chat = (s.chats[key] ??= emptyChat())
    chat.pending.push({
      referenceId,
      message,
      timestamp: Math.floor(Date.now() / 1000),
      threadId: extras.threadId,
      replyTo: extras.replyTo,
      threadTitle: extras.threadTitle || undefined,
      silent: extras.silent || undefined
    })
  })
  await deliver(accountId, token, referenceId)
}

const pendingMessage = (accountId: string, token: string, referenceId: string): PendingMessage | undefined =>
  useApp.getState().chats[chatKey(accountId, token)]?.pending.find((x) => x.referenceId === referenceId)

/**
 * Sends a message as it was written. One that doesn't get through goes into the outbox: to go by itself
 * when the connection is back (the server may have it although no answer came, which is looked at
 * first), or held with the server's reason
 */
async function deliver(accountId: string, token: string, referenceId: string): Promise<void> {
  const key = chatKey(accountId, token)
  const p = pendingMessage(accountId, token, referenceId)
  if (!p) return
  try {
    const sent = await talk(accountId).send(token, {
      message: p.message,
      referenceId,
      replyTo: p.replyTo || undefined,
      threadId: p.replyTo ? undefined : p.threadId || undefined,
      threadTitle: p.threadTitle || undefined,
      silent: p.silent || undefined
    })
    if (sent) applyMessages(key, [sent], true)
    setApp((s) => {
      const chat = s.chats[key]
      if (chat) chat.pending = chat.pending.filter((x) => x.referenceId !== referenceId)
    })
    keepUnreadWhileOpen(null)
    scheduleMarkRead()
    const target = p.replyTo || p.threadId
    if (target) {
      const chat = useApp.getState().chats[key]
      const m = chat?.byId[target]
      followAfterReply(accountId, token, m ? rootOf(m, chat.byId) : target)
    }
  } catch (err) {
    setApp((s) => {
      const chat = s.chats[key]
      if (chat) chat.pending = chat.pending.filter((x) => x.referenceId !== referenceId)
    })
    await queueMessage(accountId, token, {
      text: p.message,
      referenceId,
      tried: true,
      replyTo: p.replyTo,
      threadId: p.threadId,
      threadTitle: p.threadTitle,
      silent: p.silent,
      ...(waitsForConnection(err) ? {} : { error: errorText(err) })
    })
  }
}

export async function editMessage(
  accountId: string,
  token: string,
  id: number,
  text: string
): Promise<boolean> {
  try {
    const res = await talk(accountId).edit(token, id, text.trim())
    if (res) applyMessages(chatKey(accountId, token), [res])
    return true
  } catch (err) {
    showToast(t('notices:chat.couldNotEdit', { error: errorText(err) }), 'error')
    return false
  }
}

/** Deletes a message, or all of the files sent together that show as it (`group`) */
export function confirmDeleteMessage(
  accountId: string,
  token: string,
  msg: ChatMessage,
  group?: ChatMessage[]
): void {
  setApp({
    modal: {
      type: 'confirm',
      title: t('notices:chat.deleteTitle'),
      body: group ? t('notices:chat.deleteBodyFiles', { count: group.length }) : t('notices:chat.deleteBody'),
      confirmLabel: t('common:actions.delete'),
      danger: true,
      onConfirm: async () => {
        try {
          for (const m of group ?? [msg]) {
            const res = await talk(accountId).deleteMessage(token, m.id)
            if (res) applyMessages(chatKey(accountId, token), [res])
          }
        } catch (err) {
          showToast(t('notices:chat.couldNotDelete', { error: errorText(err) }), 'error')
        }
      }
    }
  })
}

export async function toggleReaction(
  accountId: string,
  token: string,
  msg: ChatMessage,
  emoji: string
): Promise<void> {
  const key = chatKey(accountId, token)
  const has = !!msg.reactionsSelf?.includes(emoji)
  /** Shows your reaction given (or taken back), unless it's shown so already */
  const show = (mine: boolean): void =>
    setApp((s) => {
      const m = s.chats[key]?.byId[msg.id]
      if (!m || !!m.reactionsSelf?.includes(emoji) === mine) return
      const r = { ...reactions(m) }
      r[emoji] = (r[emoji] ?? 0) + (mine ? 1 : -1)
      if (r[emoji] <= 0) delete r[emoji]
      m.reactions = r
      m.reactionsSelf = mine
        ? [...(m.reactionsSelf ?? []), emoji]
        : (m.reactionsSelf ?? []).filter((e) => e !== emoji)
    })
  // Optimistic update
  show(!has)
  if (!has) usePrefs.getState().rememberEmoji(emoji)
  try {
    if (has) await talk(accountId).unreact(token, msg.id, emoji)
    else await talk(accountId).react(token, msg.id, emoji)
  } catch (err) {
    // Not taken: shown as it was
    show(has)
    showToast(t('notices:chat.couldNotReact', { error: errorText(err) }), 'error')
  }
}

export function messageLink(accountId: string, token: string, id: number): string {
  const a = account(accountId)
  return `${a?.info.serverUrl ?? ''}/index.php/call/${token}#message_${id}`
}

export interface PostFilesOptions {
  /** The message's text, shown with the last file (or sent after the files on servers without captions) */
  caption?: string
  threadId?: number
  replyTo?: number
  threadTitle?: string
  silent?: boolean
  /** A recording sent as a voice message (with a player instead of a file card) */
  voice?: boolean
}

/** An upload stopped on purpose */
class Cancelled extends Error {}

/**
 * Sends files into a conversation: uploads the ones from this computer (into the conversation's
 * attachment folder, or the Talk folder on older servers) and shares the ones already in Nextcloud.
 * The text goes with the last file, as in Talk. Resolves with the files that couldn't be sent and
 * whether the text was.
 */
export async function postFiles(
  accountId: string,
  token: string,
  files: PendingFile[],
  opts: PostFilesOptions = {}
): Promise<{ failed: PendingFile[]; textSent: boolean }> {
  // Without a connection, or behind messages waiting for one: into the outbox, to go when it's back
  if (mustWait(accountId, token)) return outboxOrBack(accountId, token, files, opts)
  const a = account(accountId)
  if (!a?.caps) return { failed: files, textSent: !opts.caption }
  const api = talk(accountId)
  const useAttachmentApi = !!a.caps.config.attachments?.['conversation-subfolders']
  const baseFolder = (a.caps.config.attachments?.folder || '/Talk').replace(/\/+$/, '')
  const captions = hasFeature(a, 'media-caption')
  const failed: PendingFile[] = []
  let textSent = !opts.caption
  /** Waiting in the outbox (the connection went half way) */
  let waiting = 0
  // Several files are marked as sent together, for Hubbub to show them as one message
  const referenceIds = files.length > 1 ? batchReferenceIds(files.length) : [newReferenceId()]

  for (const [i, f] of files.entries()) {
    const meta = fileMeta(opts, i, files.length, captions)
    const referenceId = referenceIds[i]
    try {
      if (f.path) {
        await api.shareFile(token, f.path, referenceId, meta)
      } else if (f.upload) {
        // Uploaded already, when it was added
        const { state, path, draft } = f.upload
        if (state !== 'done' || !path) throw new Error(t('notices:chat.notUploaded'))
        if (draft) await api.postAttachment(token, path, f.name, referenceId, meta)
        else await api.shareFile(token, path, referenceId, meta)
      } else if (f.file) {
        // How far it is shows above the message box
        const data = await f.file.arrayBuffer()
        const contentType = f.file.type
        const target = { kind: 'chat', token } as const
        if (useAttachmentApi) {
          const { folder } = await api.attachmentFolder(token, [f.name])
          const path = `${folder.replace(/\/+$/, '')}/${crypto.randomUUID()}-${f.name}`
          const up = await trackedUpload({ accountId, remotePath: path, data, contentType }, target, f.name)
          if (up.cancelled) throw new Cancelled()
          if (!up.ok) throw uploadError(up)
          await api.postAttachment(token, path, f.name, referenceId, meta)
        } else {
          const up = await trackedUpload(
            { accountId, remotePath: `${baseFolder}/${f.name}`, data, contentType },
            target,
            f.name
          )
          if (up.cancelled) throw new Cancelled()
          if (!up.ok) throw uploadError(up)
          await api.shareFile(token, up.path, referenceId, meta)
        }
      }
      if (meta.caption) textSent = true
    } catch (err) {
      // The connection went: this file and those after it wait in the outbox, with the text, as they were
      // meant (the same reference ids: the server may have this one although no answer came)
      if (!(err instanceof Cancelled) && waitsForConnection(err)) {
        const rest = files.slice(i)
        const left = await outboxOrBack(accountId, token, rest, {
          ...opts,
          referenceIds: referenceIds.slice(i),
          tried: true
        })
        failed.push(...left.failed)
        if (!left.failed.length) waiting = rest.length
        if (left.textSent) textSent = true
        break
      }
      failed.push(f)
      // A cancelled one goes back into the message box, without more ado
      if (!(err instanceof Cancelled))
        showToast(t('notices:chat.fileNotSent', { name: f.name, error: errorText(err) }), 'error')
    }
  }
  // Servers without captions: the text as a message of its own, after the files (or with those waiting)
  if (opts.caption && !captions && !textSent) {
    await sendMessage(accountId, token, opts.caption, {
      threadId: opts.threadId,
      replyTo: opts.replyTo,
      threadTitle: files.length ? undefined : opts.threadTitle,
      silent: opts.silent
    })
    textSent = true
  }
  const sent = files.length - failed.length - waiting
  if (sent && files.some((f) => f.file))
    showToast(
      sent === 1
        ? t('notices:chat.sentFile', { name: files[0].name })
        : t('notices:chat.sentFiles', { count: sent })
    )
  return { failed, textSent }
}

/** Files (and their text) into the outbox; those that can't wait there (no copy could be kept) come back */
async function outboxOrBack(
  accountId: string,
  token: string,
  files: PendingFile[],
  opts: PostFilesOptions & { referenceIds?: string[]; tried?: boolean }
): Promise<{ failed: PendingFile[]; textSent: boolean }> {
  try {
    await queueMessage(accountId, token, { ...opts, text: opts.caption ?? '', files })
    return { failed: [], textSent: true }
  } catch (err) {
    showToast(t('notices:chatOutbox.notKept', { error: errorText(err) }), 'error')
    return { failed: files, textSent: !opts.caption }
  }
}

// --- Conversations --------------------------------------------------------------

function patchRoom(accountId: string, token: string, fn: (r: Room) => void): void {
  setApp((s) => {
    const r = s.accounts[accountId]?.rooms[token]
    if (r) fn(r)
  })
}

/** Archives a conversation (out of the list, under Archived when that is shown), or brings it back */
export async function setArchived(accountId: string, token: string, archived: boolean): Promise<void> {
  patchRoom(accountId, token, (r) => void (r.isArchived = archived))
  try {
    await talk(accountId).setArchived(token, archived)
    showToast(
      archived
        ? usePrefs.getState().showArchived
          ? t('notices:conversation.archived')
          : t('notices:conversation.archivedHint')
        : t('notices:conversation.unarchived')
    )
  } catch (err) {
    patchRoom(accountId, token, (r) => void (r.isArchived = !archived))
    showToast(
      archived
        ? t('notices:conversation.couldNotArchive', { error: errorText(err) })
        : t('notices:conversation.couldNotUnarchive', { error: errorText(err) }),
      'error'
    )
  }
}

export async function toggleFavorite(accountId: string, token: string): Promise<void> {
  const room = account(accountId)?.rooms[token]
  if (!room) return
  const next = !room.isFavorite
  patchRoom(accountId, token, (r) => void (r.isFavorite = next))
  try {
    await talk(accountId).setFavorite(token, next)
  } catch (err) {
    patchRoom(accountId, token, (r) => void (r.isFavorite = !next))
    showToast(t('notices:conversation.couldNotFavorite', { error: errorText(err) }), 'error')
  }
}

/**
 * The level a conversation notifies at when not muted, as Talk starts it: every message in direct
 * messages, mentions in channels. Talk takes only these levels, not its own "default".
 */
export function usualLevel(room: Room): number {
  return isDirect(room) ? NotificationLevel.Always : NotificationLevel.Mention
}

/** When a conversation notifies you; resolves with whether it worked */
export async function setNotificationLevel(
  accountId: string,
  token: string,
  level: number
): Promise<boolean> {
  const before = account(accountId)?.rooms[token]?.notificationLevel
  patchRoom(accountId, token, (r) => void (r.notificationLevel = level))
  try {
    await talk(accountId).setNotificationLevel(token, level)
    return true
  } catch (err) {
    if (before !== undefined) patchRoom(accountId, token, (r) => void (r.notificationLevel = before))
    showToast(t('notices:notifications.couldNotChangeLevel', { error: errorText(err) }), 'error')
    return false
  } finally {
    void getSync(accountId)?.refreshRooms()
  }
}

/** Mutes a conversation, or notifies as usual again; resolves with whether it worked */
export function setMuted(accountId: string, token: string, muted: boolean): Promise<boolean> {
  const room = account(accountId)?.rooms[token]
  if (!room) return Promise.resolve(false)
  return setNotificationLevel(accountId, token, muted ? NotificationLevel.Never : usualLevel(room))
}

/** Important conversations still notify while on Do not disturb */
export async function setImportant(accountId: string, token: string, on: boolean): Promise<void> {
  patchRoom(accountId, token, (r) => void (r.isImportant = on))
  try {
    await talk(accountId).setImportant(token, on)
    showToast(on ? t('notices:conversation.important') : t('notices:conversation.notImportant'))
  } catch (err) {
    showToast(t('notices:conversation.couldNotChange', { error: errorText(err) }), 'error')
  }
  void getSync(accountId)?.refreshRooms()
}

/** Sensitive conversations leave the message text out of notifications */
export async function setSensitive(accountId: string, token: string, on: boolean): Promise<void> {
  patchRoom(accountId, token, (r) => void (r.isSensitive = on))
  try {
    await talk(accountId).setSensitive(token, on)
    showToast(on ? t('notices:conversation.sensitive') : t('notices:conversation.notSensitive'))
  } catch (err) {
    showToast(t('notices:conversation.couldNotChange', { error: errorText(err) }), 'error')
  }
  void getSync(accountId)?.refreshRooms()
}

/** Marks the newest message as unread (Talk picks the message before it as the read marker). */
export async function markUnread(accountId: string, token: string): Promise<void> {
  try {
    applyReadMarker(accountId, token, await talk(accountId).markUnread(token))
  } catch (err) {
    showToast(t('notices:conversation.couldNotMarkUnread', { error: errorText(err) }), 'error')
  }
}

/** Mattermost's "Mark as Unread" on a post: everything from this message on becomes unread. */
export async function markUnreadFrom(accountId: string, token: string, msg: ChatMessage): Promise<void> {
  const chat = useApp.getState().chats[chatKey(accountId, token)]
  const before = chat?.ids.filter((id) => id < msg.id).at(-1)
  try {
    applyReadMarker(accountId, token, await talk(accountId).markRead(token, before ?? msg.id - 1))
  } catch (err) {
    showToast(t('notices:conversation.couldNotMarkUnread', { error: errorText(err) }), 'error')
  }
}

function applyReadMarker(accountId: string, token: string, room: Room | []): void {
  const s = useApp.getState()
  const a = s.accounts[accountId]
  const key = chatKey(accountId, token)
  if (s.activeAccountId === accountId && a?.view === 'room' && a.activeToken === token)
    keepUnreadWhileOpen(key)
  if (Array.isArray(room) || !room?.token) {
    // Older servers answer without the conversation
    void getSync(accountId)?.refreshRooms()
    return
  }
  setApp((st) => {
    const acc = st.accounts[accountId]
    if (acc?.rooms[token]) acc.rooms[token] = room
    const chat = st.chats[key]
    // Show the "New Messages" line where the conversation now becomes unread
    if (chat) chat.unreadFromId = room.unreadMessages > 0 ? room.lastReadMessage : null
  })
}

export async function markRoomRead(accountId: string, token: string): Promise<void> {
  const room = account(accountId)?.rooms[token]
  const last = room && !Array.isArray(room.lastMessage) ? room.lastMessage?.id : undefined
  if (!last) return
  patchRoom(accountId, token, (r) => {
    r.unreadMessages = 0
    r.unreadMention = false
  })
  await talk(accountId)
    .markRead(token, last)
    .catch(() => undefined)
}

export function confirmLeaveRoom(accountId: string, token: string): void {
  const room = account(accountId)?.rooms[token]
  if (!room) return
  setApp({
    modal: {
      type: 'confirm',
      title: t('notices:conversation.leaveTitle', { name: room.displayName }),
      body:
        room.type === RoomType.OneToOne
          ? t('notices:conversation.leaveDirect')
          : t('notices:conversation.leaveChannel'),
      confirmLabel: t('notices:conversation.leave'),
      danger: true,
      onConfirm: async () => {
        try {
          await talk(accountId).leave(token)
          setApp((s) => {
            const a = s.accounts[accountId]
            if (!a) return
            delete a.rooms[token]
            if (a.activeToken === token) a.activeToken = null
            closeGoneRhs(s, accountId)
          })
        } catch (err) {
          showToast(t('notices:conversation.couldNotLeave', { error: errorText(err) }), 'error')
        }
      }
    }
  })
}

async function openCreated(accountId: string, room: Room): Promise<void> {
  setApp((s) => {
    const a = s.accounts[accountId]
    if (a) a.rooms[room.token] = room
  })
  openRoom(accountId, room.token)
  void getSync(accountId)?.refreshRooms()
}

export async function createChannel(accountId: string, name: string, isPublic: boolean): Promise<void> {
  const room = await talk(accountId).createRoom({
    roomType: isPublic ? RoomType.Public : RoomType.Group,
    roomName: name.trim()
  })
  await openCreated(accountId, room)
}

export async function openDirectMessage(accountId: string, userId: string): Promise<string> {
  const room = await directMessageRoom(accountId, userId)
  await openCreated(accountId, room)
  return room.token
}

/** The one-to-one conversation with a user, created when there is none yet. */
async function directMessageRoom(accountId: string, userId: string): Promise<Room> {
  const existing = Object.values(account(accountId)?.rooms ?? {}).find(
    (r) => r.type === RoomType.OneToOne && r.name === userId
  )
  return (
    existing ?? talk(accountId).createRoom({ roomType: RoomType.OneToOne, invite: userId, source: 'users' })
  )
}

export interface PersonRef {
  id: string
  name: string
}

/**
 * Opens the conversation with exactly these people: the one-to-one for one person, otherwise a group
 * message. An existing group message with the same people is reused. Returns its token.
 */
export async function openConversationWith(accountId: string, people: PersonRef[]): Promise<string> {
  if (people.length === 1) return openDirectMessage(accountId, people[0].id)
  const a = account(accountId)
  const self = a?.user
  if (!a || !self) throw new Error('Not connected')
  const api = talk(accountId)
  const wanted = new Set(people.map((p) => p.id))

  for (const room of Object.values(a.rooms).filter(isGroupMessage)) {
    const members = await api.participants(room.token).catch(() => [])
    const others = members
      .filter((m) => m.actorType === 'users' && m.actorId !== self.id)
      .map((m) => m.actorId)
    if (others.length === wanted.size && others.every((id) => wanted.has(id))) {
      openRoom(accountId, room.token)
      return room.token
    }
  }

  const roomName = groupMessageName([self.displayname, ...people.map((p) => p.name)])
  let room: Room
  if (hasFeature(a, 'conversation-creation-all')) {
    // Talk only lets a conversation be "extended" from an existing one-to-one, like its own
    // "add people" does; that marks it as a group message for everyone
    const dm = await directMessageRoom(accountId, people[0].id)
    room = await api.createRoom({
      roomType: RoomType.Group,
      roomName,
      participants: { users: people.map((p) => p.id) },
      objectType: GROUP_MESSAGE,
      objectId: dm.token
    })
  } else {
    room = await api.createRoom({ roomType: RoomType.Group, roomName })
    for (const p of people) await api.addParticipant(room.token, p.id)
  }
  await openCreated(accountId, room)
  return room.token
}

/** An ad hoc call: opens the conversation with these people and calls them. */
export async function callPeople(
  accountId: string,
  people: PersonRef[],
  handover?: () => Promise<CallHandover | undefined>
): Promise<void> {
  const token = await openConversationWith(accountId, people)
  // Moving a running call goes straight on; a new one asks for the call options first
  if (handover) await startCall(accountId, token, { handover: await handover() })
  else await requestCall(accountId, token)
}

export async function joinListedRoom(accountId: string, token: string): Promise<void> {
  await talk(accountId).joinListed(token)
  const room = await talk(accountId).room(token)
  await openCreated(accountId, room)
}

// --- Categories -----------------------------------------------------------------

function serverTagsEnabled(accountId: string): boolean {
  return !!account(accountId)?.caps?.features.includes('conversation-tags')
}

export async function createCategory(accountId: string, name: string, moveToken?: string): Promise<void> {
  const trimmed = name.trim()
  if (!trimmed) return
  if (serverTagsEnabled(accountId)) {
    try {
      const tag = await talk(accountId).createTag(trimmed)
      setApp((s) => void s.accounts[accountId]?.tags.push(tag))
      if (moveToken) await moveRoomToCategory(accountId, moveToken, `tag:${tag.id}`)
    } catch (err) {
      showToast(t('notices:conversation.couldNotCreateCategory', { error: errorText(err) }), 'error')
    }
    return
  }
  const prefs = usePrefs.getState()
  const id = `local:${crypto.randomUUID()}`
  prefs.setLocalCategories(accountId, [
    ...(prefs.localCategories[accountId] ?? []),
    { id, name: trimmed, tokens: [] }
  ])
  if (moveToken) await moveRoomToCategory(accountId, moveToken, id)
}

export async function renameCategory(accountId: string, categoryId: string, name: string): Promise<void> {
  const trimmed = name.trim()
  if (!trimmed) return
  if (categoryId.startsWith('tag:')) {
    const tagId = categoryId.slice(4)
    try {
      await talk(accountId).renameTag(tagId, trimmed)
      setApp((s) => {
        const t = s.accounts[accountId]?.tags.find((x) => x.id === tagId)
        if (t) t.name = trimmed
      })
    } catch (err) {
      showToast(t('notices:conversation.couldNotRenameCategory', { error: errorText(err) }), 'error')
    }
    return
  }
  const prefs = usePrefs.getState()
  prefs.setLocalCategories(
    accountId,
    (prefs.localCategories[accountId] ?? []).map((c) => (c.id === categoryId ? { ...c, name: trimmed } : c))
  )
}

export function confirmDeleteCategory(accountId: string, cat: SidebarCategory): void {
  setApp({
    modal: {
      type: 'confirm',
      title: t('notices:conversation.deleteCategoryTitle', { name: cat.name }),
      body: t('notices:conversation.deleteCategoryBody'),
      confirmLabel: t('common:actions.delete'),
      danger: true,
      onConfirm: async () => {
        if (cat.tagId) {
          try {
            await talk(accountId).deleteTag(cat.tagId)
            setApp((s) => {
              const a = s.accounts[accountId]
              if (!a) return
              a.tags = a.tags.filter((t) => t.id !== cat.tagId)
              for (const r of Object.values(a.rooms)) r.tagIds = r.tagIds?.filter((t) => t !== cat.tagId)
            })
          } catch (err) {
            showToast(t('notices:conversation.couldNotDeleteCategory', { error: errorText(err) }), 'error')
          }
          return
        }
        const prefs = usePrefs.getState()
        prefs.setLocalCategories(
          accountId,
          (prefs.localCategories[accountId] ?? []).filter((c) => c.id !== cat.id)
        )
      }
    }
  })
}

export async function setCategoryCollapsed(accountId: string, cat: SidebarCategory): Promise<void> {
  if (cat.tagId) {
    const next = !cat.collapsed
    setApp((s) => {
      const t = s.accounts[accountId]?.tags.find((x) => x.id === cat.tagId)
      if (t) t.collapsed = next
    })
    await talk(accountId)
      .setTagCollapsed(cat.tagId, next)
      .catch(() => undefined)
    return
  }
  // Some categories start collapsed, so set the opposite of what is shown rather than toggling the stored flag
  usePrefs.getState().setCollapsed(accountId, cat.id, !cat.collapsed)
}

/** Moves a conversation into a category. Target is a category id from buildCategories. */
/** Marks a conversation as a meeting (or not), stored locally; matching Talk's own marking clears the choice. */
export function setMeeting(accountId: string, token: string, meeting: boolean): void {
  const room = account(accountId)?.rooms[token]
  if (!room) return
  const prefs = usePrefs.getState()
  prefs.setMeetingOverride(accountId, token, isMeeting(room) === meeting ? null : meeting)
  if (meeting) {
    // Meetings starts collapsed; open it so the conversation doesn't seem to vanish
    prefs.setCollapsed(accountId, 'meetings', false)
    showToast(t('notices:conversation.movedToMeetings', { name: room.displayName }))
  }
}

export async function moveRoomToCategory(accountId: string, token: string, target: string): Promise<void> {
  const a = account(accountId)
  const room = a?.rooms[token]
  if (!a || !room) return

  // Meetings is a category of its own; moving there (or back to Channels) marks the conversation
  if (target === 'meetings' || target === 'none') {
    if (target === 'meetings' || !isDirect(room)) setMeeting(accountId, token, target === 'meetings')
    target = 'none'
  }

  if (target === 'favorites') {
    if (!room.isFavorite) await toggleFavorite(accountId, token)
    return
  }
  if (room.isFavorite) await toggleFavorite(accountId, token)

  if (serverTagsEnabled(accountId)) {
    const customIds = new Set(a.tags.filter((t) => t.type === 'custom').map((t) => t.id))
    const keep = (room.tagIds ?? []).filter((id) => !customIds.has(id))
    const tagIds = target.startsWith('tag:') ? [...keep, target.slice(4)] : keep
    patchRoom(accountId, token, (r) => void (r.tagIds = tagIds))
    try {
      await talk(accountId).assignTags(token, tagIds)
    } catch (err) {
      showToast(t('notices:conversation.couldNotMove', { error: errorText(err) }), 'error')
      void getSync(accountId)?.refreshRooms()
    }
    return
  }

  const prefs = usePrefs.getState()
  const cats: LocalCategory[] = (prefs.localCategories[accountId] ?? []).map((c) => ({
    ...c,
    tokens:
      c.id === target ? [...c.tokens.filter((t) => t !== token), token] : c.tokens.filter((t) => t !== token)
  }))
  prefs.setLocalCategories(accountId, cats)
}

export async function jumpToMessage(accountId: string, token: string, messageId: number): Promise<void> {
  if (!account(accountId)?.rooms[token]) {
    showToast(t('notices:conversation.notInList'), 'error')
    return
  }
  openRoom(accountId, token)
  const key = chatKey(accountId, token)
  if (!useApp.getState().chats[key]?.byId[messageId]) {
    try {
      applyMessages(key, await talk(accountId).context(token, messageId, 30))
    } catch (err) {
      showToast(t('notices:chat.couldNotLoadMessage', { error: errorText(err) }), 'error')
    }
  }
  setApp({ jumpTo: { chatKey: key, id: messageId } })
  setTimeout(() => {
    if (useApp.getState().jumpTo?.id === messageId) setApp({ jumpTo: null })
  }, 4000)
}

export async function copyText(text: string, what = t('notices:chat.copied')): Promise<void> {
  try {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      // Refused while the call's own window has the focus (it shares this window's page)
      await window.hubbub.app.copyText(text)
    }
    showToast(what)
  } catch {
    showToast(t('notices:chat.noClipboard'), 'error')
  }
}
