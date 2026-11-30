// Reading Hubbub links (hubbub://server/…, see @shared/deep-link): which of the user's servers a link
// is for, and what on that server it shows. Only these are opened; any other link is refused.

export type LinkTarget =
  /** Just the server: switch to it */
  | { kind: 'server' }
  | { kind: 'conversation'; token: string; messageId?: number }
  /** A person's profile (/u/{id}): their direct message */
  | { kind: 'person'; userId: string }
  /** A file or folder in Nextcloud Files */
  | { kind: 'file' }
  /** The calendar, on a day (YYYY-MM-DD), at an event (its calendar object's path) when given */
  | { kind: 'calendar'; date?: string; href?: string; occurrence?: number }

export interface LinkAccount {
  id: string
  serverUrl: string
}

function parse(url: string): URL | null {
  try {
    return new URL(url)
  } catch {
    return null
  }
}

/** A server address as a base for its links, ending in a slash */
function baseOf(serverUrl: string): URL | null {
  return parse(serverUrl.replace(/\/*$/, '/'))
}

/**
 * The account a Hubbub link is for, matched by server name and folder (the longest match when one
 * server has several), and the link as the server's own (http or https, as the account uses)
 */
export function linkAccount(
  link: string,
  accounts: LinkAccount[]
): { accountId: string; webUrl: string } | null {
  const url = parse(link)
  if (url?.protocol !== 'hubbub:' || !url.host) return null
  const host = url.host.toLowerCase()
  const path = url.pathname.replace(/\/*$/, '/')
  let best: { accountId: string; webUrl: string; length: number } | null = null
  for (const a of accounts) {
    const base = baseOf(a.serverUrl)
    if (!base || base.host.toLowerCase() !== host || !path.startsWith(base.pathname)) continue
    if (best && best.length >= base.pathname.length) continue
    const webUrl = `${base.protocol}//${base.host}${url.pathname || '/'}${url.search}${url.hash}`
    best = { accountId: a.id, webUrl, length: base.pathname.length }
  }
  return best && { accountId: best.accountId, webUrl: best.webUrl }
}

/** The server a Hubbub link names, as an address to add to Hubbub */
export function linkServer(link: string): string | null {
  const url = parse(link)
  return url?.protocol === 'hubbub:' && url.host ? `https://${url.host}` : null
}

/** What a link of the server shows, or null for anything Hubbub doesn't open */
export function linkTarget(webUrl: string, serverUrl: string): LinkTarget | null {
  const url = parse(webUrl)
  const base = baseOf(serverUrl)
  if (!url || !base || url.origin !== base.origin) return null
  const path = url.pathname.replace(/\/*$/, '/')
  if (!path.startsWith(base.pathname)) return null
  const rest = path.slice(base.pathname.length).replace(/^index\.php\//, '')
  const parts = rest.split('/').filter(Boolean)
  let segments: string[]
  try {
    segments = parts.map(decodeURIComponent)
  } catch {
    return null
  }
  const [first, second] = segments

  if (!first) return { kind: 'server' }
  if (first === 'call' && segments.length === 2 && /^[a-z0-9]{4,30}$/i.test(second)) {
    const id = /^#message_(\d{1,15})$/.exec(url.hash)?.[1]
    return { kind: 'conversation', token: second, ...(id ? { messageId: Number(id) } : {}) }
  }
  if (first === 'u' && segments.length === 2 && second.length <= 255) {
    return { kind: 'person', userId: second }
  }
  if (
    (first === 'f' && segments.length === 2 && /^\d+$/.test(second)) ||
    (first === 'apps' && second === 'files')
  ) {
    return { kind: 'file' }
  }
  if (first === 'apps' && second === 'calendar') return calendarTarget(segments.slice(2))
  return null
}

/**
 * Nextcloud Calendar's links: /apps/calendar/{view}/{date}/edit/{popover|sidebar|full}/{object}/{occurrence},
 * where the object is the event's path in base64 and the occurrence its start in seconds (or "next")
 */
function calendarTarget([, date, edit, , object, occurrence]: string[]): LinkTarget {
  const target: LinkTarget = { kind: 'calendar' }
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) target.date = date
  if (edit === 'edit' && object) {
    const href = decodeObject(object)
    if (href) target.href = href
    if (href && occurrence && /^\d{1,12}$/.test(occurrence)) target.occurrence = Number(occurrence) * 1000
  }
  return target
}

/** The event's path from its id in a calendar link, when it is one */
function decodeObject(object: string): string | undefined {
  try {
    const decoded = atob(object.replace(/-/g, '+').replace(/_/g, '/'))
    const path = parse(new URL(decoded, 'http://server').href)?.pathname
    return path && /\/remote\.php\/dav\/calendars\/.+\.ics$/i.test(path)
      ? decodeURIComponent(path)
      : undefined
  } catch {
    return undefined
  }
}

/** Whether an event's path in the calendar is the one a link names */
export function sameEventPath(href: string, linked: string): boolean {
  try {
    return decodeURIComponent(new URL(href, 'http://server').pathname) === linked
  } catch {
    return false
  }
}

/** The local midnight of a YYYY-MM-DD date */
export function dateOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).getTime()
}
