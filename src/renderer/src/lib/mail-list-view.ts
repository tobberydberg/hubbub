import type { MailQuery, MailSummary } from '@shared/mail'

// Filtering and ordering Mail's list, like Outlook's filter button: show only unread, starred, to you,
// with files or with invitations (together: all of them at once), newest or oldest on top. The filters
// search the whole folder on the server, as the search box's operators do (is:unread, is:starred, to:me,
// has:attachment, is:invitation); where a server can't search for something, the pages read are looked
// through instead. The filters on are remembered for each folder, also across restarts: the button shows
// when one is on.

export type MailListFilter = 'unread' | 'starred' | 'toMe' | 'files' | 'invitations'

export const LIST_FILTERS: MailListFilter[] = ['unread', 'starred', 'toMe', 'files', 'invitations']

export type MailListOrder = 'newest' | 'oldest'

/** The filters on, in the menu's order, each once (anything else left out) */
export const cleanFilters = (filters: unknown): MailListFilter[] =>
  Array.isArray(filters) ? LIST_FILTERS.filter((f) => filters.includes(f)) : []

/** The filters kept per place (by its key without the search), remembered across restarts */
export type PlaceFilters = Record<string, MailListFilter[]>

/** The filters kept with one place's set to these: a place with none on is left out */
export function withPlaceFilters(
  kept: PlaceFilters | undefined,
  key: string,
  filters: readonly unknown[]
): PlaceFilters {
  const { [key]: _old, ...rest } = kept ?? {}
  const on = cleanFilters(filters)
  return on.length ? { ...rest, [key]: on } : rest
}

/**
 * The filters kept, less those of folders that are gone: `folders` has the keys of each mail account's
 * folders as just read. A folder's key starts with its account's id and "::". An account read keeps only its
 * folders still there; one that wasn't read (it may not have answered) goes only when `gone` says it was
 * removed. Other places (All accounts' Inbox, …) stay. The same object back when nothing went.
 */
export function keptFilters(
  kept: PlaceFilters,
  folders: Record<string, string[]>,
  gone: (account: string) => boolean
): PlaceFilters {
  const out: PlaceFilters = {}
  let dropped = false
  for (const [key, filters] of Object.entries(kept)) {
    const at = key.indexOf('::')
    const account = at < 0 ? null : key.slice(0, at)
    const keep =
      cleanFilters(filters).length > 0 &&
      (account === null || (folders[account] ? folders[account].includes(key) : !gone(account)))
    if (keep) out[key] = filters
    else dropped = true
  }
  return dropped ? out : kept
}

/** A search with the filters added to it (all of them at once); null when neither asks for anything */
export function withFilters(q: MailQuery | null, filters: readonly MailListFilter[]): MailQuery | null {
  if (!filters.length) return q
  const out: MailQuery = { ...(q ?? { text: [] }) }
  for (const f of filters) {
    if (f === 'unread') out.unread = true
    else if (f === 'starred') out.starred = true
    else if (f === 'toMe') out.toMe = true
    else if (f === 'files') out.hasAttachment = true
    else out.invitation = true
  }
  return out
}

/** What the list is of besides its place and search: for its key (a list read for others isn't used) */
export const viewKey = (filters: readonly MailListFilter[], order: MailListOrder): string =>
  `${filters.join(',')}|${order}`

/**
 * Where a message comes in the list's order: higher first. Newest on top that's its date; oldest on top,
 * the other way round
 */
export const rankOf = (order: MailListOrder) =>
  order === 'oldest' ? (m: { date: number }): number => -m.date : (m: { date: number }): number => m.date

/** In the list's order (a copy) */
export const inOrder = (ms: MailSummary[], order: MailListOrder): MailSummary[] => {
  const rank = rankOf(order)
  return ms.slice().sort((a, b) => rank(b) - rank(a))
}

export interface ListPage {
  messages: MailSummary[]
  next?: string
  total?: number
  kept?: boolean
}

/**
 * Pages read until enough match what only the list can tell (invitations, where the server can't search
 * for them): at most `pages` pages, or until `enough` were found or there's no more
 */
export async function readUntil(
  read: (cursor: string | undefined) => Promise<ListPage>,
  cursor: string | undefined,
  keep: (m: MailSummary) => boolean,
  opts: { enough: number; pages: number } = { enough: 10, pages: 8 }
): Promise<ListPage> {
  let page = await read(cursor)
  const found = page.messages.filter(keep)
  for (let n = 1; found.length < opts.enough && page.next !== undefined && n < opts.pages; n++) {
    page = await read(page.next)
    found.push(...page.messages.filter(keep))
  }
  return {
    messages: found,
    ...(page.next !== undefined ? { next: page.next } : {}),
    ...(page.kept ? { kept: true } : {})
  }
}

/** Read through once for oldest on top, kept a while to page through */
export interface ReadThrough {
  at: number
  /** Oldest first */
  messages: MailSummary[]
  /** The folder had more than was read: the oldest of all may not be among them */
  capped: boolean
}

/** The most messages read through for oldest on top: beyond that, the oldest ones aren't reached */
export const OLDEST_CAP = 5000

const THROUGH_PREFIX = 'r'
/** How long a folder read through is paged through before it's read again */
const THROUGH_KEEP = 5 * 60_000

/**
 * Oldest on top for a server that only lists newest first: the folder (or search) is read through once,
 * page after page (up to `cap` messages), and then shown from its end, `page` at a time. The first page
 * always reads it again; later pages ("r<n>") page through what was read.
 */
export async function oldestFirst(
  kept: Map<string, ReadThrough>,
  key: string,
  cursor: string | undefined,
  read: (cursor: string | undefined) => Promise<{ messages: MailSummary[]; next?: string }>,
  opts: { page: number; cap: number; now?: number }
): Promise<{ messages: MailSummary[]; next?: string; total?: number }> {
  const now = opts.now ?? Date.now()
  const from = cursor?.startsWith(THROUGH_PREFIX) ? Number(cursor.slice(THROUGH_PREFIX.length)) || 0 : 0
  let through = from ? kept.get(key) : undefined
  if (!through || now - through.at > THROUGH_KEEP) {
    const all: MailSummary[] = []
    let page = await read(undefined)
    all.push(...page.messages)
    while (page.next !== undefined && all.length < opts.cap) {
      page = await read(page.next)
      all.push(...page.messages)
    }
    const seen = new Set<string>()
    const unique = all.filter((m) => {
      const k = `${m.account}::${m.folder}::${m.id}`
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    through = { at: now, messages: inOrder(unique, 'oldest'), capped: page.next !== undefined }
    kept.set(key, through)
    while (kept.size > 20) kept.delete(kept.keys().next().value as string)
  }
  const messages = through.messages.slice(from, from + opts.page)
  const end = from + messages.length
  return {
    messages,
    ...(end < through.messages.length ? { next: `${THROUGH_PREFIX}${end}` } : {}),
    ...(through.capped ? {} : { total: through.messages.length })
  }
}
