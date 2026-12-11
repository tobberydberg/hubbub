import { createHash, randomBytes } from 'node:crypto'
import { session } from 'electron'
import type {
  BusyBlocking,
  CalendarSourceConfig,
  CalendarSourceInput,
  CalendarSourceKind,
  CalendarSourceTest
} from '@shared/ipc'
import { nextcloudFeedUrl } from './calendar-links'
import { withCertificateTrust } from './certificates'
import { userAgent } from './http'
import { requireEncrypted } from './server-url'
import { decryptSecret, encryptSecret, readJson, writeJson, type SecretKeeper } from './storage'
import { mt } from './i18n'

// Calendars from elsewhere that Hubbub reads itself, so private calendars never pass through your
// Nextcloud: a calendar link (Google's secret address, an iCloud or Outlook published calendar) or a
// CalDAV account (iCloud with an app-specific password, Fastmail, another Nextcloud). A link is as
// good as a password: both are kept encrypted like the app passwords, and neither goes to the
// window. Read-only: nothing is ever written to these calendars.

const FILE = 'calendar-sources.json'
const ICLOUD = 'https://caldav.icloud.com/'
const TIMEOUT = 30_000
/** Google's secret address holds the whole history; anything beyond this isn't a calendar */
const MAX_SIZE = 25 * 1024 * 1024

interface Secret {
  value: string
  encrypted: boolean
}

interface Stored {
  id: string
  accountId: string
  kind: CalendarSourceKind
  name: string
  color: string
  where: string
  username?: string
  busy: BusyBlocking | null
  /** A link's address */
  link?: Secret
  password?: Secret
  /** CalDAV: the server as entered, and the calendar home found there */
  server?: string
  home?: string
}

const load = (): Stored[] => readJson<Stored[]>(FILE, [])

/** The links and passwords, read at startup */
export const calendarSourceSecrets: SecretKeeper = {
  secrets: () => encryptedIn(load()).map((p) => p.value),
  replace(old, fresh) {
    const all = load()
    const found = encryptedIn(all).filter((p) => p.value === old)
    if (!found.length) return
    for (const p of found) p.value = fresh
    writeJson(FILE, all)
  }
}

const encryptedIn = (all: Stored[]): Secret[] =>
  all.flatMap((s) => [s.link, s.password]).filter((p): p is Secret => !!p?.encrypted)

const configOf = ({
  link: _l,
  password: _p,
  server: _s,
  home: _h,
  ...config
}: Stored): CalendarSourceConfig => config

export function listSources(): CalendarSourceConfig[] {
  return load().map(configOf)
}

export function removeSource(id: string): CalendarSourceConfig[] {
  writeJson(
    FILE,
    load().filter((s) => s.id !== id)
  )
  feeds.delete(id)
  return listSources()
}

export function removeSourcesOf(accountId: string): void {
  const all = load()
  for (const s of all) if (s.accountId === accountId) feeds.delete(s.id)
  writeJson(
    FILE,
    all.filter((s) => s.accountId !== accountId)
  )
}

/** A calendar link as an https URL (webcal:// is how calendar apps are told to subscribe) */
function linkUrl(input: string): URL {
  let url: URL
  try {
    url = new URL(input.trim().replace(/^webcals?:\/\//i, 'https://'))
  } catch {
    throw new Error(mt('polish2.calendar.notWebAddress'))
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:')
    throw new Error(mt('polish2.calendar.notWebAddress'))
  return url
}

/** A calendar link to read: a published Nextcloud calendar's page or address as its .ics */
const feedUrl = (input: string): URL => nextcloudFeedUrl(linkUrl(input))

function serverUrl(input: string): string {
  const url = linkUrl(/^[a-z]+:\/\//i.test(input.trim()) ? input : `https://${input.trim()}`)
  return url.href
}

function clean(input: CalendarSourceInput): Pick<Stored, 'name' | 'color' | 'busy'> {
  const name = input.name.trim()
  if (!name) throw new Error(mt('polish2.calendar.needsName'))
  const color = /^#[0-9a-f]{6}$/i.test(input.color) ? input.color : '#7a7a7a'
  const busy = input.busy
    ? {
        calendarHref: String(input.busy.calendarHref),
        title: input.busy.title.trim().slice(0, 100) || 'Busy',
        allDay: !!input.busy.allDay
      }
    : null
  return { name, color, busy }
}

/** What a source would be with this input: the stored one changed, or a new one */
async function resolve(input: CalendarSourceInput, stored?: Stored): Promise<Stored> {
  const base: Stored = stored ?? {
    id: randomBytes(6).toString('hex'),
    accountId: input.accountId,
    kind: input.kind,
    name: '',
    color: '',
    where: '',
    busy: null
  }
  if (stored && stored.kind !== input.kind) throw new Error('A source can’t change its kind')
  const next: Stored = { ...base, ...clean(input) }
  if (input.kind === 'link') {
    if (input.url?.trim()) {
      const url = feedUrl(input.url)
      // The link is the secret: not over http unless the user said so
      requireEncrypted(url, input.allowUnencrypted)
      next.link = await encryptSecret(url.href)
      next.where = url.host
    }
    if (!next.link) throw new Error(mt('polish2.calendar.pasteLink'))
  } else {
    if (input.kind === 'icloud') next.server = ICLOUD
    else if (input.url?.trim()) {
      next.server = serverUrl(input.url)
      // The password goes with every request: not over http unless the user said so
      requireEncrypted(next.server, input.allowUnencrypted)
    }
    if (!next.server) throw new Error(mt('polish2.calendar.enterServer'))
    next.where = new URL(next.server).host
    if (input.username !== undefined) next.username = input.username.trim()
    if (!next.username) throw new Error(mt('polish2.calendar.enterUser'))
    if (input.password) next.password = await encryptSecret(input.password)
    // The saved password only ever goes to the server and user it was given for
    else if (stored && (next.server !== stored.server || next.username !== stored.username)) {
      throw new Error(mt('polish2.common.enterPasswordAgain'))
    }
    if (!next.password) throw new Error(mt('polish2.common.enterPassword'))
  }
  return next
}

const secret = (s: Secret | undefined): string => (s ? decryptSecret(s.value, s.encrypted) : '')

export async function testSource(input: CalendarSourceInput): Promise<CalendarSourceTest> {
  try {
    const stored = input.id ? load().find((s) => s.id === input.id) : undefined
    const source = await resolve(input, stored)
    if (source.kind === 'link') {
      const fetched = await fetchLink(secret(source.link))
      return { ok: true, kind: 'link', text: fetched!.text }
    }
    const home = await discover(source.server!, source.username!, secret(source.password))
    return { ok: true, kind: 'caldav', calendarsXml: await listCalendars({ ...source, home }) }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

export async function saveSource(input: CalendarSourceInput): Promise<CalendarSourceConfig[]> {
  const stored = input.id ? load().find((s) => s.id === input.id) : undefined
  if (input.id && !stored) throw new Error(mt('polish2.calendar.removedMeanwhile'))
  const next = await resolve(input, stored)
  if (next.kind !== 'link') {
    const changed =
      !stored ||
      stored.server !== next.server ||
      stored.username !== next.username ||
      !!input.password ||
      !stored.home
    if (changed) next.home = await discover(next.server!, next.username!, secret(next.password))
  }
  // Read again after the waiting, so a change made meanwhile to another source is kept
  const all = load()
  const at = all.findIndex((s) => s.id === next.id)
  if (stored && at < 0) throw new Error(mt('polish2.calendar.removedMeanwhile'))
  if (at >= 0) all[at] = next
  else all.push(next)
  writeJson(FILE, all)
  feeds.delete(next.id)
  return listSources()
}

function get(id: string): Stored {
  const s = load().find((x) => x.id === id)
  if (!s) throw new Error(mt('polish2.calendar.unknown'))
  return s
}

// --- HTTP ---------------------------------------------------------------------------------------

const net = (): Electron.Session => withCertificateTrust(session.fromPartition('hubbub-calendar-sources'))

async function request(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string },
  auth?: { username: string; password: string }
): Promise<Response> {
  const headers: Record<string, string> = { 'User-Agent': userAgent(), ...init.headers }
  if (auth) {
    headers.Authorization = `Basic ${Buffer.from(`${auth.username}:${auth.password}`).toString('base64')}`
  }
  try {
    return await net().fetch(url, {
      method: init.method ?? 'GET',
      headers,
      body: init.body,
      signal: AbortSignal.timeout(TIMEOUT)
    })
  } catch (err) {
    // Never the address itself: a calendar link is secret
    const timedOut = err instanceof Error && err.name === 'TimeoutError'
    throw new Error(
      timedOut
        ? mt('polish2.calendar.hostNoAnswer', { host: new URL(url).host })
        : mt('polish2.calendar.hostUnreachable', { host: new URL(url).host })
    )
  }
}

async function readText(res: Response): Promise<string> {
  const size = Number(res.headers.get('content-length'))
  if (size > MAX_SIZE) throw new Error(mt('polish2.calendar.tooBig'))
  const text = await res.text()
  if (text.length > MAX_SIZE) throw new Error(mt('polish2.calendar.tooBig'))
  return text
}

// --- Calendar links -----------------------------------------------------------------------------

/** The last version of each link, so an unchanged calendar is neither downloaded nor parsed again */
const feeds = new Map<string, { tag: string; text: string; etag?: string; modified?: string }>()

async function fetchLink(
  link: string,
  known?: { etag?: string; modified?: string }
): Promise<{ text: string; etag?: string; modified?: string } | null> {
  const headers: Record<string, string> = { Accept: 'text/calendar, */*;q=0.5', 'Cache-Control': 'no-cache' }
  if (known?.etag) headers['If-None-Match'] = known.etag
  if (known?.modified) headers['If-Modified-Since'] = known.modified
  const res = await request(link, { headers })
  if (res.status === 304 && known) return null
  if (res.status === 401 || res.status === 403) throw new Error(mt('polish2.calendar.linkNoAccess'))
  if (res.status === 404) throw new Error(mt('polish2.calendar.linkEmpty'))
  if (!res.ok) throw new Error(mt('polish2.calendar.linkHttp', { status: res.status }))
  const text = await readText(res)
  if (!text.includes('BEGIN:VCALENDAR')) throw new Error(mt('polish2.calendar.notACalendar'))
  return {
    text,
    etag: res.headers.get('etag') ?? undefined,
    modified: res.headers.get('last-modified') ?? undefined
  }
}

export async function sourceFeed(id: string, tag?: string): Promise<{ tag: string; text: string | null }> {
  const source = get(id)
  if (source.kind !== 'link') throw new Error(mt('polish2.calendar.notALink'))
  const cached = feeds.get(id)
  const fresh = await fetchLink(secret(source.link), cached)
  if (fresh) {
    const next = {
      tag: createHash('sha256').update(fresh.text).digest('hex').slice(0, 16),
      text: fresh.text,
      etag: fresh.etag,
      modified: fresh.modified
    }
    feeds.set(id, next)
    return { tag: next.tag, text: next.tag === tag ? null : next.text }
  }
  // Unchanged on the server
  return { tag: cached!.tag, text: cached!.tag === tag ? null : cached!.text }
}

// --- CalDAV -------------------------------------------------------------------------------------

const decodeXml = (s: string): string =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')

/** The href inside a property of a PROPFIND answer, e.g. calendar-home-set */
function hrefIn(xml: string, prop: string): string | null {
  const m = new RegExp(`<(?:[\\w-]+:)?${prop}\\b[^>]*>\\s*<(?:[\\w-]+:)?href\\b[^>]*>([^<]+)<`, 'i').exec(xml)
  return m ? decodeXml(m[1].trim()) : null
}

const auth = (s: { username?: string; password?: Secret }): { username: string; password: string } => ({
  username: s.username ?? '',
  password: secret(s.password)
})

async function propfind(
  url: string,
  depth: 0 | 1,
  props: string,
  credentials: { username: string; password: string }
): Promise<Response> {
  return request(
    url,
    {
      method: 'PROPFIND',
      headers: { Depth: String(depth), 'Content-Type': 'application/xml; charset=utf-8' },
      body: `<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:cs="http://calendarserver.org/ns/" xmlns:a="http://apple.com/ns/ical/"><d:prop>${props}</d:prop></d:propfind>`
    },
    credentials
  )
}

/**
 * Finds the calendars of a CalDAV account (RFC 6764): the address given, or the server's
 * /.well-known/caldav, names the user's principal, which names the calendar home. iCloud answers at
 * caldav.icloud.com and keeps the calendars on a server of its own (pNN-caldav.icloud.com).
 */
async function discover(server: string, username: string, password: string): Promise<string> {
  const credentials = { username, password }
  const tries = [server]
  const wellKnown = new URL('/.well-known/caldav', server).href
  if (!tries.includes(wellKnown)) tries.push(wellKnown)
  let reached = false
  for (const url of tries) {
    let res: Response
    try {
      res = await propfind(url, 0, '<d:current-user-principal/><c:calendar-home-set/>', credentials)
    } catch (err) {
      if (url === server) throw err
      continue
    }
    reached = true
    if (res.status === 401) throw new Error(mt('polish2.calendar.authRefused'))
    if (res.status !== 207) continue
    const base = res.url || url
    const xml = await res.text()
    const home = hrefIn(xml, 'calendar-home-set')
    if (home) return new URL(home, base).href
    const principal = hrefIn(xml, 'current-user-principal')
    if (!principal) continue
    const principalUrl = new URL(principal, base).href
    const res2 = await propfind(principalUrl, 0, '<c:calendar-home-set/>', credentials)
    if (res2.status === 401) throw new Error(mt('polish2.calendar.authRefused'))
    if (res2.status !== 207) continue
    const home2 = hrefIn(await res2.text(), 'calendar-home-set')
    if (home2) return new URL(home2, res2.url || principalUrl).href
  }
  throw new Error(reached ? mt('polish2.calendar.noneFound') : mt('polish2.calendar.unreachable'))
}

const CALENDAR_PROPS =
  '<d:displayname/><d:resourcetype/><c:supported-calendar-component-set/><a:calendar-color/><a:calendar-order/><cs:getctag/><d:sync-token/>'

async function listCalendars(source: Stored): Promise<string> {
  if (!source.home) throw new Error(mt('polish2.calendar.notFoundYet'))
  const res = await propfind(source.home, 1, CALENDAR_PROPS, auth(source))
  if (res.status === 401) throw new Error(mt('polish2.calendar.authRefusedNow'))
  if (res.status !== 207) throw new Error(mt('polish2.common.serverHttp', { status: res.status }))
  return readText(res)
}

export async function sourceCalendars(id: string): Promise<string> {
  const source = get(id)
  if (source.kind === 'link') throw new Error(mt('polish2.calendar.notCaldav'))
  return listCalendars(source)
}

const UTC_STAMP = /^\d{8}T\d{6}Z$/

/** A calendar's events in a time range, repeating ones as they are (the window expands them) */
export async function sourceEvents(id: string, href: string, start: string, end: string): Promise<string> {
  const source = get(id)
  if (source.kind === 'link' || !source.home) throw new Error(mt('polish2.calendar.notCaldav'))
  if (!UTC_STAMP.test(start) || !UTC_STAMP.test(end)) throw new Error(mt('polish2.common.invalidTimeRange'))
  const home = new URL(source.home)
  const url = new URL(href, home)
  // Only calendars in this account's calendar home
  if (
    url.origin !== home.origin ||
    !url.pathname.startsWith(home.pathname) ||
    url.pathname.includes('/../')
  ) {
    throw new Error(mt('polish2.calendar.notThisAccounts'))
  }
  const range = `start="${start}" end="${end}"`
  const res = await request(
    url.href,
    {
      method: 'REPORT',
      headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
      body: `<?xml version="1.0"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop><d:getetag/><c:calendar-data/></d:prop>
  <c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range ${range}/></c:comp-filter></c:comp-filter></c:filter>
</c:calendar-query>`
    },
    auth(source)
  )
  if (res.status === 401) throw new Error(mt('polish2.calendar.authRefusedNow'))
  if (res.status !== 207) throw new Error(mt('polish2.common.serverHttp', { status: res.status }))
  return readText(res)
}
