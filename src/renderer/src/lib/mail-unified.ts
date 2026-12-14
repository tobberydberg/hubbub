import type { MailFolder, MailFolderRole, MailSummary } from '@shared/mail'
import { rankOf, type MailListOrder } from './mail-list-view'
import { mailKey } from './mail-threads'

// "All accounts": one kind of folder (Inbox, Sent, …) of every mail account of a server as one list,
// newest first. Each folder is read page by page on its own. A message shows only once no folder with
// more pages to read could still have a newer one; the others are held back until those pages are read.
// Oldest on top, it's all the other way round: "newer" below stands for "further up the list" (rankOf).

/** The folders that can have an "All accounts" folder, in the sidebar's order */
export const UNIFIED_ROLES: MailFolderRole[] = ['inbox', 'drafts', 'sent', 'junk', 'trash', 'archive']

/** The roles chosen, as kept in the settings (anything else left out), in the sidebar's order */
export function unifiedRoles(stored: unknown): MailFolderRole[] {
  if (!Array.isArray(stored)) return []
  return UNIFIED_ROLES.filter((r) => stored.includes(r))
}

/** Each account's folder for a role, in the accounts' order; accounts without one are left out */
export function unifiedFolders(
  accounts: { id: string }[],
  folders: Record<string, MailFolder[] | undefined>,
  role: MailFolderRole
): MailFolder[] {
  return accounts.flatMap((a) => {
    const f = folders[a.id]?.find((x) => x.role === role && x.selectable !== false)
    return f ? [f] : []
  })
}

/** One folder of the list, as read so far */
export interface UnifiedFeed {
  account: string
  folder: string
  /** Where its next page starts; none at its end */
  next?: string
  /** The rank (rankOf: the date, newest on top) of the last message read from it, in the list's order */
  oldest?: number
  /** Read but not shown yet (older than what another folder may still have), newest first */
  held: MailSummary[]
  total?: number
  /** Why it couldn't be read */
  error?: string
}

export interface FeedPage {
  messages: MailSummary[]
  next?: string
  total?: number
  kept?: boolean
}

/** A folder's page, or why it couldn't be read */
export type FeedResult = { page: FeedPage } | { error: string }

/** In the list's order */
const sorter =
  (order: MailListOrder) =>
  (a: MailSummary, b: MailSummary): number =>
    rankOf(order)(b) - rankOf(order)(a)

/** The lowest rank among these (and `before`): the last of them in the list's order */
const oldestOf = (ms: MailSummary[], before?: number, order: MailListOrder = 'newest'): number | undefined =>
  ms.reduce<number | undefined>((min, m) => {
    const r = rankOf(order)(m)
    return min === undefined || r < min ? r : min
  }, before)

/**
 * What can show now: every message held, down to the newest of the oldest dates of the folders with more
 * to read (none of those can have anything newer than its oldest message read); the rest stays held
 */
export function release(
  feeds: UnifiedFeed[],
  order: MailListOrder = 'newest'
): { feeds: UnifiedFeed[]; shown: MailSummary[] } {
  const rank = rankOf(order)
  const waiting = feeds.filter((f) => f.next !== undefined)
  const cutoff = waiting.length ? Math.max(...waiting.map((f) => f.oldest ?? Infinity)) : -Infinity
  const shown: MailSummary[] = []
  const out = feeds.map((f) => {
    const now = f.held.filter((m) => rank(m) >= cutoff)
    if (!now.length) return f
    shown.push(...now)
    return { ...f, held: f.held.filter((m) => rank(m) < cutoff) }
  })
  return { feeds: out, shown: shown.sort(sorter(order)) }
}

/** A page read into its folder: what's new of it held, and where the next one starts (none after an empty one) */
function withPage(f: UnifiedFeed, page: FeedPage, known: Set<string>, order: MailListOrder): UnifiedFeed {
  const fresh = page.messages.filter((m) => !known.has(mailKey(m)))
  const oldest = oldestOf(page.messages, f.oldest, order)
  return {
    account: f.account,
    folder: f.folder,
    ...(page.messages.length && page.next !== undefined ? { next: page.next } : {}),
    ...(oldest !== undefined ? { oldest } : {}),
    held: [...f.held, ...fresh],
    ...(page.total !== undefined ? { total: page.total } : f.total !== undefined ? { total: f.total } : {})
  }
}

const feedOf = (f: { account: string; id: string }): UnifiedFeed => ({
  account: f.account,
  folder: f.id,
  held: []
})

const inFeed = (f: UnifiedFeed) => (m: MailSummary) => m.account === f.account && m.folder === f.folder

/**
 * The first pages of the folders read (again). Looking again quietly keeps the later pages read before
 * (those older than the first page, as a single folder does); a folder that couldn't be read then keeps
 * what it had. Otherwise a folder that couldn't be read is left out, with why.
 */
export function firstPages(
  folders: { account: string; id: string }[],
  results: FeedResult[],
  before: { feeds: UnifiedFeed[]; shown: MailSummary[] } | null,
  order: MailListOrder = 'newest'
): { feeds: UnifiedFeed[]; shown: MailSummary[] } {
  const rank = rankOf(order)
  const feeds = folders.map((folder, i): UnifiedFeed => {
    const r = results[i]
    const old = before?.feeds.find((f) => f.account === folder.account && f.folder === folder.id)
    const had = old ? [...(before?.shown.filter(inFeed(old)) ?? []), ...old.held].sort(sorter(order)) : []
    if (!r || 'error' in r) {
      const why = r && 'error' in r ? r.error : ''
      return old ? { ...old, held: had, error: why } : { ...feedOf(folder), error: why }
    }
    const page = r.page
    const fresh = new Set(page.messages.map(mailKey))
    const oldest = oldestOf(page.messages, undefined, order) ?? Infinity
    const later =
      old && page.next !== undefined ? had.filter((m) => rank(m) < oldest && !fresh.has(mailKey(m))) : []
    const feed = withPage(feedOf(folder), page, new Set(), order)
    if (!later.length || !old) return feed
    // The later pages stay, and so does where the next one after them starts
    const { next: _next, ...rest } = feed
    return {
      ...rest,
      held: [...feed.held, ...later],
      ...(old.next !== undefined ? { next: old.next } : {}),
      oldest: Math.min(old.oldest ?? Infinity, oldestOf(later, undefined, order) ?? Infinity)
    }
  })
  return release(feeds, order)
}

/** The folders whose next page is wanted: those holding nothing back that have more */
export function feedsToRead(feeds: UnifiedFeed[]): number[] {
  // A folder that couldn't be read is tried again: it may hold the others back
  const more = feeds.flatMap((f, i) => (f.next !== undefined ? [i] : []))
  const blocking = more.filter((i) => !feeds[i].held.length)
  return blocking.length ? blocking : more
}

/**
 * Next pages read (by the folder's place in `feeds`, with the cursor each was read from): added below
 * what shows. A page read from a cursor the folder has moved on from meanwhile is left out; a folder that
 * couldn't be read has no more pages (what the others have shows).
 */
export function nextPages(
  feeds: UnifiedFeed[],
  shown: MailSummary[],
  results: { index: number; cursor: string; result: FeedResult }[],
  order: MailListOrder = 'newest'
): { feeds: UnifiedFeed[]; shown: MailSummary[] } {
  const known = new Set([...shown, ...feeds.flatMap((f) => f.held)].map(mailKey))
  const out = feeds.slice()
  for (const { index, cursor, result } of results) {
    const f = out[index]
    if (!f || f.next !== cursor) continue
    out[index] =
      'error' in result
        ? { ...f, next: undefined, error: result.error }
        : withPage(f, result.page, known, order)
  }
  const r = release(out, order)
  return { feeds: r.feeds, shown: r.shown.length ? [...shown, ...r.shown].sort(sorter(order)) : shown }
}

/** Whether there's more to show: a folder with more pages */
export const hasMore = (feeds: UnifiedFeed[]): boolean =>
  feeds.some((f) => f.next !== undefined || f.held.length > 0)

/** How many messages there are in all, when every folder read says */
export function unifiedTotal(feeds: UnifiedFeed[]): number | undefined {
  const read = feeds.filter((f) => !f.error)
  return read.length && read.every((f) => f.total !== undefined)
    ? read.reduce((n, f) => n + (f.total ?? 0), 0)
    : undefined
}
