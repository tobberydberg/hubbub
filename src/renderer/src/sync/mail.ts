import type {
  MailAddress,
  MailFolder,
  MailFolderRole,
  MailQuery,
  MailSummary,
  OutgoingMail,
  SecurityRequest
} from '@shared/mail'
import { onMailServer, type MailBackend, type Sending } from '@renderer/api/mail'
import { isAddedMail } from '@shared/mail'
import { unifiedAccounts } from '@renderer/lib/mail-added'
import { isMsMail, msMailGone } from '@renderer/api/mail-graph'
import {
  escapeHtml,
  forwardHeader,
  forwardSubject,
  identityFor,
  listPostAddress,
  quoteHeader,
  quoteText,
  replyRecipients,
  replyReferences,
  replySubject,
  takenBackExtras,
  shortName,
  textToHtml
} from '@renderer/lib/mail-compose'
import { countUnreadChange } from '@renderer/lib/mail-folders'
import {
  feedsToRead,
  firstPages,
  hasMore,
  nextPages,
  unifiedFolders,
  unifiedRoles,
  unifiedTotal,
  type FeedResult,
  type UnifiedFeed
} from '@renderer/lib/mail-unified'
import { parseQuery, withAddresses } from '@renderer/lib/mail-query'
import {
  cleanFilters,
  keptFilters,
  rankOf,
  readUntil,
  viewKey,
  withFilters,
  withPlaceFilters,
  type MailListFilter,
  type MailListOrder
} from '@renderer/lib/mail-list-view'
import { saveTracker, type SaveTracker } from '@renderer/lib/save-tracker'
import { retryDelay, worthKeeping, writtenPrint } from '@renderer/lib/mail-draft'
import { draftPrint } from '@renderer/lib/mail-close'
import { mailHtml } from '@renderer/lib/mail-format'
import { quoteSafe } from '@renderer/lib/mail-quote'
import { parseMailto } from '@renderer/lib/mailto'
import { readStoredList, withStrings } from '@renderer/lib/stored-state'
import { conversations, mailKey, singles, type Conversation } from '@renderer/lib/mail-threads'
import { imagesTrusted } from '@renderer/lib/mail-trust'
import { markReadDelay, startReadTimer } from '@renderer/lib/mail-mark-read'
import { t } from '@renderer/i18n'
import { plainSignature, signatureBlock } from '@renderer/lib/mail-signatures'
import { seedAccountSignatures, signatureForMessage } from './mail-signatures'
import { setApp, showToast, useApp } from '@renderer/store/app'
import {
  composeById,
  mailOf,
  placeKey,
  updateCompose,
  updateComposeById,
  updateMail,
  useMail,
  type Compose,
  type ComposeAttachment,
  type MailList,
  type MailPlace
} from '@renderer/store/mail'
import { usePrefs } from '@renderer/store/prefs'
import { showView } from './actions'
import { myAddresses as calendarAddressesOf } from './calendar'
import { noteMail, noteSent, scanCorrespondents } from './correspondents'
import { desktopNotify, kindLabel } from './desktop-notify'
import { focusAllows } from './focus'
import { featureOn, hasMail } from './features'
import { withPassphrases } from './passphrase'
import { onMailSourceChanged, sourceOf } from './mail-invitations'
import {
  addedMailGone,
  kindFor,
  mailServerKey,
  onAddedMailChanged,
  onceHere,
  serversShowing
} from './mail-added'
import {
  applyOfflineKeep,
  keepMailAhead,
  mailReachable,
  offlineMail,
  queuedMove,
  replayMail
} from './mail-offline'
import { putInOutbox } from './mail-outbox'
import { newMessageId, sendOutcome, checkSent } from '@renderer/lib/mail-outbox'
import { onRestart } from '@renderer/lib/mail-unsent'
import { dropUnsent, keepUnsent, leftUnsent, markUnsent, type Unsent } from './mail-unsent'
import { keepWriting, leftWriting } from './mail-kept'
import { offlineLimits } from '@renderer/lib/mail-offline'
import { isConnectionError } from '@renderer/lib/connection'
import { NeedsConnection, registerReplay, replayPending } from './offline'
import { dateLocale } from '@renderer/lib/locale'

// Mail in Hubbub: reading, organizing and writing mail, through Nextcloud Mail or straight from the mail
// server (as chosen in Settings → Mail). Changes show at once and are taken back when the server refuses
// them; moves and deletes can be undone for a while.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export const backendOf = (accountId: string): MailBackend => offlineMail(accountId, sourceOf(accountId))

// Mail changes made offline are sent from here, and the folders then read again
registerReplay('mail', async (accountId, change) => {
  const outcome = await replayMail(accountId, change)
  if (mailOf(accountId)?.accounts) {
    clearTimeout(refreshAfterReplay.get(accountId))
    refreshAfterReplay.set(
      accountId,
      setTimeout(() => void refreshMail(accountId), 1500)
    )
  }
  return outcome
})
const refreshAfterReplay = new Map<string, ReturnType<typeof setTimeout>>()

/** Whether a server has mail to show: Nextcloud Mail with an account, or a mail server set up (asked once) */
export const mailAvailable = (accountId: string): Promise<boolean> => hasMail(accountId)

/** Shows Mail for a server */
export function showMail(accountId: string): void {
  showView(accountId, 'mail')
  const m = mailOf(accountId)
  if (!m || m.backend !== sourceOf(accountId) || !m.accounts) void loadMail(accountId)
  else void refreshMail(accountId)
}

const folderOf = (accountId: string, account: string, folder: string): MailFolder | undefined =>
  mailOf(accountId)?.folders[account]?.find((f) => f.id === folder)

export const folderOfMessage = (accountId: string, m: MailSummary): MailFolder | undefined =>
  folderOf(accountId, m.account, m.folder)

/** The folder shown */
export function currentFolder(accountId: string): MailFolder | undefined {
  const place = mailOf(accountId)?.place
  return place?.kind === 'folder' ? folderOf(accountId, place.account, place.folder) : undefined
}

/** A folder with a role in an account, as known */
export const roleFolder = (
  accountId: string,
  account: string,
  role: MailFolderRole
): MailFolder | undefined => mailOf(accountId)?.folders[account]?.find((f) => f.role === role)

/** The mail accounts All inboxes gathers: all of them but those left out (Settings → Mail → Accounts) */
export function inUnified<A extends { id: string }>(accountId: string, accounts: A[]): A[] {
  const prefs = usePrefs.getState()
  return unifiedAccounts(accounts, accountId, prefs.mailAdded, prefs.mailUnifiedSkip)
}

/** The folders shown for all accounts at once (Inbox, Sent, …): as chosen, with two mail accounts or more */
export function unifiedShown(accountId: string): MailFolderRole[] {
  if (inUnified(accountId, mailOf(accountId)?.accounts ?? []).length < 2) return []
  return unifiedRoles(usePrefs.getState().mailUnified[accountId])
}

/** The folders a place shows: the folder, or that folder of each account (All accounts) */
export function placeFolders(accountId: string, place = mailOf(accountId)?.place): MailFolder[] {
  const m = mailOf(accountId)
  if (!m || !place) return []
  if (place.kind === 'unified')
    return unifiedFolders(inUnified(accountId, m.accounts ?? []), m.folders, place.role)
  const f = place.kind === 'folder' ? folderOf(accountId, place.account, place.folder) : undefined
  return f ? [f] : []
}

/** Whether a message is in the place shown (not elsewhere in its conversation, such as in Sent) */
export function inPlace(accountId: string, m: MailSummary): boolean {
  const place = mailOf(accountId)?.place
  if (place?.kind === 'folder') return m.folder === place.folder && m.account === place.account
  if (place?.kind === 'unified') return folderOfMessage(accountId, m)?.role === place.role
  return false
}

/** The kind of folder shown (Inbox, Drafts, …), of one account or all of them */
export function shownRole(accountId: string): MailFolderRole | undefined {
  const place = mailOf(accountId)?.place
  return place?.kind === 'unified' ? place.role : currentFolder(accountId)?.role
}

/** Mail's usual place: the first account's inbox */
function homePlace(accounts: { id: string }[], folders: Record<string, MailFolder[]>): MailPlace | null {
  const first = accounts[0]
  const inbox = first && (folders[first.id]?.find((f) => f.role === 'inbox') ?? folders[first.id]?.[0])
  return inbox ? { kind: 'folder', account: first.id, folder: inbox.id } : null
}

/** All accounts shown but no longer chosen (or one account left): the first account's inbox instead */
export function leaveUnified(accountId: string): void {
  const m = mailOf(accountId)
  if (m?.place?.kind !== 'unified' || unifiedShown(accountId).includes(m.place.role)) return
  const home = m.accounts && homePlace(m.accounts, m.folders)
  if (home) void openPlace(accountId, home)
}

/** Reads the mail accounts and their folders, and shows the inbox (or the place shown before) */
export async function loadMail(accountId: string): Promise<void> {
  const kind = sourceOf(accountId)
  const backend = offlineMail(accountId, kind)
  updateMail(
    accountId,
    (m) => {
      m.error = undefined
    },
    kind
  )
  try {
    const accounts = await backend.accounts()
    const folders: Record<string, MailFolder[]> = {}
    await Promise.all(
      accounts.map(async (a) => {
        folders[a.id] = await backend.folders(a.id)
      })
    )
    // Each address's signatures, the first time from the one it had
    seedAccountSignatures(accounts)
    // Filters remembered for folders that are no more
    forgetGoneFilters(accountId, folders)
    updateMail(accountId, (m) => {
      m.accounts = accounts
      m.folders = folders
      if (!accounts.length)
        m.error = kind === 'nextcloud' ? t('notices:mail.noNextcloudAccount') : t('notices:mail.noMailServer')
      const place = m.place
      const valid =
        place?.kind === 'scheduled' ||
        (place?.kind === 'folder' && folders[place.account]?.some((f) => f.id === place.folder)) ||
        (place?.kind === 'unified' &&
          inUnified(accountId, accounts).length > 1 &&
          unifiedRoles(usePrefs.getState().mailUnified[accountId]).includes(place.role))
      if (!valid) m.place = homePlace(accounts, folders)
    })
    updateBadge(accountId)
    // Messages that were on their way out when Hubbub quit
    if (accounts.length) void resumeUnsent(accountId)
    // Messages that were being written when Hubbub quit: put aside, to take up again
    if (accounts.length) void resumeWriting(accountId)
    // Everyone you've mailed with, for To, Cc and Bcc: read through once a week, after Mail has settled
    setTimeout(() => void scanCorrespondents(accountId), 30_000)
    // The last 30 days kept on this computer, to read offline
    setTimeout(() => {
      const still = (): boolean => sourceOf(accountId) === kind && !!mailOf(accountId)?.accounts
      const own = accounts.filter((a) => !isMsMail(a.id) && !isAddedMail(a.id))
      const microsoft = accounts.filter((a) => isMsMail(a.id))
      const added = accounts.filter((a) => isAddedMail(a.id))
      if (own.length) void keepMailAhead(accountId, kind, own, folders, still)
      if (microsoft.length) void keepMailAhead(accountId, 'graph', microsoft, folders, still)
      if (added.length) void keepMailAhead(accountId, 'added', added, folders, still)
    }, 20_000)
    if (mailOf(accountId)?.place) await loadList(accountId)
  } catch (err) {
    updateMail(accountId, (m) => {
      m.accounts = m.accounts ?? []
      m.error = errorText(err)
    })
  }
}

/** Reads the folders again (for their unread counts) */
export async function refreshFolders(accountId: string): Promise<void> {
  const m = mailOf(accountId)
  if (!m?.accounts) return
  const backend = backendOf(accountId)
  const folders: Record<string, MailFolder[]> = {}
  try {
    await Promise.all(
      m.accounts.map(async (a) => {
        folders[a.id] = await backend.folders(a.id)
      })
    )
    updateMail(accountId, (s) => {
      s.folders = folders
    })
    updateBadge(accountId)
  } catch {
    // The counts stay as they were
  }
}

/** Unread in the inboxes, for the Mail button */
export function inboxUnread(accountId: string): number {
  const m = mailOf(accountId)
  if (!m) return 0
  return Object.values(m.folders)
    .flat()
    .filter((f) => f.role === 'inbox')
    .reduce((n, f) => n + f.unread, 0)
}

function updateBadge(accountId: string): void {
  useMail.setState((s) => {
    s.unread[accountId] = inboxUnread(accountId)
  })
}

/** Reads the folders and the list shown again, and looks for new mail */
export async function refreshMail(accountId: string): Promise<void> {
  await refreshFolders(accountId)
  const m = mailOf(accountId)
  if (m?.place?.kind === 'folder' || m?.place?.kind === 'unified') await loadList(accountId, false, true)
  if (m?.place?.kind === 'scheduled') await loadScheduled(accountId)
}

/** Shows a folder (or the scheduled messages) */
export async function openPlace(accountId: string, place: MailPlace): Promise<void> {
  updateMail(accountId, (m) => {
    m.place = place
    m.query = ''
    m.selected = []
    m.anchor = undefined
    m.open = null
    m.list = null
  })
  if (place.kind === 'scheduled') await loadScheduled(accountId)
  else if (place.kind === 'folder' || place.kind === 'unified') await loadList(accountId)
}

/** The list's filters on for a place (kept per folder, also across restarts) */
export function listFilters(accountId: string, place = mailOf(accountId)?.place): MailListFilter[] {
  return cleanFilters(usePrefs.getState().mailListFilters[accountId]?.[placeKey(place ?? null, '')])
}

/** Shows only what the filters let through, in the folder shown: the whole folder is searched */
export async function setListFilters(accountId: string, filters: MailListFilter[]): Promise<void> {
  const prefs = usePrefs.getState()
  const key = placeKey(mailOf(accountId)?.place ?? null, '')
  prefs.set({
    mailListFilters: {
      ...prefs.mailListFilters,
      [accountId]: withPlaceFilters(prefs.mailListFilters[accountId], key, filters)
    }
  })
  updateMail(accountId, (m) => {
    m.selected = m.open ? [m.open.key] : []
    m.anchor = undefined
  })
  await loadList(accountId)
}

/** The filters kept for folders that are gone forgotten, once the folders have been read */
function forgetGoneFilters(accountId: string, folders: Record<string, MailFolder[]>): void {
  const prefs = usePrefs.getState()
  const kept = prefs.mailListFilters[accountId]
  if (!kept) return
  const keys = Object.fromEntries(
    Object.entries(folders).map(([account, list]) => [
      account,
      list.map((f) => placeKey({ kind: 'folder', account, folder: f.id }, ''))
    ])
  )
  const left = keptFilters(kept, keys, (a) => msMailGone(a) || addedMailGone(a))
  if (left !== kept) prefs.set({ mailListFilters: { ...prefs.mailListFilters, [accountId]: left } })
}

/** Newest or oldest on top, for every folder (kept) */
export async function setListOrder(accountId: string, order: MailListOrder): Promise<void> {
  usePrefs.getState().set({ mailListOrder: order })
  await loadList(accountId)
}

const listOrder = (): MailListOrder => usePrefs.getState().mailListOrder

/** What the list shown is: its place and search, its filters and its order */
const listKeyOf = (accountId: string, place: MailPlace, query: string): string =>
  `${placeKey(place, query)}|${viewKey(listFilters(accountId, place), listOrder())}`

/** A mail account's addresses: its own and those it sends from */
function addressesOf(accountId: string, account: string): string[] {
  const a = mailOf(accountId)?.accounts?.find((x) => x.id === account)
  return a ? [a.email, ...a.identities.map((i) => i.email)] : []
}

/** What a folder's list asks its server for: the search, the filters, and to:me as the account's addresses */
function queryFor(accountId: string, folder: MailFolder): MailQuery | null {
  const m = mailOf(accountId)
  return withAddresses(
    withFilters(parseQuery(m?.query ?? ''), listFilters(accountId)),
    addressesOf(accountId, folder.account)
  )
}

/**
 * A page of a folder's list, in the order chosen. No server can be asked for invitations (reliably): the
 * pages are looked through until some are found (and the list reads on while it isn't full)
 */
function readPage(
  backend: MailBackend,
  folder: MailFolder,
  cursor: string | undefined,
  query: MailQuery | null
): ReturnType<MailBackend['list']> {
  const read = (c: string | undefined): ReturnType<MailBackend['list']> =>
    backend.list(folder, c, query, listOrder())
  return query?.invitation ? readUntil(read, cursor, (m) => !!m.invitation) : read(cursor)
}

export async function searchMail(accountId: string, query: string): Promise<void> {
  updateMail(accountId, (m) => {
    m.query = query
    m.selected = []
    m.anchor = undefined
  })
  await loadList(accountId)
}

/** Reads the folder's messages: the first page again, or (`more`) the next one */
export async function loadList(accountId: string, more = false, quiet = false): Promise<void> {
  const m = mailOf(accountId)
  const place = m?.place
  if (m && place?.kind === 'unified') return loadUnified(accountId, place, more, quiet)
  if (!m || place?.kind !== 'folder') return
  const folder = folderOf(accountId, place.account, place.folder)
  if (!folder) return
  const key = listKeyOf(accountId, place, m.query)
  if (more && (!m.list?.next || m.list.loading || m.list.key !== key)) return
  const cursor = more ? m.list?.next : undefined
  updateMail(accountId, (s) => {
    if (s.list?.key === key) {
      s.list.loading = true
      if (!quiet) s.list.error = undefined
    } else s.list = { key, messages: [], loading: true }
  })
  const backend = backendOf(accountId)
  try {
    if (!more && !m.query) await backend.refresh(folder).catch(() => undefined)
    const r = await readPage(backend, folder, cursor, queryFor(accountId, folder))
    noteMail(accountId, r.messages)
    updateMail(accountId, (s) => {
      if (s.list?.key !== key) return
      if (more) {
        const known = new Set(s.list.messages.map(mailKey))
        s.list.messages.push(...r.messages.filter((x) => !known.has(mailKey(x))))
        s.list.next = r.next
      } else {
        // Looking again: the later pages read before stay (those below this page in the list's order)
        const rank = rankOf(listOrder())
        const last = r.messages[r.messages.length - 1]
        const lowest = last ? rank(last) : -Infinity
        const fresh = new Set(r.messages.map(mailKey))
        const later =
          quiet && r.next !== undefined
            ? s.list.messages.filter((x) => rank(x) < lowest && !fresh.has(mailKey(x)))
            : []
        s.list.messages = [...r.messages, ...later]
        s.list.next = later.length ? s.list.next : r.next
      }
      s.list.total = r.total
      s.list.kept = r.kept
      s.list.loading = false
      s.list.error = undefined
      // Keep the open conversation's messages up to date
      if (s.open) {
        const byKey = new Map(s.list.messages.map((x) => [mailKey(x), x]))
        s.open.messages = s.open.messages.map((x) => byKey.get(mailKey(x)) ?? x)
      }
    })
    if (!more) void loadSnoozed(accountId, folder)
  } catch (err) {
    updateMail(accountId, (s) => {
      if (s.list?.key !== key) return
      s.list.loading = false
      s.list.error = errorText(err)
    })
  }
}

/**
 * Reads All accounts' list: the first page of each account's folder again, or (`more`) the next page of
 * those the others wait for, merged newest first. An account that can't be read is left out, saying so.
 */
async function loadUnified(
  accountId: string,
  place: Extract<MailPlace, { kind: 'unified' }>,
  more: boolean,
  quiet: boolean
): Promise<void> {
  const m = mailOf(accountId)
  if (!m) return
  const key = listKeyOf(accountId, place, m.query)
  const order = listOrder()
  const folders = placeFolders(accountId, place)
  if (more && (!m.list?.next || m.list.loading || m.list.key !== key || !m.list.feeds)) return
  updateMail(accountId, (s) => {
    if (s.list?.key === key) {
      s.list.loading = true
      if (!quiet) s.list.error = undefined
    } else s.list = { key, messages: [], loading: true }
  })
  const backend = backendOf(accountId)
  let kept = false
  const read = async (f: MailFolder, cursor?: string): Promise<FeedResult> => {
    try {
      if (!cursor && !m.query) await backend.refresh(f).catch(() => undefined)
      const r = await readPage(backend, f, cursor, queryFor(accountId, f))
      noteMail(accountId, r.messages)
      if (r.kept) kept = true
      return { page: r }
    } catch (err) {
      return { error: errorText(err) }
    }
  }
  /** The pages read, merged into the list (when it's still the one shown) */
  const show = (merge: (list: MailList) => { feeds: UnifiedFeed[]; shown: MailSummary[] }): void =>
    updateMail(accountId, (s) => {
      if (s.list?.key !== key) return
      const r = merge(s.list)
      s.list.feeds = r.feeds
      s.list.messages = r.shown
      s.list.next = hasMore(r.feeds) ? 'more' : undefined
      s.list.total = unifiedTotal(r.feeds)
      if (!more) s.list.kept = kept
      s.list.loading = false
      // An account that couldn't be read doesn't hide the others
      const failed = r.feeds.filter((f) => f.error)
      s.list.error = failed.length
        ? failed
            .map((f) =>
              t('mail:unified.failed', {
                account: s.accounts?.find((a) => a.id === f.account)?.email || f.account,
                error: f.error
              })
            )
            .join('\n')
        : undefined
      if (s.open) {
        const byKey = new Map(s.list.messages.map((x) => [mailKey(x), x]))
        s.open.messages = s.open.messages.map((x) => byKey.get(mailKey(x)) ?? x)
      }
    })
  if (more) {
    const feeds = m.list?.feeds ?? []
    const results = await Promise.all(
      feedsToRead(feeds).flatMap((index) => {
        const feed = feeds[index]
        const f = folderOf(accountId, feed.account, feed.folder)
        const cursor = feed.next
        return f && cursor !== undefined
          ? [read(f, cursor).then((result) => ({ index, cursor, result }))]
          : []
      })
    )
    show((list) => nextPages(list.feeds ?? [], list.messages, results, order))
  } else {
    const results = await Promise.all(folders.map((f) => read(f)))
    show((list) =>
      firstPages(
        folders,
        results,
        quiet && list.feeds ? { feeds: list.feeds, shown: list.messages } : null,
        order
      )
    )
  }
}

async function loadSnoozed(accountId: string, folder: MailFolder): Promise<void> {
  if (folder.role !== 'snoozed' || !onMailServer(kindFor(accountId, folder.account))) return
  try {
    const until = await window.hubbub.mail.snoozed(mailServerKey(accountId, folder.account))
    updateMail(accountId, (m) => {
      m.snoozed = Object.fromEntries(
        Object.entries(until).map(([uid, at]) => [
          mailKey({ account: folder.account, folder: folder.id, id: uid }),
          at
        ])
      )
    })
  } catch {
    // Without the times
  }
}

export async function loadScheduled(accountId: string): Promise<void> {
  try {
    const list = await backendOf(accountId).scheduled()
    updateMail(accountId, (m) => {
      m.scheduled = list.sort((a, b) => a.sendAt - b.sendAt)
    })
  } catch (err) {
    updateMail(accountId, (m) => {
      m.scheduled = []
      m.error = errorText(err)
    })
  }
}

/** The list as rows: conversations, or messages one by one */
export function listRows(accountId: string): Conversation[] {
  const m = mailOf(accountId)
  const messages = m?.list?.messages ?? []
  if (!usePrefs.getState().mailConversations) return singles(messages)
  const rows = conversations(messages)
  // Oldest on top: by each conversation's newest message, the date its row shows
  return listOrder() === 'oldest' ? rows.sort((a, b) => a.messages[0].date - b.messages[0].date) : rows
}

// Reading

/** What stops the count to marking the open conversation read */
let stopReading: (() => void) | null = null

/**
 * Marks the unread messages of a conversation just opened read, as Settings → Mail says: right away, or
 * after some seconds of reading it (while it stays open on screen and the window has focus), or never
 */
function markReadWhenRead(accountId: string, key: string, unseen: MailSummary[]): void {
  stopReading?.()
  stopReading = null
  const delay = markReadDelay(usePrefs.getState().mailMarkRead)
  if (delay === null || !unseen.length) return
  const mark = (): void => {
    // Those still unread (one may have been marked by hand meanwhile)
    const open = mailOf(accountId)?.open
    const keys = new Set(unseen.map(mailKey))
    const still = (open?.messages ?? unseen).filter((x) => keys.has(mailKey(x)) && !x.seen)
    if (still.length) void setSeen(accountId, still, true, true)
  }
  if (!delay) return mark()
  stopReading = startReadTimer({
    delay,
    gone: () => mailOf(accountId)?.open?.key !== key,
    counting: () => {
      const app = useApp.getState()
      return (
        document.hasFocus() && app.activeAccountId === accountId && app.accounts[accountId]?.view === 'mail'
      )
    },
    done: mark
  })
}

/** Opens a conversation: shows its newest message (and those unread), and marks them read */
export function openConversation(accountId: string, conv: Conversation): void {
  const messages = conv.messages.slice().sort((a, b) => a.date - b.date)
  const latest = messages[messages.length - 1]
  const expanded = messages.filter((x) => x === latest || !x.seen).map(mailKey)
  updateMail(accountId, (m) => {
    m.open = { key: conv.key, messages, read: {}, expanded, unfolded: usePrefs.getState().mailUnfold }
    m.selected = [conv.key]
    m.anchor = conv.key
  })
  for (const x of messages) if (expanded.includes(mailKey(x))) void loadBody(accountId, x)
  void loadThread(accountId, latest, conv.key)
  markReadWhenRead(
    accountId,
    conv.key,
    messages.filter((x) => !x.seen && !x.draft)
  )
}

/** The rest of the conversation, from other folders (Sent) and pages */
async function loadThread(accountId: string, latest: MailSummary, key: string): Promise<void> {
  try {
    const thread = await backendOf(accountId).thread(latest)
    noteMail(accountId, thread)
    updateMail(accountId, (m) => {
      if (m.open?.key !== key) return
      const byId = new Map<string, MailSummary>()
      for (const x of [...thread, ...m.open.messages]) byId.set(x.messageId ?? mailKey(x), x)
      m.open.messages = [...byId.values()].sort((a, b) => a.date - b.date)
    })
  } catch {
    // The messages in the list are enough
  }
}

/** Reads a message's text (with pictures from the internet when trusted or asked for) */
export async function loadBody(accountId: string, m: MailSummary, remote?: boolean): Promise<void> {
  const key = mailKey(m)
  const folder = folderOfMessage(accountId, m)
  const load =
    remote ??
    (folder?.role !== 'junk' && imagesTrusted(usePrefs.getState().mailTrustedImages, m.from[0]?.email))
  updateMail(accountId, (s) => {
    if (!s.open) return
    s.open.read[key] = { ...s.open.read[key], loading: true, remote: load, error: undefined }
  })
  try {
    const body = await backendOf(accountId).body(m, load)
    updateMail(accountId, (s) => {
      if (s.open) s.open.read[key] = { body, loading: false, remote: load }
    })
  } catch (err) {
    updateMail(accountId, (s) => {
      if (s.open)
        s.open.read[key] = {
          loading: false,
          remote: load,
          error: errorText(err),
          ...(err instanceof NeedsConnection ? { offline: true } : {})
        }
    })
  }
}

export function toggleExpanded(accountId: string, m: MailSummary): void {
  const key = mailKey(m)
  let open = false
  updateMail(accountId, (s) => {
    if (!s.open) return
    open = !s.open.expanded.includes(key)
    s.open.expanded = open ? [...s.open.expanded, key] : s.open.expanded.filter((k) => k !== key)
  })
  if (open && !mailOf(accountId)?.open?.read[key]?.body) void loadBody(accountId, m)
}

/** Folds the open conversation's lines in the list away, or unfolds them again */
export function toggleUnfolded(accountId: string): void {
  updateMail(accountId, (s) => {
    if (s.open) s.open.unfolded = !s.open.unfolded
  })
}

/** A message picked from the open conversation's lines in the list: opened in the reader, and shown */
export function showInConversation(accountId: string, m: MailSummary): void {
  const key = mailKey(m)
  updateMail(accountId, (s) => {
    if (s.open) s.open.shown = key
  })
  if (!mailOf(accountId)?.open?.expanded.includes(key)) toggleExpanded(accountId, m)
}

export function closeConversation(accountId: string): void {
  stopReading?.()
  stopReading = null
  updateMail(accountId, (m) => {
    m.open = null
  })
}

/** Loads pictures from the internet for this message, and (`always`) from now on for a sender or domain */
export function allowImages(accountId: string, m: MailSummary, always?: 'sender' | 'domain'): void {
  const email = m.from[0]?.email?.toLowerCase()
  if (always && email) {
    const entry = always === 'domain' ? `@${email.split('@')[1]}` : email
    const prefs = usePrefs.getState()
    if (!prefs.mailTrustedImages.includes(entry))
      prefs.set({ mailTrustedImages: [...prefs.mailTrustedImages, entry] })
  }
  void loadBody(accountId, m, true)
}

// Selecting

/** The messages a selection stands for: every message of each conversation selected */
export function selectedMessages(accountId: string): MailSummary[] {
  const m = mailOf(accountId)
  if (!m) return []
  const rows = listRows(accountId)
  const keys = new Set(m.selected)
  const out = rows.filter((r) => keys.has(r.key)).flatMap((r) => r.messages)
  // The open conversation can have more (from other pages or Sent): those in the folder shown count
  if (m.open && keys.has(m.open.key)) {
    for (const x of m.open.messages)
      if (inPlace(accountId, x) && !out.some((o) => mailKey(o) === mailKey(x))) out.push(x)
  }
  return out
}

/** Clicking a row: opens it; with Cmd/Ctrl adds or removes it, with Shift selects from the last one */
export function selectRow(accountId: string, key: string, how: 'open' | 'toggle' | 'range'): void {
  const rows = listRows(accountId)
  const row = rows.find((r) => r.key === key)
  if (!row) return
  if (how === 'open') {
    openConversation(accountId, row)
    return
  }
  updateMail(accountId, (m) => {
    if (how === 'toggle') {
      m.selected = m.selected.includes(key) ? m.selected.filter((k) => k !== key) : [...m.selected, key]
      m.anchor = key
    } else {
      const from = rows.findIndex((r) => r.key === (m.anchor ?? key))
      const to = rows.findIndex((r) => r.key === key)
      const [a, b] = from < 0 ? [to, to] : [Math.min(from, to), Math.max(from, to)]
      m.selected = [...new Set([...m.selected, ...rows.slice(a, b + 1).map((r) => r.key)])]
    }
    if (m.selected.length !== 1) m.open = null
  })
}

export function selectAll(accountId: string): void {
  const rows = listRows(accountId)
  updateMail(accountId, (m) => {
    m.selected = rows.map((r) => r.key)
    m.open = null
  })
}

export function clearSelection(accountId: string): void {
  updateMail(accountId, (m) => {
    m.selected = m.open ? [m.open.key] : []
  })
}

/** Moves to the next or previous conversation in the list (j/k) */
export function step(accountId: string, by: 1 | -1, extend = false): void {
  const rows = listRows(accountId)
  const m = mailOf(accountId)
  const at = rows.findIndex((r) => r.key === (m?.open?.key ?? m?.anchor ?? m?.selected[0]))
  const next = rows[Math.max(0, Math.min(rows.length - 1, at < 0 ? 0 : at + by))]
  if (!next) return
  if (extend) {
    updateMail(accountId, (s) => {
      s.selected = [...new Set([...s.selected, next.key])]
      s.anchor = next.key
      s.open = null
    })
  } else openConversation(accountId, next)
  if (at >= rows.length - 5) void loadList(accountId, true)
}

// Changing messages

const keysOf = (ms: MailSummary[]): Set<string> => new Set(ms.map(mailKey))

/** Changes messages where they show (the list and the open conversation) */
function patch(accountId: string, ms: MailSummary[], fn: (m: MailSummary) => void): void {
  const keys = keysOf(ms)
  updateMail(accountId, (s) => {
    for (const m of s.list?.messages ?? []) if (keys.has(mailKey(m))) fn(m)
    for (const m of s.open?.messages ?? []) if (keys.has(mailKey(m))) fn(m)
  })
}

/** Takes messages out of the list (moved or deleted); the open conversation closes when they were it */
function drop(accountId: string, ms: MailSummary[]): void {
  const keys = keysOf(ms)
  updateMail(accountId, (s) => {
    if (s.list) s.list.messages = s.list.messages.filter((m) => !keys.has(mailKey(m)))
    if (s.open) {
      s.open.messages = s.open.messages.filter((m) => !keys.has(mailKey(m)))
      const left = s.open.messages.filter((m) => inPlace(accountId, m))
      if (!left.length) s.open = null
    }
    s.selected = s.selected.filter((k) => !keys.has(k))
  })
}

/** Counts messages just marked read (-1) or unread (1) in their folders' numbers: each one once */
function countUnread(accountId: string, ms: MailSummary[], each: 1 | -1): void {
  updateMail(accountId, (s) => countUnreadChange(s.folders, ms, each))
  updateBadge(accountId)
}

export async function setSeen(
  accountId: string,
  ms: MailSummary[],
  seen: boolean,
  quiet = false
): Promise<void> {
  const changing = ms.filter((m) => m.seen !== seen)
  if (!changing.length) return
  patch(accountId, changing, (m) => void (m.seen = seen))
  countUnread(accountId, changing, seen ? -1 : 1)
  try {
    await backendOf(accountId).setFlags(changing, { seen })
  } catch (err) {
    patch(accountId, changing, (m) => void (m.seen = !seen))
    countUnread(accountId, changing, seen ? 1 : -1)
    if (!quiet)
      showToast(
        t(seen ? 'notices:mail.couldNotMarkRead' : 'notices:mail.couldNotMarkUnread', {
          error: errorText(err)
        }),
        'error'
      )
  }
}

export async function setStarred(accountId: string, ms: MailSummary[], flagged: boolean): Promise<void> {
  const changing = ms.filter((m) => m.flagged !== flagged)
  if (!changing.length) return
  patch(accountId, changing, (m) => void (m.flagged = flagged))
  try {
    await backendOf(accountId).setFlags(changing, { flagged })
  } catch (err) {
    patch(accountId, changing, (m) => void (m.flagged = !flagged))
    showToast(
      t(flagged ? 'notices:mail.couldNotStar' : 'notices:mail.couldNotUnstar', { error: errorText(err) }),
      'error'
    )
  }
}

export async function setLabel(
  accountId: string,
  ms: MailSummary[],
  keyword: string,
  on: boolean
): Promise<void> {
  if (!ms.length) return
  const changing = ms.filter((m) => m.labels.includes(keyword) !== on)
  patch(accountId, changing, (m) => {
    m.labels = on ? [...m.labels, keyword] : m.labels.filter((l) => l !== keyword)
  })
  // A mail server's labels made here are kept with it (an added account's under its own id)
  const account = changing[0]?.account
  if (sourceOf(accountId) === 'imap' || isAddedMail(account)) {
    const at = mailServerKey(accountId, account)
    const prefs = usePrefs.getState()
    const known = prefs.mailLabels[at] ?? []
    if (on && !known.includes(keyword))
      prefs.set({ mailLabels: { ...prefs.mailLabels, [at]: [...known, keyword] } })
  }
  try {
    await backendOf(accountId).setLabel(changing, keyword, on)
  } catch (err) {
    patch(accountId, changing, (m) => {
      m.labels = on ? m.labels.filter((l) => l !== keyword) : [...m.labels, keyword]
    })
    showToast(
      t(on ? 'notices:mail.labelNotAdded' : 'notices:mail.labelNotRemoved', { error: errorText(err) }),
      'error'
    )
  }
}

let lastUndo: (() => void) | null = null

/** Takes back the last move or delete (z, or Undo on its toast) */
export function undoLast(): void {
  const undo = lastUndo
  lastUndo = null
  undo?.()
}

function offerUndo(text: string, undo: () => Promise<void>): void {
  const run = (): void => {
    if (lastUndo === run) lastUndo = null
    showToast(t('notices:mail.undoing'))
    undo().then(
      () => showToast(t('notices:mail.undone')),
      (err) => showToast(t('notices:mail.couldNotUndo', { error: errorText(err) }), 'error')
    )
  }
  lastUndo = run
  showToast(text, 'info', { label: t('common:actions.undo'), run })
}

/** Moves messages to a folder (with Undo, which finds them there by Message-ID and moves them back) */
export async function moveMessages(
  accountId: string,
  ms: MailSummary[],
  to: MailFolder,
  /** What the toast says, for the number of messages and the folder's name */
  say?: (count: number, folder: string) => string
): Promise<boolean> {
  const moving = ms.filter((m) => m.folder !== to.id || m.account !== to.account)
  if (!moving.length) return false
  if (new Set(moving.map((m) => m.account)).size > 1 || moving[0].account !== to.account) {
    showToast(t('notices:mail.moveWithinAccount'), 'error')
    return false
  }
  const undo = await moveWithin(accountId, moving, to)
  if (undo === false) return false
  const name = to.role ? t(`notices:mail.role.${to.role}`) : to.path.split(to.delimiter).pop()
  const count = moving.length
  movedToast(
    accountId,
    say ? say(count, name ?? '') : t('notices:mail.moved', { count, folder: name }),
    undo ? [undo] : []
  )
  return true
}

/**
 * Moves each account's messages to its own folder of a role (Archive, Trash, …; made when it has none),
 * with one toast and one Undo for all of them
 */
async function moveToRole(
  accountId: string,
  ms: MailSummary[],
  role: MailFolderRole,
  say: (count: number) => string
): Promise<void> {
  const undos: (() => Promise<void>)[] = []
  let count = 0
  for (const [account, list] of byAccount(ms)) {
    const to = await roleFor(accountId, account, role)
    const moving = to ? list.filter((m) => m.folder !== to.id) : []
    if (!to || !moving.length) continue
    const undo = await moveWithin(accountId, moving, to)
    if (undo === false) continue
    count += moving.length
    if (undo) undos.push(undo)
  }
  if (count) movedToast(accountId, say(count), undos)
}

/** Says what was moved, with Undo when it can be taken back */
function movedToast(accountId: string, text: string, undos: (() => Promise<void>)[]): void {
  if (!undos.length) return showToast(text)
  offerUndo(text, async () => {
    for (const undo of undos) await undo()
    await refreshMail(accountId)
  })
}

/**
 * Moves messages of one account to a folder of it: out of the list at once, back in it when the server
 * refuses (saying so). What takes it back, or null when it can't be (no Message-IDs); false when it failed.
 */
async function moveWithin(
  accountId: string,
  moving: MailSummary[],
  to: MailFolder
): Promise<(() => Promise<void>) | null | false> {
  drop(accountId, moving)
  const backend = backendOf(accountId)
  try {
    await backend.move(moving, to)
  } catch (err) {
    showToast(t('notices:mail.couldNotMove', { error: errorText(err) }), 'error')
    void refreshMail(accountId)
    return false
  }
  void refreshFolders(accountId)
  const where = new Map<string, string[]>()
  for (const m of moving) if (m.messageId) where.set(m.folder, [...(where.get(m.folder) ?? []), m.messageId])
  const back = new Map<string, MailSummary[]>()
  for (const m of moving) back.set(m.folder, [...(back.get(m.folder) ?? []), m])
  if (queuedMove(accountId, kindFor(accountId, to.account), moving, to))
    // Made offline: Undo takes the move waiting back (or moves them back to where they were shown)
    return async () => {
      if (queuedMove(accountId, kindFor(accountId, to.account), moving, to)) {
        for (const [folderId, ms] of back) {
          const f = folderOf(accountId, to.account, folderId)
          if (f) await backend.move(ms, f)
        }
      } else {
        for (const [folderId, ms] of where) {
          const f = folderOf(accountId, to.account, folderId)
          const found = f ? await backend.find(to, ms) : []
          if (f && found.length) await backend.move(found, f)
        }
      }
    }
  if (!where.size) return null
  return async () => {
    for (const [folderId, ids] of where) {
      const back = folderOf(accountId, to.account, folderId)
      if (!back) continue
      const found = await backend.find(to, ids)
      if (found.length) await backend.move(found, back)
    }
  }
}

export async function copyMessages(accountId: string, ms: MailSummary[], to: MailFolder): Promise<void> {
  const backend = backendOf(accountId)
  if (!backend.copy) return
  try {
    await backend.copy(ms, to)
    showToast(t('notices:mail.copied', { count: ms.length }))
    void refreshFolders(accountId)
  } catch (err) {
    showToast(t('notices:mail.couldNotCopy', { error: errorText(err) }), 'error')
  }
}

async function roleFor(accountId: string, account: string, role: MailFolderRole): Promise<MailFolder | null> {
  try {
    const f = await backendOf(accountId).ensureRole(account, role)
    if (!roleFolder(accountId, account, role)) await refreshFolders(accountId)
    return f
  } catch (err) {
    showToast(errorText(err), 'error')
    return null
  }
}

const byAccount = (ms: MailSummary[]): Map<string, MailSummary[]> => {
  const map = new Map<string, MailSummary[]>()
  for (const m of ms) map.set(m.account, [...(map.get(m.account) ?? []), m])
  return map
}

export async function archive(accountId: string, ms: MailSummary[]): Promise<void> {
  await moveToRole(accountId, ms, 'archive', (count) => t('notices:mail.archived', { count }))
}

/** Deletes: to Trash, or for good from Trash (after asking) */
export async function deleteMessages(accountId: string, ms: MailSummary[]): Promise<void> {
  const inTrash = ms.filter((m) => folderOfMessage(accountId, m)?.role === 'trash')
  const rest = ms.filter((m) => !inTrash.includes(m))
  if (rest.length) await moveToRole(accountId, rest, 'trash', (count) => t('notices:mail.deleted', { count }))
  if (inTrash.length) deleteForGood(accountId, inTrash)
}

/**
 * Moves an invitation's mail to Trash once it was answered from it (Settings → Mail), saying `text` on the
 * toast, with Undo. Offline, the move waits with the answer, to be sent when back.
 */
export async function trashAnsweredInvitation(
  accountId: string,
  m: MailSummary,
  text: string
): Promise<void> {
  if (folderOfMessage(accountId, m)?.role === 'trash') return
  const trash = await roleFor(accountId, m.account, 'trash')
  if (trash) await moveMessages(accountId, [m], trash, () => text)
}

export function deleteForGood(accountId: string, ms: MailSummary[]): void {
  setApp({
    modal: {
      type: 'confirm',
      title: t('notices:mail.deleteForGood.title', { count: ms.length }),
      body: t('notices:mail.deleteForGood.body'),
      confirmLabel: t('common:actions.delete'),
      danger: true,
      onConfirm: () => {
        drop(accountId, ms)
        backendOf(accountId)
          .remove(ms)
          .then(
            () => {
              showToast(t('notices:mail.deleted', { count: ms.length }))
              void refreshFolders(accountId)
            },
            (err) => {
              showToast(t('notices:mail.couldNotDelete', { error: errorText(err) }), 'error')
              void refreshMail(accountId)
            }
          )
      }
    }
  })
}

/** Reports as junk (to Junk), or not junk (back to the inbox) */
export async function setJunk(accountId: string, ms: MailSummary[], junk: boolean): Promise<void> {
  const backend = backendOf(accountId)
  await backend.setFlags(ms, { junk }).catch(() => undefined)
  await moveToRole(accountId, ms, junk ? 'junk' : 'inbox', (count) =>
    t(junk ? 'notices:mail.reportedJunk' : 'notices:mail.movedToInbox', { count })
  )
}

export async function snoozeMessages(accountId: string, ms: MailSummary[], until: number): Promise<void> {
  if (!ms.length) return
  drop(accountId, ms)
  try {
    // Each account's to its own Snoozed folder
    for (const list of byAccount(ms).values()) await backendOf(accountId).snooze(list, until)
    const when = new Date(until).toLocaleString(dateLocale(), {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    })
    showToast(t('notices:mail.snoozedUntil', { when }))
    void refreshFolders(accountId)
  } catch (err) {
    showToast(t('notices:mail.couldNotSnooze', { error: errorText(err) }), 'error')
    void refreshMail(accountId)
  }
}

export async function unsnoozeMessages(accountId: string, ms: MailSummary[]): Promise<void> {
  drop(accountId, ms)
  try {
    await backendOf(accountId).unsnooze(ms)
    showToast(t('notices:mail.unsnoozed'))
    void refreshFolders(accountId)
  } catch (err) {
    showToast(t('notices:mail.couldNotUnsnooze', { error: errorText(err) }), 'error')
    void refreshMail(accountId)
  }
}

// Folders

export async function markFolderRead(accountId: string, folder: MailFolder): Promise<void> {
  try {
    await backendOf(accountId).markAllRead(folder)
    updateMail(accountId, (m) => {
      for (const x of m.list?.messages ?? []) if (x.folder === folder.id) x.seen = true
    })
    await refreshFolders(accountId)
  } catch (err) {
    showToast(t('notices:mail.couldNotMarkRead', { error: errorText(err) }), 'error')
  }
}

export function emptyFolder(accountId: string, folder: MailFolder, name: string): void {
  setApp({
    modal: {
      type: 'confirm',
      title: t('notices:mail.emptyFolder.title', { name }),
      body: t('notices:mail.emptyFolder.body', { name }),
      confirmLabel: t('notices:mail.emptyFolder.confirm'),
      danger: true,
      onConfirm: () => {
        backendOf(accountId)
          .emptyFolder(folder)
          .then(
            () => refreshMail(accountId),
            (err) => showToast(t('notices:mail.emptyFolder.failed', { name, error: errorText(err) }), 'error')
          )
      }
    }
  })
}

export function newFolder(
  accountId: string,
  account: string,
  path: (name: string) => string,
  inside?: string
): void {
  setApp({
    modal: {
      type: 'ask-name',
      title: inside
        ? t('notices:mail.newFolder.titleIn', { name: inside })
        : t('notices:mail.newFolder.title'),
      placeholder: t('notices:mail.folderName'),
      confirmLabel: t('notices:mail.newFolder.confirm'),
      onSubmit: async (name) => {
        if (!name.trim()) return false
        try {
          await backendOf(accountId).createFolder(account, path(name))
          await refreshFolders(accountId)
        } catch (err) {
          showToast(t('notices:mail.newFolder.failed', { error: errorText(err) }), 'error')
          return false
        }
      }
    }
  })
}

export function renameFolder(
  accountId: string,
  folder: MailFolder,
  current: string,
  path: (name: string) => string
): void {
  setApp({
    modal: {
      type: 'ask-name',
      title: t('notices:mail.renameFolder.title', { name: current }),
      placeholder: t('notices:mail.folderName'),
      confirmLabel: t('notices:mail.renameFolder.confirm'),
      initial: current,
      onSubmit: async (name) => {
        if (!name.trim() || name.trim() === current) return
        try {
          await backendOf(accountId).renameFolder(folder, path(name))
          await refreshFolders(accountId)
          const m = mailOf(accountId)
          if (
            m?.place?.kind === 'folder' &&
            m.place.folder === folder.id &&
            onMailServer(kindFor(accountId, folder.account))
          ) {
            await openPlace(accountId, { kind: 'folder', account: folder.account, folder: path(name) })
          }
        } catch (err) {
          showToast(t('notices:mail.renameFolder.failed', { error: errorText(err) }), 'error')
          return false
        }
      }
    }
  })
}

export function deleteFolder(accountId: string, folder: MailFolder, name: string): void {
  setApp({
    modal: {
      type: 'confirm',
      title: t('notices:mail.deleteFolder.title', { name }),
      body: t('notices:mail.deleteFolder.body'),
      confirmLabel: t('notices:mail.deleteFolder.confirm'),
      danger: true,
      onConfirm: () => {
        backendOf(accountId)
          .deleteFolder(folder)
          .then(
            async () => {
              const m = mailOf(accountId)
              if (m?.place?.kind === 'folder' && m.place.folder === folder.id) {
                const inbox = roleFolder(accountId, folder.account, 'inbox')
                if (inbox)
                  await openPlace(accountId, { kind: 'folder', account: folder.account, folder: inbox.id })
              }
              await refreshFolders(accountId)
            },
            (err) => showToast(t('notices:mail.deleteFolder.failed', { error: errorText(err) }), 'error')
          )
      }
    }
  })
}

// Writing

type EditorContent = { html: string; text: string }

/**
 * Reads what the editor holds, for the message it's showing (set by the composer while it's open). What's
 * typed in the editor lives only there until it's read: when the editor goes away (made smaller before,
 * another part of Hubbub shown, another message taken up), what it holds is kept in the message first,
 * so the composer shows it again and the draft saves it.
 */
const readEditors = new Map<string, () => EditorContent | null>()
export function setEditorReader(id: string, fn: (() => EditorContent | null) | null): void {
  if (fn) {
    readEditors.set(id, fn)
    return
  }
  if (!readEditors.has(id)) return
  keepEditorText(id)
  readEditors.delete(id)
}

function editorContent(id: string): EditorContent | null {
  try {
    return readEditors.get(id)?.() ?? null
  } catch {
    return null
  }
}

/** What the editor holds now goes into its message (not a change: it's what was typed already) */
export function keepEditorText(id = useMail.getState().compose?.id): void {
  const c = id ? composeById(id) : undefined
  if (!c || c.plain) return
  const content = editorContent(c.id)
  if (!content || (content.html === c.startHtml && content.text === c.text)) return
  updateComposeById(c.id, (x) => {
    x.startHtml = content.html
    x.text = content.text
  })
}

/** What a message being written holds: the editor's text for the one in the composer */
function contentOf(c: Compose): EditorContent {
  if (c.plain) return { html: textToHtml(c.text), text: c.text }
  return editorContent(c.id) ?? { html: c.startHtml, text: c.text }
}

function account(accountId: string, id?: string) {
  const m = mailOf(accountId)
  return m?.accounts?.find((a) => a.id === id) ?? m?.accounts?.[0]
}

/** Your addresses (all accounts and aliases), to leave yourself out of replies */
const myAddresses = (accountId: string): string[] =>
  (mailOf(accountId)?.accounts ?? []).flatMap((a) => [a.email, ...a.identities.map((i) => i.email)])

/** Your addresses, lower-case: your mail accounts' and aliases, and those Nextcloud knows as yours */
export const ownAddresses = (accountId: string): Set<string> =>
  new Set([...myAddresses(accountId), ...calendarAddressesOf(accountId)].map((e) => e.toLowerCase()))

async function ensureLoaded(accountId: string): Promise<boolean> {
  const m = mailOf(accountId)
  if (!m?.accounts || m.backend !== sourceOf(accountId)) await loadMail(accountId)
  return !!mailOf(accountId)?.accounts?.length
}

/** Starts writing a message */
export async function newMessage(
  accountId: string,
  init: Partial<Omit<Compose, 'id' | 'accountId'>> & { quote?: string; quoteText?: string } = {}
): Promise<void> {
  if (!featureOn('mail')) return
  if (!(await ensureLoaded(accountId))) {
    showToast(mailOf(accountId)?.error ?? t('notices:mail.notSetUp'), 'error')
    return
  }
  // In a window of its own (Settings → Mail → Writing), or in the composer: the message being written
  // there (if any) is put aside first: kept, saved as a draft, and shown as a bar to take up
  const ownWindow = usePrefs.getState().mailComposeWindow
  if (!ownWindow) setAside()
  const place = mailOf(accountId)?.place
  const acc = account(accountId, init.account ?? (place?.kind === 'folder' ? place.account : undefined))
  if (!acc) return
  const identity = acc.identities.find((i) => i.id === init.identityId) ?? acc.identities[0]
  const prefs = usePrefs.getState()
  const plain = init.plain ?? prefs.mailPlainText
  // The address's signature for a new message, or for a reply or forward
  const use = init.signatureUse ?? 'new'
  const signature = signatureForMessage(identity, use)
  const sigHtml = signatureBlock(signature?.html ?? '')
  const startHtml =
    init.startHtml ?? `<div><br></div>${sigHtml ? `<div><br></div>${sigHtml}` : ''}${init.quote ?? ''}`
  const text = init.text ?? `${plainSignature(signature?.html ?? '')}${init.quoteText ?? ''}`
  const { quote: _q, quoteText: _qt, ...rest } = init
  const made = crypto.randomUUID()
  useMail.setState((s) => {
    const c: Compose = {
      to: [],
      cc: [],
      bcc: [],
      showCc: false,
      showBcc: false,
      subject: '',
      attachments: [],
      receipt: prefs.mailReceiptDefault,
      security: securityDefault(accountId, identity?.email, acc.id),
      securityAuto: !usePrefs.getState().mailSecurityDefaults[(identity?.email ?? '').toLowerCase()],
      saved: 'new',
      sending: false,
      minimized: false,
      // A draft opened again has the signature it was written with
      ...(init.startHtml === undefined && init.text === undefined
        ? { signatureId: signature?.id ?? null }
        : {}),
      signatureUse: use,
      ...rest,
      id: made,
      accountId,
      account: acc.id,
      identityId: identity?.id ?? 'account',
      startHtml,
      text,
      plain
    }
    c.start = writtenPrint(c)
    if (c.cc.length) c.showCc = true
    if (c.bcc.length) c.showBcc = true
    if (ownWindow) s.shelf.push({ ...c, window: true })
    else s.compose = c
  })
  void applyAutoSecurity(made)
  if (!ownWindow && useApp.getState().accounts[accountId]?.view !== 'mail') showMail(accountId)
}

/**
 * Opens an email link (mailto:) in Mail's composer: on the server shown when it has mail, else on the one
 * server that has, else after asking which. Without Mail, the system's mail app gets it (unless that's
 * Hubbub itself).
 */
export async function openMailto(link: string): Promise<void> {
  const m = parseMailto(link)
  if (!m) return
  const s = useApp.getState()
  const servers = featureOn('mail')
    ? (
        await Promise.all(
          s.accountOrder.map(async (id) => ((await hasMail(id).catch(() => false)) ? id : null))
        )
      ).filter((id): id is string => !!id)
    : []
  const write = (id: string): void => {
    setApp((x) => void (x.activeAccountId = id))
    writeTo(id, m.to, m.subject, m.body, { cc: m.cc, bcc: m.bcc })
  }
  if (!servers.length) {
    const handler = await window.hubbub.mailtoHandler.get().catch(() => ({ isDefault: false }))
    if (!handler.isDefault) return void window.hubbub.app.openExternal(link)
    showToast(t('notices:mail.setUpToWrite'), 'error', {
      label: t('notices:mail.setUp'),
      run: () => setApp({ modal: { type: 'settings', tab: 'mail', section: 'account' } })
    })
    return
  }
  const active = s.activeAccountId
  if (servers.length === 1 || (active && servers.includes(active) && s.accounts[active]?.view === 'mail'))
    return write(active && servers.includes(active) ? active : servers[0])
  setApp({
    modal: {
      type: 'choose',
      title: t('notices:mail.writeFrom'),
      body: m.to.length ? t('notices:mail.writeTo', { names: m.to.map(shortName).join(', ') }) : undefined,
      choices: servers.map((id) => ({
        label: s.accounts[id]?.info.label ?? id,
        sub: mailOf(id)?.accounts?.[0]?.email ?? s.accounts[id]?.info.serverUrl
      })),
      onChoose: (i) => write(servers[i])
    }
  })
}

/** How a new message from this address is signed and encrypted, as chosen in Settings → Mail */
/**
 * Signs a new message by default when its address has a key to sign with (Settings → Mail: "New
 * messages"), unless the address has its own choice or it was changed by hand meanwhile
 */
export async function applyAutoSecurity(id: string): Promise<void> {
  const c = useMail.getState().compose
  if (!c || c.id !== id || !c.securityAuto || usePrefs.getState().mailSecurityAuto === 'none') return
  const acc = account(c.accountId, c.account)
  const identity = acc?.identities.find((i) => i.id === c.identityId) ?? acc?.identities[0]
  if (!identity) return
  const backend = backendOf(c.accountId)
  const status = await backend.securityStatus(identity, []).catch(() => null)
  if (!status) return
  const sends = sendsFor(c.accountId, c.account)
  const protocol = (['pgp', 'smime'] as const).find((p) => sends[p] && status.sign[p])
  if (!protocol) return
  useMail.setState((s) => {
    if (s.compose?.id === id && s.compose.securityAuto)
      s.compose.security = { protocol, sign: true, encrypt: false }
  })
}

/** Which kinds of protection a mail account's messages can be sent with (see MailBackend.sends) */
export function sendsFor(accountId: string, account: string | undefined): MailBackend['sends'] {
  return isAddedMail(account) ? { pgp: true, smime: true } : backendOf(accountId).sends
}

export function securityDefault(
  accountId: string,
  email: string | undefined,
  account?: string
): SecurityRequest {
  const chosen = email ? usePrefs.getState().mailSecurityDefaults[email.toLowerCase()] : undefined
  const sends = sendsFor(accountId, account)
  const protocol = sends.pgp ? 'pgp' : 'smime'
  return chosen
    ? { ...chosen, ...(sends[chosen.protocol] ? {} : { protocol }) }
    : { protocol, sign: false, encrypt: false }
}

/** Writes to someone (from Contacts, or an email link) */
export function writeTo(
  accountId: string,
  to: MailAddress[],
  subject = '',
  body = '',
  more: { cc?: MailAddress[]; bcc?: MailAddress[] } = {}
): void {
  void newMessage(accountId, {
    to,
    subject,
    ...(more.cc?.length ? { cc: more.cc } : {}),
    ...(more.bcc?.length ? { bcc: more.bcc } : {}),
    ...(body ? { quote: textToHtml(body), quoteText: `\n\n${body}` } : {})
  })
}

async function bodyFor(accountId: string, m: MailSummary) {
  const read = mailOf(accountId)?.open?.read[mailKey(m)]?.body
  return read ?? (await backendOf(accountId).body(m, false))
}

/**
 * HTML quoted into a reply or forward, or a draft opened again: without pictures that weren't loaded, and
 * without the style sheets, class names and positioned boxes that are harmless in the reader's own frame
 * but would restyle or cover Hubbub from inside the composer
 */
const quotable = quoteSafe

export async function reply(
  accountId: string,
  m: MailSummary,
  mode: 'reply' | 'all' | 'list'
): Promise<void> {
  try {
    const body = await bodyFor(accountId, m)
    const acc = account(accountId, m.account)
    const list = listPostAddress(body.headers.listPost)
    const { to, cc } = replyRecipients(
      { from: m.from, to: m.to, cc: m.cc, replyTo: body.replyTo },
      mode,
      myAddresses(accountId),
      list
    )
    const identity = identityFor(acc?.identities ?? [], m, body.headers.deliveredTo)
    const header = quoteHeader(m.from[0], m.date)
    await newMessage(accountId, {
      account: m.account,
      identityId: identity?.id,
      to,
      cc,
      subject: replySubject(m.subject),
      signatureUse: 'reply',
      inReplyTo: m.messageId,
      references: replyReferences(m.references, m.messageId),
      answers: m,
      ...(body.security?.encryption?.status === 'decrypted'
        ? {
            security: {
              protocol: body.security.encryption.protocol,
              sign: !!body.security.signature,
              encrypt: true
            }
          }
        : {}),
      quote: `<div><br></div><div class="hubbub-quote">${escapeHtml(header)}</div><blockquote type="cite">${quotable(body.html)}</blockquote>`,
      quoteText: quoteText(body.text, header)
    })
  } catch (err) {
    showToast(t('notices:mail.couldNotAnswer', { error: errorText(err) }), 'error')
  }
}

export async function forward(accountId: string, ms: MailSummary[], asAttachment = false): Promise<void> {
  if (!ms.length) return
  const backend = backendOf(accountId)
  const first = ms[0]
  try {
    if (asAttachment || ms.length > 1) {
      await newMessage(accountId, {
        account: first.account,
        subject: forwardSubject(ms.length === 1 ? first.subject : `${ms.length} messages`),
        signatureUse: 'reply',
        forwards: ms,
        attachments: ms.map((m) => ({
          uid: crypto.randomUUID(),
          kind: 'message',
          name: `${(m.subject || 'message').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80)}.eml`,
          source: backend.source(m)
        }))
      })
      return
    }
    const body = await bodyFor(accountId, first)
    const head = forwardHeader(first)
    await newMessage(accountId, {
      account: first.account,
      subject: forwardSubject(first.subject),
      signatureUse: 'reply',
      forwards: [first],
      attachments: body.attachments
        .filter((a) => !a.inline)
        .map((a) => ({
          uid: crypto.randomUUID(),
          kind: 'cached',
          name: a.name,
          type: a.type,
          key: body.key,
          id: a.id,
          size: a.size
        })),
      quote: `<div><br></div><div class="hubbub-quote">${head.map(escapeHtml).join('<br>')}</div><div><br></div>${quotable(body.html)}`,
      quoteText: `\n\n${head.join('\n')}\n\n${body.text}`
    })
  } catch (err) {
    showToast(t('notices:mail.couldNotForward', { error: errorText(err) }), 'error')
  }
}

/** Opens a draft to go on writing it */
export async function editDraft(accountId: string, m: MailSummary): Promise<void> {
  try {
    const body = await bodyFor(accountId, m)
    const acc = account(accountId, m.account)
    const identity = acc?.identities.find((i) =>
      m.from.some((f) => f.email.toLowerCase() === i.email.toLowerCase())
    )
    await newMessage(accountId, {
      account: m.account,
      identityId: identity?.id,
      to: m.to,
      cc: m.cc,
      bcc: body.bcc,
      subject: m.subject,
      inReplyTo: m.inReplyTo,
      references: m.references,
      plain: body.plain,
      startHtml: quotable(body.html),
      text: body.text,
      attachments: body.attachments
        .filter((a) => !a.inline)
        .map((a) => ({
          uid: crypto.randomUUID(),
          kind: 'cached',
          name: a.name,
          type: a.type,
          key: body.key,
          id: a.id,
          size: a.size
        })),
      replaces: m,
      ...(body.security?.encryption?.status === 'decrypted'
        ? { security: { protocol: body.security.encryption.protocol, sign: false, encrypt: true } }
        : {}),
      saved: 'saved'
    })
  } catch (err) {
    showToast(t('notices:mail.draftNotOpened', { error: errorText(err) }), 'error')
  }
}

/** Counts what's written in each message, so a save knows whether more was typed while it ran */
const composeEdits = new Map<string, SaveTracker>()
const editsOf = (id: string): SaveTracker => {
  let tracker = composeEdits.get(id)
  if (!tracker) composeEdits.set(id, (tracker = saveTracker()))
  return tracker
}
/** The save of a draft going on (one at a time) */
let savingCompose: Promise<boolean> | null = null
/** Failed saves in a row, by message: tried again by themselves, waiting longer each time */
const saveTries = new Map<string, number>()

/** Changes the message being written: the composer's, or (`id`) one in a window of its own */
export function changeCompose(fn: (c: Compose) => void, id = useMail.getState().compose?.id): void {
  if (!id) return
  editsOf(id).edit()
  updateComposeById(id, (c) => {
    fn(c)
    // Another message now than the one a send was tried with
    c.messageId = undefined
    if (c.saved !== 'saving') c.saved = 'changed'
  })
  keepSoon()
}

/** The message being written, ready to send (or `draft`: to save as a draft) */
function sending(c: Compose, draft = false): Sending | null {
  const acc = account(c.accountId, c.account)
  if (!acc) return null
  const identity = acc.identities.find((i) => i.id === c.identityId) ?? acc.identities[0]
  const content = contentOf(c)
  const text = c.plain ? c.text : content.text
  const strip = (a: ComposeAttachment): OutgoingMail['attachments'][number] => {
    const { uid: _u, size: _s, ...rest } = a
    return rest as OutgoingMail['attachments'][number]
  }
  return {
    account: c.account,
    identity,
    from: { email: identity.email, ...(identity.name ? { name: identity.name } : {}) },
    to: c.to,
    cc: c.cc,
    bcc: c.bcc,
    subject: c.subject,
    // Every look inline, in your default font (see mail-format.ts)
    ...(c.plain
      ? {}
      : {
          html: mailHtml(content.html, {
            font: usePrefs.getState().mailFont,
            size: usePrefs.getState().mailFontSize,
            keepMarks: draft
          })
        }),
    text,
    ...(c.inReplyTo ? { inReplyTo: c.inReplyTo } : {}),
    ...(c.references?.length ? { references: c.references } : {}),
    attachments: c.attachments.map(strip),
    receipt: c.receipt,
    ...(c.security.sign || c.security.encrypt ? { security: c.security } : {}),
    ...(c.draft ? { draft: c.draft } : {})
  }
}

/**
 * Saves a message being written as a draft: the one in the composer, or one put aside. One save at a
 * time: asked again while one runs, it waits for that one and then saves what was written since.
 */
export async function saveCompose(id = useMail.getState().compose?.id): Promise<boolean> {
  if (!id) return false
  while (savingCompose) {
    const ok = await savingCompose
    const now = composeById(id)
    // That save had everything (or the message is gone): nothing more to do
    if (!now) return ok
    if (now.saved === 'saved' && now.draft) return true
  }
  const run = saveComposeNow(id)
  savingCompose = run
  try {
    return await run
  } finally {
    if (savingCompose === run) savingCompose = null
  }
}

async function saveComposeNow(id: string): Promise<boolean> {
  const c = composeById(id)
  if (!c || c.sending) return false
  const mail = sending(c, true)
  if (!mail) return false
  const content = contentOf(c)
  const print = draftPrint({ ...c, startHtml: content.html, text: c.plain ? c.text : content.text })
  // What's read from the editor now is what this save holds: more may be typed while it runs
  // Written from a Microsoft account that has been removed since: there's nowhere to save it, and trying
  // again won't change that. It stays on this computer until another From is chosen.
  if (msMailGone(mail.account) || addedMailGone(mail.account)) {
    saveTries.delete(id)
    updateComposeById(id, (x) => {
      x.saved = 'failed'
      x.error = t('notices:mail.draftAccountGone')
    })
    return false
  }
  const complete = editsOf(id).begin()
  const failedBefore = saveTries.has(id)
  updateComposeById(id, (x) => void (x.saved = 'saving'))
  try {
    const backend = backendOf(c.accountId)
    const ref = await backend.saveDraft(mail, c.draft)
    const replaces = c.replaces
    if (replaces) await backend.remove([replaces]).catch(() => undefined)
    saveTries.delete(id)
    updateComposeById(id, (x) => {
      if (ref) x.draft = ref
      x.replaces = undefined
      x.savedAt = Date.now()
      x.savedPrint = print
      // The draft's own error is over; one from sending stays until it's sent again
      if (failedBefore && x.error?.startsWith(draftErrorPrefix())) x.error = undefined
      // Written on while saving: that isn't in the draft yet, so it's saved again in a moment
      if (x.saved === 'saving') x.saved = complete() ? 'saved' : 'changed'
    })
    keepSoon()
    // In Drafts at once, when Drafts is shown
    if (shownRole(c.accountId) === 'drafts' && !backend.storeDraft) void loadList(c.accountId, false, true)
    return true
  } catch (err) {
    updateComposeById(id, (x) => {
      x.saved = 'failed'
      x.error = t('notices:mail.draftNotSaved', { error: errorText(err) })
    })
    retrySave(id)
    return false
  }
}

const draftErrorPrefix = (): string => t('notices:mail.draftNotSaved', { error: '' })

/** A draft that couldn't be saved is tried again by itself, a while later each time ("retrying") */
function retrySave(id: string): void {
  const tries = (saveTries.get(id) ?? 0) + 1
  saveTries.set(id, tries)
  setTimeout(() => {
    if (composeById(id)?.saved === 'failed') void saveCompose(id)
  }, retryDelay(tries))
}

/** Takes a message being written out of the composer, or from those put aside */
function dropCompose(id: string): void {
  useMail.setState((s) => {
    if (s.compose?.id === id) s.compose = null
    s.shelf = s.shelf.filter((x) => x.id !== id)
  })
  composeEdits.delete(id)
  saveTries.delete(id)
  keepSoon()
}

/** Whether a message being written has anything in it worth keeping (or asking about) */
export function composeWorthKeeping(id = useMail.getState().compose?.id): boolean {
  keepEditorText(id)
  const c = id ? composeById(id) : undefined
  return !!c && worthKeeping(c, c.start)
}

/**
 * Closes the message being written. `save` (the close button, Escape): it's kept in Drafts, without
 * asking; one with nothing written goes without a trace. When the draft can't be saved now, it's put
 * aside instead, kept on this computer and tried again, so nothing is lost. `discard`: thrown away, with a
 * few seconds to take that back (see discardCompose).
 */
export async function closeCompose(
  how: 'save' | 'discard',
  id = useMail.getState().compose?.id
): Promise<void> {
  // Closed twice (a double click, Escape and X): once
  if (!id || closing.has(id)) return
  closing.add(id)
  try {
    await closeNow(how, id)
  } finally {
    closing.delete(id)
  }
}

const closing = new Set<string>()

async function closeNow(how: 'save' | 'discard', id: string): Promise<void> {
  keepEditorText(id)
  const c = composeById(id)
  if (!c || c.sending) return
  if (how === 'discard') return discardCompose(id)
  if (!worthKeeping(c, c.start)) return dropCompose(id)
  const backend = backendOf(c.accountId)
  // Typed on while it saved: saved again, so the draft has the last word
  for (let i = 0; i < 3; i++) {
    const now = composeById(id)
    if (!now || (now.saved === 'saved' && now.draft)) break
    if (!(await saveCompose(id))) {
      // Tried again by itself meanwhile (see retrySave)
      if (useMail.getState().compose?.id === id) setAside(false)
      showToast(t('mail:mailUx.notSavedKept'), 'error')
      return
    }
  }
  const saved = composeById(id)
  if (!saved) return
  if (saved.draft && backend.storeDraft) await backend.storeDraft(saved.draft).catch(() => undefined)
  dropCompose(id)
  showToast(t('notices:mail.savedInDrafts'))
  void refreshFolders(c.accountId)
  if (shownRole(c.accountId) === 'drafts') void loadList(c.accountId, false, true)
}

/** How long a message thrown away can be taken back, ms */
export const DISCARD_UNDO = 8000

/**
 * Throws a message being written away. Its draft (and the one it was opened from) goes once the few
 * seconds to take it back (Undo) are over; Undo brings the message back as it was.
 */
export function discardCompose(id = useMail.getState().compose?.id): void {
  if (!id) return
  keepEditorText(id)
  const c = composeById(id)
  if (!c || c.sending) return
  const worth = worthKeeping(c, c.start)
  dropCompose(id)
  if (!worth) return
  const backend = backendOf(c.accountId)
  let undone = false
  const timer = setTimeout(() => {
    if (undone) return
    if (c.draft) void backend.deleteDraft(c.draft).catch(() => undefined)
    if (c.replaces) void backend.remove([c.replaces]).catch(() => undefined)
    if (c.draft || c.replaces) {
      void refreshFolders(c.accountId)
      if (shownRole(c.accountId) === 'drafts') void loadList(c.accountId, false, true)
    }
  }, DISCARD_UNDO)
  showToast(
    t('mail:mailUx.discarded'),
    'info',
    {
      label: t('common:actions.undo'),
      run: () => {
        if (undone) return
        undone = true
        clearTimeout(timer)
        // Back where it was: in its own window, or in the composer
        if (c.window) {
          useMail.setState((s) => void s.shelf.push({ ...c, minimized: false }))
          keepSoon()
          return
        }
        if (useMail.getState().compose) setAside()
        useMail.setState((s) => void (s.compose = { ...c, minimized: false }))
        keepSoon()
        if (useApp.getState().accounts[c.accountId]?.view !== 'mail') showMail(c.accountId)
      }
    },
    DISCARD_UNDO
  )
}

/**
 * Puts the message being written aside: kept as written, saved as a draft (when it has anything new),
 * and shown as a bar at the bottom to take up again. One with nothing written just goes.
 */
export function setAside(save = true): void {
  const c = useMail.getState().compose
  if (!c) return
  keepEditorText(c.id)
  const now = useMail.getState().compose
  if (!now) return
  if (!worthKeeping(now, now.start)) return dropCompose(now.id)
  useMail.setState((s) => {
    if (!s.compose) return
    s.compose.minimized = true
    s.shelf.push(s.compose)
    s.compose = null
  })
  keepSoon()
  if (save && (now.saved !== 'saved' || !now.draft)) void saveCompose(now.id)
}

/** Takes up a message put aside (or the one made smaller) in the composer; the one there is put aside */
export function takeUpCompose(id: string): void {
  const s = useMail.getState()
  if (s.compose?.id === id) {
    updateCompose((x) => void (x.minimized = false))
    return
  }
  const c = s.shelf.find((x) => x.id === id)
  if (!c) return
  if (s.compose) setAside()
  useMail.setState((x) => {
    const i = x.shelf.findIndex((y) => y.id === id)
    if (i < 0) return
    const [taken] = x.shelf.splice(i, 1)
    taken.minimized = false
    x.compose = taken
  })
  if (useApp.getState().accounts[c.accountId]?.view !== 'mail') showMail(c.accountId)
}

/** Makes the message being written smaller (to see the mail behind), or full size again */
export function minimizeCompose(minimized: boolean): void {
  if (minimized) keepEditorText()
  updateCompose((x) => void (x.minimized = minimized))
}

/** Moves the message in the composer into a window of its own, leaving the main window free */
export function popOutCompose(): void {
  const c = useMail.getState().compose
  if (!c) return
  keepEditorText(c.id)
  useMail.setState((s) => {
    if (!s.compose) return
    s.shelf.push({ ...s.compose, minimized: false, window: true })
    s.compose = null
  })
}

/** Takes a message from its own window back into the composer in the main window */
export function popInCompose(id: string): void {
  keepEditorText(id)
  updateComposeById(id, (x) => void (x.window = false))
  takeUpCompose(id)
}

/**
 * A message's own window closed by hand: the message is kept, as when made smaller: saved as a draft, and
 * shown as a bar in Mail to take up again (one with nothing written just goes)
 */
export function composeWindowClosed(id: string): void {
  keepEditorText(id)
  const c = composeById(id)
  if (!c?.window || c.sending) return
  if (!worthKeeping(c, c.start)) return dropCompose(id)
  updateComposeById(id, (x) => {
    x.window = false
    x.minimized = true
  })
  if (c.saved !== 'saved' || !c.draft) void saveCompose(id)
}

// Kept on this computer as it's written (see mail-kept.ts)

let keepTimer: ReturnType<typeof setTimeout> | null = null

/** Everything being written, the composer's with what its editor holds now */
function writingNow(): Compose[] {
  const s = useMail.getState()
  return [...s.shelf, ...(s.compose ? [s.compose] : [])]
    .map((c) => {
      // The composer's, and those in windows of their own, with what their editors hold
      const content = c.plain ? null : editorContent(c.id)
      return content ? { ...c, startHtml: content.html, text: content.text } : c
    })
    .filter((c) => !c.sending)
}

function keepNow(): void {
  if (keepTimer) clearTimeout(keepTimer)
  keepTimer = null
  keepWriting(writingNow())
}

function keepSoon(): void {
  if (keepTimer) clearTimeout(keepTimer)
  keepTimer = setTimeout(keepNow, 800)
}

useMail.subscribe((s, was) => {
  if (s.compose !== was.compose || s.shelf !== was.shelf) keepSoon()
})
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  // The window closing (quitting Hubbub): what's being written is kept as it is that moment
  window.addEventListener('beforeunload', () => keepNow())
}

/** Messages being written when Hubbub quit, put aside to take up again */
async function resumeWriting(accountId: string): Promise<void> {
  const found = await leftWriting(accountId).catch(() => [] as Compose[])
  if (!found.length) return
  useMail.setState((s) => {
    // Those that were in windows of their own come back as bars
    for (const c of found)
      if (s.compose?.id !== c.id && !s.shelf.some((x) => x.id === c.id))
        s.shelf.push({ ...c, window: false, minimized: true })
  })
  // Saved as drafts (one after another) when they weren't when Hubbub quit
  for (const c of found) if (c.saved !== 'saved' || !c.draft) await saveCompose(c.id)
}

/**
 * Whether the message can be signed and encrypted as asked: your key for the sender, and keys for every
 * recipient. Without keys for some, asks whether to send it unencrypted.
 */
async function securityReady(c: Compose, mail: Sending, at?: number): Promise<boolean> {
  // "Sign, and encrypt when everyone has a key": encrypted when it can be, unless chosen by hand
  if (
    c.securityAuto &&
    c.security.sign &&
    !c.security.encrypt &&
    usePrefs.getState().mailSecurityAuto === 'sign-encrypt'
  ) {
    const status = await backendOf(c.accountId)
      .securityStatus(
        mail.identity,
        [...mail.to, ...mail.cc, ...mail.bcc].map((a) => a.email)
      )
      .catch(() => null)
    const p = c.security.protocol
    if (status?.recipients.length && status.recipients.every((r) => r[p])) {
      c = { ...c, security: { ...c.security, encrypt: true } }
      mail.security = c.security
      updateComposeById(c.id, (x) => void (x.security = c.security))
    }
  }
  const sec = c.security
  if (!sec.sign && !sec.encrypt) return true
  const backend = backendOf(c.accountId)
  const fail = (error: string): false => {
    updateComposeById(c.id, (x) => void (x.error = error))
    return false
  }
  if (!sendsFor(c.accountId, mail.account)[sec.protocol]) return fail(t('notices:mail.pgpThroughNextcloud'))
  let status
  try {
    status = await backend.securityStatus(
      mail.identity,
      [...mail.to, ...mail.cc, ...mail.bcc].map((a) => a.email)
    )
  } catch (err) {
    return fail(errorText(err))
  }
  if (sec.sign && !status.sign[sec.protocol])
    return fail(
      t(`notices:mail.noSignKey.${sec.protocol}.${backend.kind === 'nextcloud' ? 'nextcloud' : 'settings'}`, {
        email: mail.identity.email
      })
    )
  const missing = status.recipients.filter((r) => !r[sec.protocol]).map((r) => r.email)
  // Keys can be looked up online (when chosen in Settings): what's found is shown to keep first
  if (
    sec.encrypt &&
    missing.length &&
    sec.protocol === 'pgp' &&
    usePrefs.getState().mailKeyLookup !== 'off'
  ) {
    const p = usePrefs.getState()
    const sources =
      p.mailKeyLookup === 'wkd' ? ['wkd'] : ['wkd', 'https://keys.openpgp.org', ...p.mailKeyServers]
    const found = await Promise.all(
      missing.map((e) => window.hubbub.mailKeys.lookup(e, sources).catch(() => null))
    )
    if (found.some((r) => r?.found.length)) {
      useMail.setState((s) => void (s.lookup = { emails: missing }))
      return false
    }
  }
  if (sec.encrypt && missing.length) {
    setApp({
      modal: {
        // In the message's own window, when it has one
        ...(c.window ? { window: c.id } : {}),
        type: 'confirm',
        title: t('notices:mail.unencrypted.title'),
        body: [
          t(`notices:mail.unencrypted.body.${sec.protocol}`, {
            count: missing.length,
            names: missing.join(', ')
          }),
          sec.sign ? t('notices:mail.unencrypted.stillSigned') : ''
        ].join(' '),
        confirmLabel: t('notices:mail.unencrypted.confirm'),
        danger: true,
        onConfirm: () => {
          updateComposeById(c.id, (x) => void (x.security = { ...x.security, encrypt: false }))
          void sendCompose(at, c.id)
        }
      }
    })
    return false
  }
  return true
}

/** Messages whose keys are being looked at before they're sent: Send again meanwhile does nothing */
const checking = new Set<string>()

/**
 * Sends the message being written (the composer's, or with `id` one in a window of its own): now (after a
 * few seconds to take it back), or at a time
 */
export async function sendCompose(at?: number, id = useMail.getState().compose?.id): Promise<void> {
  const c = id ? composeById(id) : undefined
  if (!c || c.sending || checking.has(c.id)) return
  const mail = sending(c)
  if (!mail) return
  if (!mail.to.length && !mail.cc.length && !mail.bcc.length) {
    updateComposeById(c.id, (x) => void (x.error = t('notices:mail.noRecipients')))
    return
  }
  // One Message-ID for every try of this message: a second try sends the same message, not another
  const messageId = c.messageId ?? newMessageId(mail.from.email)
  mail.messageId = messageId
  const backend = backendOf(c.accountId)
  const kind = kindFor(c.accountId, mail.account)
  // Offline it goes to the Outbox. Nextcloud Mail checks the certificates itself when it sends it
  const reachable = mailReachable(c.accountId, kind)
  if (reachable || onMailServer(kind)) {
    checking.add(c.id)
    try {
      if (!(await securityReady(c, mail, at))) return
    } finally {
      checking.delete(c.id)
    }
  }
  const restore = (error: string): void =>
    comeBack(
      {
        ...c,
        messageId,
        startHtml: mail.html ?? c.startHtml,
        text: mail.text,
        sending: false,
        error,
        minimized: false
      },
      t(error ? 'notices:mail.notSentTitle' : 'notices:mail.takenBack')
    )
  const delay = at ? 0 : Math.max(0, usePrefs.getState().mailUndoSend) * 1000
  // From here until the server has it (or it's back in the composer) it's also kept on this computer:
  // quitting Hubbub in between doesn't lose it (see resumeUnsent). It's written before the composer
  // closes and says "Sending…", so there's no moment in which it's nowhere
  const extra = { answers: c.answers, forwards: c.forwards, replaces: c.replaces }
  updateComposeById(c.id, (x) => void (x.sending = true))
  await keepUnsent(c.accountId, c.id, kind, mail, extra, at)
  // Closed, or another message, meanwhile: this one is on its way all the same (its window closes)
  useMail.setState((s) => {
    if (s.compose?.id === c.id) s.compose = null
    s.shelf = s.shelf.filter((x) => x.id !== c.id)
  })
  let undone = false
  if (delay) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, delay)
      showToast(
        t('common:status.sending'),
        'info',
        {
          label: t('common:actions.undo'),
          run: () => {
            undone = true
            clearTimeout(timer)
            restore('')
            resolve()
          }
        },
        delay
      )
    })
    if (undone) return
  }
  /** Into the Outbox, to go when the server can be reached */
  const outbox = async (): Promise<void> => {
    await putInOutbox(c.accountId, kind, mail, {
      ...(at ? { sendAt: at } : {}),
      answers: c.answers,
      forwards: c.forwards,
      replaces: c.replaces
    })
    dropUnsent(c.accountId, c.id)
    showToast(at ? t('notices:mail.toOutboxScheduled') : t('notices:mail.toOutbox'))
    rememberRecipients([...mail.to, ...mail.cc, ...mail.bcc])
  }
  // A mail server account's messages to send later wait on this computer anyway
  if (!reachable && !(at && onMailServer(kind))) {
    try {
      await outbox()
    } catch (err) {
      restore(t('notices:mail.notSent', { error: errorText(err) }))
    }
    return
  }
  try {
    // A key protected by its passphrase asks for it here, and the message goes once it's given
    try {
      // Hubbub quitting from here on leaves it uncertain whether the server has it
      markUnsent(c.accountId, c.id, 'handed')
      await withPassphrases(() => (at ? backend.schedule(mail, at) : backend.send(mail)))
    } catch (err) {
      if (at && onMailServer(kind)) throw err
      const outcome = err instanceof NeedsConnection ? 'not-sent' : sendOutcome(err, kind, isConnectionError)
      // Queued to go later only when nothing was handed over: anything else could send it twice
      if (outcome === 'not-sent') {
        await outbox()
        return
      }
      if (outcome === 'with-server') {
        // Nextcloud Mail has it in its own outbox and goes on trying: it's found in Scheduled
        dropUnsent(c.accountId, c.id)
        showToast(errorText(err), 'error')
        rememberRecipients([...mail.to, ...mail.cc, ...mail.bcc])
        void refreshMail(c.accountId)
        return
      }
      if (outcome !== 'maybe-sent') throw err
      // The server may have it: in Sent means it went out; else the user looks before sending it again
      if (!(await inSent(c.accountId, mail.account, messageId))) {
        const why = errorText(err).replace(/[.:]\s*$/, '')
        // The main process's own words for a mail server's errors (in English) say it already
        const said = /may have been sent already/.test(why)
        restore(
          t(said ? 'notices:mail.notConfirmed' : 'notices:mail.notConfirmedMaybeSent', {
            why,
            check: checkSent()
          })
        )
        return
      }
    }
    dropUnsent(c.accountId, c.id)
    if (c.replaces) await backend.remove([c.replaces]).catch(() => undefined)
    showToast(
      at
        ? t('notices:mail.willBeSent', {
            when: new Date(at).toLocaleString(dateLocale(), {
              weekday: 'short',
              day: 'numeric',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit'
            })
          })
        : t('notices:mail.sent')
    )
    // Marked answered or forwarded, at once in the list too (↩ and ↪ by the date)
    if (c.answers) patch(c.accountId, [c.answers], (m) => void (m.answered = true))
    if (c.forwards?.length) patch(c.accountId, c.forwards, (m) => void (m.forwarded = true))
    if (c.answers) void backend.setFlags([c.answers], { answered: true }).catch(() => undefined)
    if (c.forwards?.length) void backend.setFlags(c.forwards, { forwarded: true }).catch(() => undefined)
    rememberRecipients([...mail.to, ...mail.cc, ...mail.bcc])
    noteSent(c.accountId, [...mail.to, ...mail.cc, ...mail.bcc])
    void refreshMail(c.accountId)
  } catch (err) {
    restore(t('notices:mail.notSent', { error: errorText(err) }))
  }
}

/** Messages that came back while another one was being written: shown once that one is closed */
const parked: Compose[] = []

/**
 * A message comes back to the composer (taken back, or not sent). It never takes the place of another
 * message being written: then it waits, and shows once that one is closed.
 */
function comeBack(back: Compose, what: string): void {
  // One written in a window of its own comes back in a window again
  if (back.window) {
    useMail.setState((s) => void s.shelf.push(back))
    dropUnsent(back.accountId, back.id)
    return
  }
  if (useMail.getState().compose) {
    parked.push(back)
    markUnsent(back.accountId, back.id, 'returned')
    // In a moment: taken back from a notice's own button, that notice goes away first
    // "It wasn’t sent: …" says it once, not twice
    const prefix = t('notices:mail.notSent', { error: '' })
    const error = back.error?.startsWith(prefix) ? back.error.slice(prefix.length) : back.error
    setTimeout(
      () =>
        showToast(
          error ? t('notices:mail.parkedError', { what, error }) : t('notices:mail.parked', { what }),
          back.error ? 'error' : 'info'
        ),
      0
    )
    return
  }
  useMail.setState((s) => void (s.compose = back))
  dropUnsent(back.accountId, back.id)
}

useMail.subscribe((s, was) => {
  if (s.compose || !was.compose || !parked.length) return
  // After the closing has settled (saving a draft, or sending, clears the composer first)
  setTimeout(() => {
    if (useMail.getState().compose) return
    const back = parked.shift()
    if (!back) return
    useMail.setState((x) => void (x.compose = back))
    dropUnsent(back.accountId, back.id)
  }, 0)
})

/**
 * Picks up the messages that were on their way out when Hubbub quit (see lib/mail-unsent.ts): one still
 * in its Undo time is sent, through the Outbox; one that was being handed to the server is shown again
 * saying it may have gone out (unless it's in Sent); one that had come back is shown again.
 */
async function resumeUnsent(accountId: string): Promise<void> {
  for (const u of await leftUnsent(accountId).catch(() => [])) {
    const { sending: mail, unsent } = u
    const again = (error?: string): void =>
      comeBack(composeOf(accountId, u.id, mail, unsent, error), t('notices:mail.notSentTitle'))
    const how = unsent.kind === kindFor(accountId, mail.account) ? onRestart(u.state) : 'write'
    if (how === 'send') {
      try {
        await putInOutbox(accountId, unsent.kind, mail, {
          ...(unsent.sendAt ? { sendAt: unsent.sendAt } : {}),
          ...unsent.extra
        })
        dropUnsent(accountId, u.id)
        showToast(t('notices:mail.resumedToOutbox'))
        void replayPending(accountId)
      } catch (err) {
        again(t('notices:mail.notSentQuit', { error: errorText(err) }))
      }
    } else if (how === 'ask') {
      if (mail.messageId && (await inSent(accountId, mail.account, mail.messageId)))
        dropUnsent(accountId, u.id)
      else again(t('notices:mail.quitWhileSending', { check: checkSent() }))
    } else again()
  }
}

/** A message kept on its way out, as the composer shows it again */
function composeOf(accountId: string, id: string, mail: Sending, unsent: Unsent, error?: string): Compose {
  return {
    id,
    accountId,
    account: mail.account,
    identityId: mail.identity.id,
    to: mail.to,
    cc: mail.cc,
    bcc: mail.bcc,
    showCc: mail.cc.length > 0,
    showBcc: mail.bcc.length > 0,
    subject: mail.subject,
    startHtml: mail.html ?? textToHtml(mail.text),
    text: mail.text,
    plain: !mail.html,
    attachments: mail.attachments.map((a) => ({
      ...a,
      uid: crypto.randomUUID(),
      size: a.kind === 'file' ? a.data.length : 'size' in a ? a.size : undefined
    })),
    ...(mail.inReplyTo ? { inReplyTo: mail.inReplyTo } : {}),
    ...(mail.references?.length ? { references: mail.references } : {}),
    ...(mail.messageId ? { messageId: mail.messageId } : {}),
    ...unsent.extra,
    receipt: !!mail.receipt,
    security: mail.security ?? securityDefault(accountId, mail.from.email, mail.account),
    securityAuto: false,
    ...(mail.draft ? { draft: mail.draft } : {}),
    saved: 'changed',
    sending: false,
    ...(error ? { error } : {}),
    minimized: false
  }
}

/** Whether a message with this Message-ID is in the account's Sent folder (as far as can be told) */
async function inSent(accountId: string, account: string, messageId: string): Promise<boolean> {
  const sent = roleFolder(accountId, account, 'sent')
  if (!sent) return false
  try {
    return (await backendOf(accountId).find(sent, [messageId])).length > 0
  } catch {
    return false
  }
}

/** People written to lately, for suggestions while typing addresses */
const RECENT_KEY = 'hubbub-mail-recent'
export function recentRecipients(): MailAddress[] {
  try {
    // Only addresses: anything else kept there would break sending (rememberRecipients)
    return readStoredList(RECENT_KEY, withStrings('email'))
  } catch {
    return []
  }
}
function rememberRecipients(list: MailAddress[]): void {
  const seen = new Set(list.map((a) => a.email.toLowerCase()))
  const next = [...list, ...recentRecipients().filter((a) => !seen.has(a.email.toLowerCase()))].slice(0, 200)
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next))
  } catch {
    // Without
  }
}

/** Takes a scheduled message back into the composer, or sends it now */
export async function scheduledAction(
  accountId: string,
  id: string,
  action: 'send' | 'cancel'
): Promise<void> {
  const item = mailOf(accountId)?.scheduled?.find((s) => s.id === id)
  if (!item) return
  try {
    const mail = await backendOf(accountId).scheduledAction(item, action)
    if (mail) {
      // From the address it was to be sent from
      const identityId = account(accountId, item.account)?.identities.find(
        (i) => i.email.toLowerCase() === mail.from.email.toLowerCase()
      )?.id
      await newMessage(accountId, {
        account: item.account,
        to: mail.to,
        cc: mail.cc,
        bcc: mail.bcc,
        subject: mail.subject,
        startHtml: mail.html ?? textToHtml(mail.text),
        text: mail.text,
        plain: !mail.html,
        attachments: mail.attachments.map((a) => ({ ...a, uid: crypto.randomUUID() })),
        // Still an answer in its conversation, signed and encrypted as it was to be sent
        ...takenBackExtras(mail),
        ...(identityId ? { identityId } : {})
      })
    } else showToast(t('notices:mail.sent'))
  } catch (err) {
    showToast(errorText(err), 'error')
  }
  await loadScheduled(accountId)
}

// Read receipts and lists

export async function sendReceipt(accountId: string, m: MailSummary): Promise<void> {
  const acc = account(accountId, m.account)
  const body = mailOf(accountId)?.open?.read[mailKey(m)]?.body
  const identity = identityFor(acc?.identities ?? [], m, body?.headers.deliveredTo)
  if (!identity) return
  try {
    await backendOf(accountId).sendReceipt(m, { email: identity.email, name: identity.name })
    patch(accountId, [m], (x) => void (x.mdnSent = true))
    showToast(t('notices:mail.receiptSent'))
  } catch (err) {
    showToast(t('notices:mail.receiptNotSent', { error: errorText(err) }), 'error')
  }
}

export async function declineReceipt(accountId: string, m: MailSummary): Promise<void> {
  patch(accountId, [m], (x) => void (x.mdnSent = true))
  await backendOf(accountId)
    .setFlags([m], { mdnSent: true })
    .catch(() => undefined)
}

/** Sends the "unsubscribe" mail a list asks for, from the address it wrote to */
export async function unsubscribeByMail(
  accountId: string,
  m: MailSummary,
  mail: { to: string; subject: string; body: string }
): Promise<void> {
  const acc = account(accountId, m.account)
  const body = mailOf(accountId)?.open?.read[mailKey(m)]?.body
  const identity = identityFor(acc?.identities ?? [], m, body?.headers.deliveredTo)
  if (!acc || !identity) return
  await backendOf(accountId).send({
    account: acc.id,
    identity,
    from: { email: identity.email, name: identity.name },
    to: [{ email: mail.to }],
    cc: [],
    bcc: [],
    subject: mail.subject,
    text: mail.body,
    attachments: []
  })
}

// Keeping up to date: new mail, the unread count on the Mail button, notifications

const notified = new Map<string, Set<string>>()
const started = Date.now()

async function checkNewMail(accountId: string): Promise<void> {
  const m = mailOf(accountId)
  if (!m?.accounts) return
  const backend = backendOf(accountId)
  for (const acc of m.accounts) {
    const inbox = m.folders[acc.id]?.find((f) => f.role === 'inbox')
    if (!inbox) continue
    // An added account shown with more servers tells of its new mail once
    if (!onceHere(accountId, acc.id)) continue
    const seenKey = `${accountId}/${acc.id}`
    const known = notified.get(seenKey)
    if (known && inbox.unread === 0) continue
    try {
      await backend.refresh(inbox).catch(() => undefined)
      const r = await backend.list(inbox, undefined, parseQuery('is:unread'))
      const fresh = r.messages.filter((x) => !x.seen && x.date > started - 10 * 60_000)
      if (!known) {
        // The first look only learns what's there
        notified.set(seenKey, new Set(r.messages.map(mailKey)))
        continue
      }
      const arrived = fresh.filter((x) => !known.has(mailKey(x)))
      for (const x of r.messages) known.add(mailKey(x))
      const prefs = usePrefs.getState()
      if (!arrived.length || !prefs.mailNotify || !prefs.notificationsEnabled) continue
      const open = (x?: MailSummary) => () => {
        void window.hubbub.app.focusWindow()
        setApp((s) => void (s.activeAccountId = accountId))
        showMail(accountId)
        void openPlace(accountId, { kind: 'folder', account: acc.id, folder: inbox.id }).then(() => {
          const row = x && listRows(accountId).find((c) => c.messages.some((y) => mailKey(y) === mailKey(x)))
          if (row) openConversation(accountId, row)
        })
      }
      // Focus time: mail from VIPs gets through, the rest is kept for the Focus chip's list and summed up
      // afterwards
      const news = arrived.filter((x) =>
        focusAllows({
          accountId,
          kind: 'mail',
          email: x.from[0]?.email,
          held: {
            key: `${seenKey}/${mailKey(x)}`,
            title: shortName(x.from[0]) || x.from[0]?.email || t('notices:mail.newMail'),
            text: x.subject || t('notices:mail.noSubject'),
            at: x.date,
            open: open(x)
          }
        })
      )
      if (!news.length) continue
      if (news.length > 3) {
        // Several at once: summed up in one
        const names = [...new Set(news.map((x) => shortName(x.from[0])).filter(Boolean))]
        void desktopNotify(
          {
            title: t('notices:mail.newMessages', { count: news.length }),
            kind: kindLabel('mail'),
            silent: !prefs.notifySound,
            body: t('notices:notify.mailFrom', {
              names:
                names.length > 3
                  ? t('notices:notify.andMore', {
                      names: names.slice(0, 3).join(', '),
                      count: names.length - 3
                    })
                  : names.join(', ')
            }),
            tag: `mail-${accountId}`
          },
          open()
        )
      } else {
        for (const x of news)
          void desktopNotify(
            {
              title: shortName(x.from[0]) || t('notices:mail.newMail'),
              kind: kindLabel('mail'),
              silent: !prefs.notifySound,
              body: x.subject || t('notices:mail.noSubject')
            },
            open(x)
          )
      }
    } catch {
      // Next time
    }
  }
}

let timer: ReturnType<typeof setInterval> | null = null
/** How often new mail is looked for through Nextcloud Mail while Mail isn't on screen, and when it last was */
const QUIET_CHECK_MS = 4 * 60_000
const lastCheck = new Map<string, number>()

/** Keeps Mail up to date while Hubbub runs, for servers where it's on and set up */
export function startMailSync(): void {
  if (timer) return
  const tick = async (): Promise<void> => {
    if (!featureOn('mail')) return
    for (const id of useApp.getState().accountOrder) {
      const a = useApp.getState().accounts[id]
      if (a?.status !== 'online') continue
      const m = mailOf(id)
      if (!m || m.backend !== sourceOf(id)) {
        if (await mailAvailable(id).catch(() => false)) await loadMail(id)
        else continue
      } else if (a.view === 'mail' && useApp.getState().activeAccountId === id) await refreshMail(id)
      else await refreshFolders(id)
      // Each look makes Nextcloud Mail sign in to the mail server: while Mail isn't on screen, it's asked
      // for new mail less often
      const onScreen = a.view === 'mail' && useApp.getState().activeAccountId === id
      const quiet = mailOf(id)?.backend === 'nextcloud' && !onScreen
      if (quiet && Date.now() - (lastCheck.get(id) ?? 0) < QUIET_CHECK_MS - 30_000) continue
      lastCheck.set(id, Date.now())
      await checkNewMail(id)
    }
  }
  setTimeout(() => void tick(), 15_000)
  timer = setInterval(() => void tick(), 120_000)
  // How much mail is kept to read offline (Settings → Mail): the sizes it may take, and changes to it
  void window.hubbub.offline.limits(offlineLimits(usePrefs.getState().mailOfflineKeep)).catch(() => undefined)
  usePrefs.subscribe((p, was) => {
    if (p.mailOfflineKeep === was.mailOfflineKeep) return
    void applyOfflineKeep(useApp.getState().accountOrder, (id) => {
      const m = mailOf(id)
      if (!m?.accounts || m.backend !== sourceOf(id)) return
      void keepMailAhead(
        id,
        m.backend,
        m.accounts,
        m.folders,
        () => sourceOf(id) === m.backend && !!mailOf(id)?.accounts,
        true
      )
    })
  })
  window.hubbub.mail.onChanged((accountId) => {
    // An added account's: in every server's Mail that shows it
    for (const id of isAddedMail(accountId) ? serversShowing(accountId) : [accountId])
      if (mailOf(id)) void refreshMail(id)
  })
}

// Accounts added, removed or shown elsewhere: Mail reads its accounts again where it's open
onAddedMailChanged(() => {
  for (const id of useApp.getState().accountOrder) if (mailOf(id)?.accounts) void loadMail(id)
})

onMailSourceChanged((accountId) => forgetMail(accountId))

/** When the mail settings change, Mail starts over */
export function forgetMail(accountId: string): void {
  keepEditorText()
  useMail.setState((s) => {
    delete s.accounts[accountId]
    delete s.unread[accountId]
    // What's being written there isn't lost: put aside, to be saved as a new draft where Mail now reads
    if (s.compose?.accountId === accountId) {
      s.compose.minimized = true
      s.shelf.push(s.compose)
      s.compose = null
    }
    for (const c of s.shelf)
      if (c.accountId === accountId) {
        c.draft = undefined
        c.replaces = undefined
        if (c.saved !== 'new') c.saved = 'changed'
      }
  })
  notified.forEach((_v, k) => k.startsWith(`${accountId}/`) && notified.delete(k))
}

export { mailKey }
