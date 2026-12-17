import { randomUUID } from 'node:crypto'
import { app, net, session, type Session } from 'electron'
import { cleanEtag } from '@shared/etag'
import { retryAfterSeconds } from '@shared/retry-after'
import type { OcsRequest, OcsResponse, QueryValue } from '@shared/ipc'
import { withCertificateTrust } from './certificates'
import { IDLE_TIMEOUT, stallWatch, timed, withTimeout } from './fetch-timeout'
import { mt } from './i18n'

export interface Credentials {
  id: string
  serverUrl: string
  loginName: string
  appPassword: string
}

const inflight = new Map<string, AbortController>()

/** The response headers the window reads from an OCS answer (Talk's chat cursors, caching and waiting) */
const WINDOW_HEADERS = new Set(['x-chat-last-given', 'x-chat-last-common-read', 'etag', 'retry-after'])

export function userAgent(): string {
  const os =
    { darwin: 'macOS', win32: 'Windows', linux: 'Linux' }[process.platform as string] ?? process.platform
  return `Hubbub/${app.getVersion()} (${os})`
}

/**
 * Gives every request of the main process a time limit (see fetch-timeout.ts): each session's fetch, the
 * ones still to be made too, and the plain fetch used for addresses that aren't an account's. To be called
 * before the app is ready, so no session is made without it.
 */
export function installRequestTimeouts(): void {
  const patched = new WeakSet<Session>()
  const patch = (s: Session): void => {
    if (patched.has(s)) return
    patched.add(s)
    s.fetch = withTimeout(s.fetch.bind(s) as typeof fetch) as Session['fetch']
  }
  app.on('session-created', patch)
  // net.fetch is the default session's
  void app.whenReady().then(() => patch(session.defaultSession))
  globalThis.fetch = withTimeout(globalThis.fetch.bind(globalThis)) as typeof fetch
}

/** Each account gets its own in-memory session so cookies never leak between accounts on the same server. */
export function accountSession(accountId: string): Session {
  return withCertificateTrust(session.fromPartition(`hubbub-account-${accountId}`))
}

export function buildUrl(serverUrl: string, path: string, query?: Record<string, QueryValue>): string {
  // %2e is a dot to the address parser too: "/%2e%2e/" climbs out of a server installed in a folder
  if (
    !path.startsWith('/') ||
    path.includes('://') ||
    path.includes('..') ||
    /%2e/i.test(path.split('?')[0])
  ) {
    throw new Error(`Invalid request path: ${path}`)
  }
  const url = new URL(serverUrl.replace(/\/+$/, '') + path)
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null) continue
    if (Array.isArray(value)) {
      for (const v of value) url.searchParams.append(`${key}[]`, String(v))
    } else {
      url.searchParams.set(key, typeof value === 'boolean' ? (value ? '1' : '0') : String(value))
    }
  }
  return url.toString()
}

export function authHeaders(creds: Credentials): Record<string, string> {
  const token = Buffer.from(`${creds.loginName}:${creds.appPassword}`, 'utf8').toString('base64')
  return {
    Authorization: `Basic ${token}`,
    'OCS-APIRequest': 'true',
    Accept: 'application/json',
    'User-Agent': userAgent()
  }
}

/** Performs an authenticated request against the account's server, unwrapping the OCS envelope. */
export async function ocsRequest(creds: Credentials, req: OcsRequest): Promise<OcsResponse> {
  const controller = new AbortController()
  if (req.requestId) inflight.set(req.requestId, controller)
  const timer = setTimeout(() => controller.abort(), req.timeoutMs ?? 30_000)

  try {
    const headers = authHeaders(creds)
    if (req.ifNoneMatch) headers['If-None-Match'] = req.ifNoneMatch
    if (req.ifMatch) headers['If-Match'] = req.ifMatch
    let body: string | undefined
    if (req.body !== undefined) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(req.body)
    }
    const res = await accountSession(creds.id).fetch(
      buildUrl(creds.serverUrl, req.path, req.query),
      // Its own limit, on the whole request (a long poll asks for a longer one)
      timed({ method: req.method, headers, body, signal: controller.signal }, { timeoutMs: 0, idleMs: 0 })
    )

    const outHeaders: Record<string, string> = {}
    res.headers.forEach((v, k) => {
      if (WINDOW_HEADERS.has(k)) outHeaders[k] = v
    })

    if (res.status === 304) return { ok: true, status: 304, data: null, headers: outHeaders }

    const text = await res.text()
    let json: unknown = null
    try {
      json = text ? JSON.parse(text) : null
    } catch {
      // Non-JSON response (e.g. HTML error page from a proxy)
    }
    const ocs = (json as { ocs?: { data?: unknown; meta?: { message?: string } } } | null)?.ocs
    const data = ocs ? (ocs.data ?? null) : json
    const ok = res.status >= 200 && res.status < 300
    let error: string | undefined
    if (!ok) {
      error =
        res.status === 401
          ? 'unauthorized'
          : ocs?.meta?.message ||
            (data && typeof data === 'object' && 'error' in data ? String(data.error) : '') ||
            `HTTP ${res.status}`
    }
    return { ok, status: res.status, data, headers: outHeaders, error }
  } catch (err) {
    const aborted = controller.signal.aborted
    return {
      ok: false,
      status: 0,
      data: null,
      headers: {},
      error: aborted ? 'aborted' : err instanceof Error ? err.message : String(err)
    }
  } finally {
    clearTimeout(timer)
    if (req.requestId) inflight.delete(req.requestId)
  }
}

export function abortRequest(requestId: string): void {
  inflight.get(requestId)?.abort()
}

/** The parts of a path in the user's files that stay there (each is escaped, so only "." and ".." move) */
const davPathOk = (parts: string[]): boolean => !parts.some((p) => p === '.' || p === '..')

/** Uploads a file to the user's files over WebDAV. */
/** The file's id from Nextcloud's OC-FileId header ("00001326oc0patkrxj9m": the id, then the instance's) */
export function uploadedFileId(header: string | undefined): string | undefined {
  const m = /^0*(\d+)oc/i.exec(header?.trim() ?? '')
  return m ? m[1] : undefined
}

export async function davUpload(
  creds: Credentials,
  userId: string,
  remotePath: string,
  data: ArrayBuffer,
  contentType?: string,
  opts: {
    onProgress?: (sent: number, total: number) => void
    signal?: AbortSignal
    /** Replaces the file, only when it's still this version (an ETag): else 412 */
    ifMatch?: string
  } = {}
): Promise<{
  ok: boolean
  status: number
  error?: string
  cancelled?: boolean
  etag?: string | null
  fileId?: string
}> {
  // If-None-Match: * makes the server refuse to overwrite an existing file (412); If-Match only a newer one.
  // Names in the one form Nextcloud keeps them in (NFC): macOS writes "ö" as "o" and two dots (NFD)
  const parts = remotePath.normalize('NFC').split('/').filter(Boolean)
  // Kept in the user's own files: a ".." would take the request (and the password) elsewhere on the server
  if (!davPathOk(parts)) return { ok: false, status: 0, error: mt('polish2.common.invalidPath') }
  const encoded = parts.map((p) => encodeURIComponent(p)).join('/')
  const url = `${creds.serverUrl.replace(/\/+$/, '')}/remote.php/dav/files/${encodeURIComponent(userId)}/${encoded}`
  const body = Buffer.from(data)
  if (opts.signal?.aborted)
    return { ok: false, status: 0, cancelled: true, error: mt('polish2.dav.cancelled') }
  // A request of Electron's own (not fetch), which tells how much of the file has gone out
  return new Promise((resolve) => {
    const req = net.request({ method: 'PUT', url, session: accountSession(creds.id), redirect: 'error' })
    for (const [k, v] of Object.entries({
      ...authHeaders(creds),
      'Content-Type': contentType || 'application/octet-stream',
      ...(opts.ifMatch ? { 'If-Match': opts.ifMatch } : { 'If-None-Match': '*' })
    }))
      req.setHeader(k, v)
    let done = false
    const finish = (result: Awaited<ReturnType<typeof davUpload>>): void => {
      if (done) return
      done = true
      clearInterval(timer)
      opts.signal?.removeEventListener('abort', abort)
      resolve(result)
    }
    // No limit on the whole upload, only on standing still (or no answer after the last byte) for two minutes
    const watch = stallWatch(2 * IDLE_TIMEOUT)
    const timer = setInterval(() => {
      const p = req.getUploadProgress()
      if (p.active && p.started) {
        opts.onProgress?.(p.current, p.total || body.length)
        watch.progress(p.current)
      }
      if (watch.stalled()) {
        req.abort()
        finish({ ok: false, status: 0, error: mt('polish2.imap.stopped') })
      }
    }, 150)
    const abort = (): void => {
      req.abort()
      finish({ ok: false, status: 0, cancelled: true, error: mt('polish2.dav.cancelled') })
    }
    opts.signal?.addEventListener('abort', abort)
    req.on('response', (res) => {
      opts.onProgress?.(body.length, body.length)
      res.on('data', () => undefined)
      res.on('end', () => {
        const ok = res.statusCode >= 200 && res.statusCode < 300
        // The version it is now (Nextcloud's OC-ETag is the one Files keeps)
        const header = (k: string): string | undefined => [res.headers?.[k]].flat()[0]
        const etag = ok ? cleanEtag(header('oc-etag') ?? header('etag')) : null
        const fileId = ok ? uploadedFileId(header('oc-fileid')) : undefined
        finish({
          ok,
          status: res.statusCode,
          error: ok ? undefined : mt('polish2.dav.uploadFailed', { status: res.statusCode }),
          ...(etag ? { etag } : {}),
          ...(fileId ? { fileId } : {})
        })
      })
      res.on('error', (err: Error) => finish({ ok: false, status: res.statusCode, error: err.message }))
    })
    req.on('error', (err) => finish({ ok: false, status: 0, error: err.message }))
    req.end(body)
  })
}

/** Creates a folder over WebDAV; succeeds silently if it already exists. */
export async function davMkcol(creds: Credentials, userId: string, remotePath: string): Promise<void> {
  const parts = remotePath.split('/').filter(Boolean)
  if (!davPathOk(parts)) throw new Error(mt('polish2.common.invalidPath'))
  let current = ''
  for (const part of parts) {
    current += '/' + encodeURIComponent(part)
    const url = `${creds.serverUrl.replace(/\/+$/, '')}/remote.php/dav/files/${encodeURIComponent(userId)}${current}`
    await accountSession(creds.id)
      .fetch(url, { method: 'MKCOL', headers: authHeaders(creds) })
      .catch(() => undefined)
  }
}

const FILES_PROPFIND = `<?xml version="1.0"?>
<d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns" xmlns:nc="http://nextcloud.org/ns">
  <d:prop>
    <d:displayname/>
    <d:resourcetype/>
    <d:getcontenttype/>
    <d:getcontentlength/>
    <d:getlastmodified/>
    <oc:fileid/>
    <oc:size/>
    <nc:has-preview/>
    <oc:permissions/>
  </d:prop>
</d:propfind>`

/** A folder of the user's files (PROPFIND, depth 1) as WebDAV XML; read-only. */
export async function davFolder(creds: Credentials, userId: string, path: string): Promise<string> {
  const parts = path.split('/').filter(Boolean)
  if (!davPathOk(parts)) throw new Error(mt('polish2.common.invalidPath'))
  const encoded = parts.map((p) => encodeURIComponent(p)).join('/')
  const url = `${creds.serverUrl.replace(/\/+$/, '')}/remote.php/dav/files/${encodeURIComponent(userId)}/${encoded}${encoded ? '/' : ''}`
  const res = await accountSession(creds.id).fetch(url, {
    method: 'PROPFIND',
    headers: { ...authHeaders(creds), Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
    body: FILES_PROPFIND
  })
  if (!res.ok && res.status !== 207) throw new Error(`HTTP ${res.status}`)
  return res.text()
}

const addressBookHome = (creds: Credentials, userId: string): string =>
  `${creds.serverUrl.replace(/\/+$/, '')}/remote.php/dav/addressbooks/users/${encodeURIComponent(userId)}/`

/** The user's address books (PROPFIND, depth 1) as CardDAV XML; read-only. */
export async function davAddressBooks(creds: Credentials, userId: string): Promise<string> {
  const res = await accountSession(creds.id).fetch(addressBookHome(creds, userId), {
    method: 'PROPFIND',
    headers: { ...authHeaders(creds), Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
    body: `<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:cs="http://calendarserver.org/ns/"><d:prop><d:displayname/><d:resourcetype/><cs:getctag/></d:prop></d:propfind>`
  })
  if (!res.ok && res.status !== 207) throw new Error(`HTTP ${res.status}`)
  return res.text()
}

/** How long a whole address book may take to start coming */
export const CONTACTS_TIMEOUT = 120_000

/** What a card needs to be listed: no picture, which can make a large address book many times larger */
const LIST_FIELDS = ['UID', 'FN', 'N', 'NICKNAME', 'EMAIL', 'TEL', 'ORG', 'TITLE', 'CLOUD']

/**
 * All contacts (vCards) of one of the user's address books as CardDAV XML, or only the one with this UID
 * (a server user's card from the server's own address book, with everything); read-only. `listOnly` asks
 * for the fields a list needs (a server that can't, answers with whole cards).
 */
export async function davContacts(
  creds: Credentials,
  userId: string,
  href: string,
  uid?: string,
  listOnly = false
): Promise<string> {
  const home = new URL(addressBookHome(creds, userId))
  const url = new URL(href, home)
  if (url.origin !== home.origin || !url.pathname.startsWith(home.pathname)) {
    throw new Error(mt('polish2.dav.notYourAddressBook'))
  }
  // A whole address book is answered in one piece, made first (each card converted, with its picture):
  // a large one may take the server longer than the usual 30 seconds to start
  const timing = uid ? {} : { timeoutMs: CONTACTS_TIMEOUT }
  const res = await accountSession(creds.id).fetch(url.toString(), {
    ...timing,
    method: 'REPORT',
    headers: { ...authHeaders(creds), Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
    body: `<?xml version="1.0"?><card:addressbook-query xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav"><d:prop><d:getetag/>${
      listOnly
        ? `<card:address-data>${LIST_FIELDS.map((f) => `<card:prop name="${f}"/>`).join('')}</card:address-data>`
        : '<card:address-data/>'
    }</d:prop>${
      uid
        ? `<card:filter><card:prop-filter name="UID"><card:text-match match-type="equals">${uid.replace(
            /[&<>"']/g,
            (c) => `&#${c.charCodeAt(0)};`
          )}</card:text-match></card:prop-filter></card:filter>`
        : ''
    }</card:addressbook-query>`
  })
  if (!res.ok && res.status !== 207) throw new Error(`HTTP ${res.status}`)
  return res.text()
}

/**
 * Writes or deletes one contact (.vcf) in the user's own address books. A change carries the ETag the card
 * was read with (If-Match), a new card If-None-Match, so a change made elsewhere is never overwritten.
 */
export async function davCard(
  creds: Credentials,
  userId: string,
  req: { method: 'PUT' | 'DELETE'; href: string; body?: string; etag?: string | null }
): Promise<{ status: number; etag: string | null }> {
  const home = new URL(addressBookHome(creds, userId))
  const url = new URL(req.href, home)
  if (
    url.origin !== home.origin ||
    !url.pathname.startsWith(home.pathname) ||
    !url.pathname.endsWith('.vcf')
  ) {
    throw new Error(mt('polish2.dav.notYourContact'))
  }
  const headers: Record<string, string> = { ...authHeaders(creds) }
  if (req.method === 'PUT') {
    headers['Content-Type'] = 'text/vcard; charset=utf-8'
    if (req.etag) headers['If-Match'] = req.etag
    else headers['If-None-Match'] = '*'
  } else if (req.etag) headers['If-Match'] = req.etag
  const res = await accountSession(creds.id).fetch(url.toString(), {
    method: req.method,
    headers,
    body: req.body
  })
  return { status: res.status, etag: cleanEtag(res.headers.get('etag')) }
}

const CALENDARS_PROPFIND = `<?xml version="1.0"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/"
  xmlns:cs="http://calendarserver.org/ns/" xmlns:oc="http://owncloud.org/ns" xmlns:nc="http://nextcloud.com/ns">
  <d:prop>
    <d:displayname/>
    <d:resourcetype/>
    <d:current-user-privilege-set/>
    <c:supported-calendar-component-set/>
    <a:calendar-color/>
    <a:calendar-order/>
    <cs:getctag/>
    <oc:owner-principal/>
    <nc:owner-displayname/>
    <oc:read-only/>
    <cs:source/>
    <oc:invite/>
    <cs:allowed-sharing-modes/>
    <cs:publish-url/>
    <nc:deleted-at/>
  </d:prop>
</d:propfind>`

const calendarHome = (creds: Credentials, userId: string): string =>
  `${creds.serverUrl.replace(/\/+$/, '')}/remote.php/dav/calendars/${encodeURIComponent(userId)}/`

/** The user's calendars as CalDAV XML (PROPFIND, depth 1); read-only. */
export async function davCalendars(creds: Credentials, userId: string): Promise<string> {
  const res = await accountSession(creds.id).fetch(calendarHome(creds, userId), {
    method: 'PROPFIND',
    headers: { ...authHeaders(creds), Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
    body: CALENDARS_PROPFIND
  })
  if (!res.ok && res.status !== 207) throw new Error(`HTTP ${res.status}`)
  return res.text()
}

/**
 * Sets a calendar's color (for the user alone, when it's shared with them), as Nextcloud Calendar does.
 * An empty color takes the user's own color away: a calendar shared with them shows its owner's again.
 */
export async function davCalendarColor(
  creds: Credentials,
  userId: string,
  href: string,
  color: string
): Promise<void> {
  if (color && !/^#[0-9a-f]{6}$/i.test(color)) throw new Error(mt('polish2.common.notAColor'))
  const change = color
    ? `<d:set><d:prop><a:calendar-color>${color}</a:calendar-color></d:prop></d:set>`
    : '<d:remove><d:prop><a:calendar-color/></d:prop></d:remove>'
  const res = await accountSession(creds.id).fetch(calendarUrl(creds, userId, href), {
    method: 'PROPPATCH',
    headers: { ...authHeaders(creds), 'Content-Type': 'application/xml; charset=utf-8' },
    body: `<?xml version="1.0"?>
<d:propertyupdate xmlns:d="DAV:" xmlns:a="http://apple.com/ns/ical/">
  ${change}
</d:propertyupdate>`
  })
  // A multi-status answer says whether the property was set
  const status =
    res.status === 207
      ? Number(/<(?:\w+:)?status>[^<]*?(\d{3})/i.exec(await res.text())?.[1] ?? 0)
      : res.status
  if (status < 200 || status >= 300) throw new Error(`HTTP ${status || res.status}`)
}

/** A path inside the user's calendar home as a full URL, or an error for anything else */
function calendarUrl(creds: Credentials, userId: string, href: string): string {
  const home = new URL(calendarHome(creds, userId))
  const url = new URL(href, home)
  if (url.origin !== home.origin || !url.pathname.startsWith(home.pathname)) {
    throw new Error(mt('polish2.dav.notYourCalendar'))
  }
  return url.toString()
}

export interface DavObject {
  status: number
  body: string
  etag: string | null
  /** Seconds the server asks to wait before trying again (Retry-After on 429 or 503), when it says */
  retryAfter?: number
}

/**
 * Reads, writes or deletes one event (.ics) in the user's own calendars. Writes carry the ETag the
 * event was read with (If-Match), or If-None-Match for a new one, so a change made elsewhere in the
 * meantime is never overwritten.
 */
export async function davObject(
  creds: Credentials,
  userId: string,
  req: {
    method: 'GET' | 'PUT' | 'DELETE' | 'MOVE'
    href: string
    body?: string
    etag?: string | null
    /** MOVE: the calendar the event goes to */
    destination?: string
    /**
     * PUT, DELETE: the server sends no scheduling reply for it (RFC 6638's Schedule-Reply: F, which
     * sabre/dav's and Nextcloud's schedule plugins honour): an invitee's delete or change tells the
     * organizer nothing
     */
    noReply?: boolean
  }
): Promise<DavObject> {
  const url = calendarUrl(creds, userId, req.href)
  if (!url.endsWith('.ics')) throw new Error(mt('polish2.dav.notAnEvent'))
  const headers: Record<string, string> = { ...authHeaders(creds) }
  if (req.method === 'MOVE') {
    // Into another of the user's calendars under the same name. Nextcloud moves it as it is, without
    // telling the organizer or the invited people anything.
    const target = calendarUrl(creds, userId, req.destination ?? '')
    headers.Destination = `${target.replace(/\/?$/, '/')}${url.split('/').pop()}`
    headers.Overwrite = 'F'
    if (req.etag) headers['If-Match'] = req.etag
  } else if (req.method === 'PUT') {
    headers['Content-Type'] = 'text/calendar; charset=utf-8'
    if (req.etag) headers['If-Match'] = req.etag
    else headers['If-None-Match'] = '*'
  } else if (req.method === 'DELETE' && req.etag) {
    headers['If-Match'] = req.etag
  }
  if (req.noReply && (req.method === 'PUT' || req.method === 'DELETE')) headers['Schedule-Reply'] = 'F'
  // Always checked with the server: the calendar sends no caching rules, so Chromium would keep an
  // event for a while by guessing, and a change would then be made to an old version (412 on saving)
  if (req.method === 'GET') headers['Cache-Control'] = 'no-cache'
  const res = await accountSession(creds.id).fetch(url, { method: req.method, headers, body: req.body })
  // A refusal says why (WebDAV's error answer): kept, so Hubbub can say it
  const body = req.method === 'GET' || res.status >= 400 ? await res.text() : ''
  let etag = cleanEtag(res.headers.get('etag'))
  // The ETag a GET reports can be altered on the way (Apache's compression appends -gzip, which the
  // next If-Match then never matches): for writing back, take the one the calendar itself keeps
  if (req.method === 'GET' && res.status === 200) etag = (await davEtag(creds, url)) ?? etag
  const retryAfter = retryAfterSeconds(res.headers.get('retry-after'))
  return { status: res.status, body, etag, ...(retryAfter !== undefined ? { retryAfter } : {}) }
}

/** An event's ETag as its calendar keeps it (PROPFIND getetag) */
async function davEtag(creds: Credentials, url: string): Promise<string | null> {
  try {
    const res = await accountSession(creds.id).fetch(url, {
      method: 'PROPFIND',
      headers: { ...authHeaders(creds), Depth: '0', 'Content-Type': 'application/xml; charset=utf-8' },
      body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:getetag/></d:prop></d:propfind>'
    })
    if (res.status !== 207) return null
    const value = /<(?:[\w-]+:)?getetag>([^<]+)</.exec(await res.text())?.[1]
    return value ? cleanEtag(value.replace(/&quot;/g, '"')) : null
  } catch {
    return null
  }
}

/** Someone's calendar addresses (mailto:…), as other calendar apps look them up for invitations */
export async function davPrincipalAddresses(creds: Credentials, otherUserId: string): Promise<string[]> {
  if (!/^[^/\\]+$/.test(otherUserId)) throw new Error(mt('polish2.dav.invalidUser'))
  const url = `${creds.serverUrl.replace(/\/+$/, '')}/remote.php/dav/principals/users/${encodeURIComponent(otherUserId)}/`
  const res = await accountSession(creds.id).fetch(url, {
    method: 'PROPFIND',
    headers: { ...authHeaders(creds), Depth: '0', 'Content-Type': 'application/xml; charset=utf-8' },
    body: `<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:s="http://sabredav.org/ns"><d:prop><c:calendar-user-address-set/><s:email-address/></d:prop></d:propfind>`
  })
  if (!res.ok && res.status !== 207) return []
  const xml = await res.text()
  const all = [...xml.matchAll(/<(?:[\w-]+:)?href>(mailto:[^<]+)<\/(?:[\w-]+:)?href>/gi)].map((m) => m[1])
  // The account's own address first: the server knows when they're busy only by it (an additional
  // address answers "Could not find principal"), and it's the one to invite them at
  const primary = /<(?:[\w-]+:)?email-address>([^<]+)</i.exec(xml)?.[1]?.trim().toLowerCase()
  if (!primary) return all
  const at = all.findIndex((a) => a.replace(/^mailto:/i, '').toLowerCase() === primary)
  return at > 0 ? [all[at], ...all.slice(0, at), ...all.slice(at + 1)] : all
}

/** The path and ETag of the event with this UID in one of the user's calendars, or null */
export async function davFindByUid(
  creds: Credentials,
  userId: string,
  calendarHref: string,
  uid: string
): Promise<{ href: string; etag: string | null } | null> {
  const url = calendarUrl(creds, userId, calendarHref)
  const escaped = uid.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`)
  // CalDAV can only search for a UID containing the text, so the answers are checked for the exact UID
  const res = await accountSession(creds.id).fetch(url, {
    method: 'REPORT',
    headers: { ...authHeaders(creds), Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
    body: `<?xml version="1.0"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop><d:getetag/><c:calendar-data/></d:prop>
  <c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:prop-filter name="UID"><c:text-match collation="i;octet">${escaped}</c:text-match></c:prop-filter></c:comp-filter></c:comp-filter></c:filter>
</c:calendar-query>`
  })
  if (!res.ok && res.status !== 207) return null
  const xml = await res.text()
  for (const response of xml.split(/<\/(?:[\w-]+:)?response>/)) {
    // Under whatever name another app stored it: not every one ends its names in .ics
    const href = /<(?:[\w-]+:)?href>([^<]+)<\/(?:[\w-]+:)?href>/.exec(response)?.[1]
    const data =
      /<(?:[\w-]+:)?calendar-data[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?calendar-data>/.exec(response)?.[1] ?? ''
    const unfolded = decodeXml(data).replace(/\r?\n[ \t]/g, '')
    const uids = [...unfolded.matchAll(/^UID:(.*?)\r?$/gm)].map((m) => m[1].trim())
    if (!href || !uids.includes(uid)) continue
    const etag = /<(?:[\w-]+:)?getetag>([^<]+)</.exec(response)?.[1]?.replace(/&quot;/g, '"') ?? null
    return { href, etag }
  }
  return null
}

/**
 * The deleted events with a UID in the user's calendar trash bin (Nextcloud 22+): raw calendar-query
 * answer with each one's iCalendar text and the calendar it was deleted from; '' without a trash bin.
 * Nextcloud lists every deleted event whatever the filter says: the caller checks the UID.
 */
export async function davTrashed(creds: Credentials, userId: string, uid: string): Promise<string> {
  const url = calendarUrl(creds, userId, 'trashbin/objects/')
  const escaped = uid.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`)
  const res = await accountSession(creds.id).fetch(url, {
    method: 'REPORT',
    headers: { ...authHeaders(creds), Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
    body: `<?xml version="1.0"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:nc="http://nextcloud.com/ns">
  <d:prop><d:getetag/><c:calendar-data/><nc:calendar-uri/></d:prop>
  <c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:prop-filter name="UID"><c:text-match collation="i;octet">${escaped}</c:text-match></c:prop-filter></c:comp-filter></c:comp-filter></c:filter>
</c:calendar-query>`
  })
  if (res.status !== 207) return ''
  return res.text()
}

const decodeXml = (s: string): string =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&amp;/g, '&')

const UTC_STAMP = /^\d{8}T\d{6}Z$/

/**
 * The events of one of the user's calendars between two times (CalDAV REPORT), with repeating
 * events expanded by the server into their occurrences; read-only. `href` is the calendar's path as
 * the calendar list gives it, and has to be inside the user's own calendar home.
 */
export async function davEvents(
  creds: Credentials,
  userId: string,
  href: string,
  start: string,
  end: string,
  /** Only meetings: events with people invited (for open invitations and meetings that moved) */
  meetings = false
): Promise<string> {
  const url = calendarUrl(creds, userId, href)
  if (!UTC_STAMP.test(start) || !UTC_STAMP.test(end)) throw new Error(mt('polish2.common.invalidTimeRange'))
  const range = `start="${start}" end="${end}"`
  const res = await accountSession(creds.id).fetch(url, {
    method: 'REPORT',
    headers: {
      ...authHeaders(creds),
      Depth: '1',
      'Content-Type': 'application/xml; charset=utf-8',
      // A subscription (a calendar link Nextcloud fetches) has its events only for clients asking
      // for Nextcloud's copy of them; other calendars are the same either way
      'X-NC-CalDAV-Webcal-Caching': 'On'
    },
    body: `<?xml version="1.0"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop><d:getetag/><c:calendar-data><c:expand ${range}/></c:calendar-data></d:prop>
  <c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range ${range}/>${meetings ? '<c:prop-filter name="ATTENDEE"/>' : ''}</c:comp-filter></c:comp-filter></c:filter>
</c:calendar-query>`
  })
  if (!res.ok && res.status !== 207) throw new Error(`HTTP ${res.status}`)
  return res.text()
}

/**
 * Asks the server when people are busy (CalDAV scheduling, as Nextcloud Calendar's "Find a time"):
 * one VFREEBUSY request to the user's outbox for everyone at once; raw schedule-response.
 */
export async function davFreeBusy(
  creds: Credentials,
  userId: string,
  organizer: string,
  attendees: string[],
  start: string,
  end: string
): Promise<string> {
  if (!UTC_STAMP.test(start) || !UTC_STAMP.test(end)) throw new Error(mt('polish2.common.invalidTimeRange'))
  const clean = (email: string): string => {
    if (!/^[^\s@<>"]+@[^\s@<>"]+$/.test(email)) throw new Error(mt('polish2.dav.invalidAddress'))
    return email
  }
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')
  const body = [
    'BEGIN:VCALENDAR',
    'PRODID:-//Hubbub//Hubbub Calendar//EN',
    'VERSION:2.0',
    'METHOD:REQUEST',
    'BEGIN:VFREEBUSY',
    `DTSTAMP:${stamp}`,
    `UID:hubbub-${randomUUID()}`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `ORGANIZER:mailto:${clean(organizer)}`,
    ...attendees.map((a) => `ATTENDEE:mailto:${clean(a)}`),
    'END:VFREEBUSY',
    'END:VCALENDAR',
    ''
  ].join('\r\n')
  const res = await accountSession(creds.id).fetch(`${calendarHome(creds, userId)}outbox/`, {
    method: 'POST',
    headers: { ...authHeaders(creds), 'Content-Type': 'text/calendar; charset=utf-8' },
    body
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.text()
}

/** The rooms that can be booked for meetings (Nextcloud's room and resource backends); raw WebDAV */
export async function davRooms(creds: Credentials): Promise<string> {
  const res = await accountSession(creds.id).fetch(
    `${creds.serverUrl.replace(/\/+$/, '')}/remote.php/dav/principals/calendar-rooms/`,
    {
      method: 'PROPFIND',
      headers: { ...authHeaders(creds), Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
      body: `<?xml version="1.0"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:nc="http://nextcloud.com/ns">
  <d:prop><d:displayname/><c:calendar-user-address-set/><c:calendar-user-type/><nc:room-type/>
  <nc:room-seating-capacity/><nc:room-building-name/><nc:room-number/><nc:room-features/>
  <nc:room-building-address/><nc:room-building-story/><nc:room-building-room-number/></d:prop>
</d:propfind>`
    }
  )
  if (res.status === 404) return ''
  if (!res.ok && res.status !== 207) throw new Error(`HTTP ${res.status}`)
  return res.text()
}

/** The user's files changed most recently (Nextcloud Files' Recent view), newest first; raw WebDAV */
export async function davRecentFiles(creds: Credentials, userId: string, limit: number): Promise<string> {
  const since = Math.floor(Date.now() / 1000) - 60 * 86_400
  const res = await accountSession(creds.id).fetch(`${creds.serverUrl.replace(/\/+$/, '')}/remote.php/dav/`, {
    method: 'SEARCH',
    headers: { ...authHeaders(creds), 'Content-Type': 'text/xml; charset=utf-8' },
    body: `<?xml version="1.0"?>
<d:searchrequest xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns" xmlns:nc="http://nextcloud.org/ns">
  <d:basicsearch>
    <d:select><d:prop><d:getlastmodified/><d:getcontenttype/><d:getcontentlength/><oc:fileid/>
      <nc:has-preview/><oc:permissions/><d:resourcetype/></d:prop></d:select>
    <d:from><d:scope><d:href>/files/${encodeURIComponent(userId)}</d:href><d:depth>infinity</d:depth></d:scope></d:from>
    <d:where><d:and><d:not><d:is-collection/></d:not>
      <d:gt><d:prop><d:getlastmodified/></d:prop><d:literal>${since}</d:literal></d:gt></d:and></d:where>
    <d:orderby><d:order><d:prop><d:getlastmodified/></d:prop><d:descending/></d:order></d:orderby>
    <d:limit><d:nresults>${Math.min(50, Math.max(1, Math.floor(limit)))}</d:nresults></d:limit>
  </d:basicsearch>
</d:searchrequest>`
  })
  if (!res.ok && res.status !== 207) throw new Error(`HTTP ${res.status}`)
  return res.text()
}

/** Creates a task list (a calendar for to-dos only), as Nextcloud Tasks does on first use; its path */
export async function davMakeTaskList(
  creds: Credentials,
  userId: string,
  name: string,
  color = '#0082c9'
): Promise<string> {
  const home = calendarHome(creds, userId)
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error(mt('polish2.common.notAColor'))
  for (let i = 0; i < 20; i++) {
    const slug = `hubbub-tasks${i ? `-${i}` : ''}`
    const res = await accountSession(creds.id).fetch(`${home}${slug}/`, {
      method: 'MKCALENDAR',
      headers: { ...authHeaders(creds), 'Content-Type': 'application/xml; charset=utf-8' },
      body: `<?xml version="1.0"?>
<c:mkcalendar xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/">
  <d:set><d:prop>
    <d:displayname>${escapeXml(name)}</d:displayname>
    <a:calendar-color>${color}</a:calendar-color>
    <c:supported-calendar-component-set><c:comp name="VTODO"/></c:supported-calendar-component-set>
  </d:prop></d:set>
</c:mkcalendar>`
    })
    if (res.status === 201) return new URL(`${home}${slug}/`).pathname
    // The name is taken: the next one
    if (res.status !== 405) throw new Error(`HTTP ${res.status}`)
  }
  throw new Error(mt('polish2.dav.noFreeListName'))
}

/**
 * A calendar's address in the calendar home, from its name as Nextcloud Calendar makes it: lower case,
 * letters, digits and dashes only ("Team Ålö 2" → team-alo-2), "calendar" when nothing is left
 */
export function calendarSlug(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')
  return slug || 'calendar'
}

/** Creates a calendar for events, as Nextcloud Calendar's "New calendar" does; its path */
export async function davMakeCalendar(
  creds: Credentials,
  userId: string,
  name: string,
  color = '#0082c9'
): Promise<string> {
  const home = calendarHome(creds, userId)
  if (!name.trim()) throw new Error('A name is needed')
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error('Not a color')
  const base = calendarSlug(name)
  for (let i = 0; i < 20; i++) {
    const slug = `${base}${i ? `-${i}` : ''}`
    const res = await accountSession(creds.id).fetch(`${home}${slug}/`, {
      method: 'MKCALENDAR',
      headers: { ...authHeaders(creds), 'Content-Type': 'application/xml; charset=utf-8' },
      body: `<?xml version="1.0"?>
<c:mkcalendar xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/">
  <d:set><d:prop>
    <d:displayname>${escapeXml(name.trim())}</d:displayname>
    <a:calendar-color>${color}</a:calendar-color>
    <c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set>
  </d:prop></d:set>
</c:mkcalendar>`
    })
    if (res.status === 201) return new URL(`${home}${slug}/`).pathname
    // The name is taken (a calendar, or one in the trash bin): the next one
    if (res.status !== 405) throw new Error(`HTTP ${res.status}`)
  }
  throw new Error('Could not find a free name for the calendar')
}

const escapeXml = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Renames one of the user's calendars (a task list), as Nextcloud Calendar and Tasks do */
export async function davRenameCalendar(
  creds: Credentials,
  userId: string,
  href: string,
  name: string
): Promise<void> {
  if (!name.trim()) throw new Error(mt('polish2.dav.nameNeeded'))
  const res = await accountSession(creds.id).fetch(calendarUrl(creds, userId, href), {
    method: 'PROPPATCH',
    headers: { ...authHeaders(creds), 'Content-Type': 'application/xml; charset=utf-8' },
    body: `<?xml version="1.0"?>
<d:propertyupdate xmlns:d="DAV:">
  <d:set><d:prop><d:displayname>${escapeXml(name.trim())}</d:displayname></d:prop></d:set>
</d:propertyupdate>`
  })
  const status =
    res.status === 207
      ? Number(/<(?:\w+:)?status>[^<]*?(\d{3})/i.exec(await res.text())?.[1] ?? 0)
      : res.status
  if (status < 200 || status >= 300) throw new Error(`HTTP ${status || res.status}`)
}

/** Deletes one of the user's own calendars (a task list) and all that's in it (to Nextcloud's trash bin
 *  for calendars, where it can be restored for a while) */
export async function davDeleteCalendar(creds: Credentials, userId: string, href: string): Promise<void> {
  const url = calendarUrl(creds, userId, href)
  // The calendar home itself, or something that isn't a collection in it, is never deleted
  if (
    new URL(url).pathname.replace(/\/+$/, '') ===
    new URL(calendarHome(creds, userId)).pathname.replace(/\/+$/, '')
  )
    throw new Error(mt('polish2.dav.notACalendar'))
  if (url.endsWith('.ics')) throw new Error(mt('polish2.dav.notACalendar'))
  const res = await accountSession(creds.id).fetch(url.replace(/\/?$/, '/'), {
    method: 'DELETE',
    headers: authHeaders(creds)
  })
  if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`)
}

/** Who a calendar can be shared with: a person, a group or a team (circles), by its principal */
const SHARE_PRINCIPAL = /^principal:principals\/(?:users|groups|circles)\/[^/\r\n<>&"']+$/

export interface CalendarShareChange {
  /** Shared with them, or what they may do changed */
  set?: { principal: string; readOnly: boolean }[]
  /** No longer shared with them */
  remove?: string[]
}

/**
 * Shares one of the user's own calendars (a task list) with people, groups or teams, changes whether
 * they may edit it, or stops sharing it, as Nextcloud Calendar and Tasks do (CalDAV sharing, oc:share)
 */
export async function davShareCalendar(
  creds: Credentials,
  userId: string,
  href: string,
  change: CalendarShareChange
): Promise<void> {
  const url = calendarUrl(creds, userId, href)
  const check = (p: unknown): string => {
    if (typeof p !== 'string' || !SHARE_PRINCIPAL.test(p)) throw new Error(mt('polish2.dav.notSomeone'))
    return p
  }
  const set = (change.set ?? []).map(
    (s) =>
      `<o:set><d:href>${escapeXml(check(s.principal))}</d:href>${s.readOnly ? '' : '<o:read-write/>'}</o:set>`
  )
  const remove = (change.remove ?? []).map(
    (p) => `<o:remove><d:href>${escapeXml(check(p))}</d:href></o:remove>`
  )
  if (!set.length && !remove.length) return
  const res = await accountSession(creds.id).fetch(url, {
    method: 'POST',
    headers: { ...authHeaders(creds), 'Content-Type': 'application/xml; charset=utf-8' },
    body: `<?xml version="1.0"?>
<o:share xmlns:d="DAV:" xmlns:o="http://owncloud.org/ns">${set.join('')}${remove.join('')}</o:share>`
  })
  if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`)
}

/**
 * Publishes one of the user's own calendars (a task list) by a link anyone can read it with, or stops
 * that (CalDAV publishing, as Nextcloud Calendar's share link)
 */
export async function davPublishCalendar(
  creds: Credentials,
  userId: string,
  href: string,
  publish: boolean
): Promise<void> {
  const res = await accountSession(creds.id).fetch(calendarUrl(creds, userId, href), {
    method: 'POST',
    headers: { ...authHeaders(creds), 'Content-Type': 'application/xml; charset=utf-8' },
    body: `<?xml version="1.0"?>
<cs:${publish ? 'publish' : 'unpublish'}-calendar xmlns:cs="http://calendarserver.org/ns/"/>`
  })
  if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`)
}

/** The open tasks (to-dos without a completion) of one task list, or (`withDone`) all; raw CalDAV */
export async function davTasks(
  creds: Credentials,
  userId: string,
  href: string,
  withDone = false
): Promise<string> {
  const open = withDone ? '' : '<c:prop-filter name="COMPLETED"><c:is-not-defined/></c:prop-filter>'
  const res = await accountSession(creds.id).fetch(calendarUrl(creds, userId, href), {
    method: 'REPORT',
    headers: { ...authHeaders(creds), Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
    body: `<?xml version="1.0"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop><d:getetag/><c:calendar-data/></d:prop>
  <c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VTODO">${open}</c:comp-filter></c:comp-filter></c:filter>
</c:calendar-query>`
  })
  if (!res.ok && res.status !== 207) throw new Error(`HTTP ${res.status}`)
  return res.text()
}

/**
 * Adds an email address to the user's account (Nextcloud's "additional email"). Nextcloud wants the
 * password confirmed for this, which an app password doesn't do: with `password` (the user's login
 * password, typed for this one request and not kept) the request is made with it instead.
 */
export async function addAccountEmail(
  creds: Credentials,
  userId: string,
  email: string,
  password?: string
): Promise<{ ok: boolean; needsPassword: boolean; error?: string }> {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return { ok: false, needsPassword: false, error: mt('polish2.dav.invalidAddress') }
  let status: number
  let error = ''
  if (!password) {
    const res = await ocsRequest(creds, {
      accountId: creds.id,
      method: 'PUT',
      path: `/ocs/v2.php/cloud/users/${encodeURIComponent(userId)}`,
      body: { key: 'additional_mail', value: email }
    })
    if (res.ok) return { ok: true, needsPassword: false }
    status = res.status
    error = res.error || `HTTP ${res.status}`
  } else {
    // A connection of its own without cookies: with the account's session cookie, Nextcloud would
    // take the request as the app password's session and ignore the password
    const fresh = withCertificateTrust(session.fromPartition(`hubbub-confirm-${Date.now()}`))
    let res: Response
    try {
      res = await fresh.fetch(
        buildUrl(creds.serverUrl, `/ocs/v2.php/cloud/users/${encodeURIComponent(userId)}`),
        {
          method: 'PUT',
          headers: {
            ...authHeaders({ ...creds, appPassword: password }),
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ key: 'additional_mail', value: email }),
          signal: AbortSignal.timeout(30_000)
        }
      )
    } catch (err) {
      const timedOut = err instanceof Error && err.name === 'TimeoutError'
      return { ok: false, needsPassword: false, error: timedOut ? 'Nextcloud didn’t answer' : String(err) }
    } finally {
      void fresh.clearStorageData().catch(() => undefined)
    }
    if (res.ok) return { ok: true, needsPassword: false }
    status = res.status
    try {
      error = ((await res.json()) as { ocs?: { meta?: { message?: string } } }).ocs?.meta?.message || ''
    } catch {
      // Not JSON
    }
    error ||= `HTTP ${status}`
  }
  const needsPassword = /password confirmation/i.test(error)
  return { ok: false, needsPassword, error: status === 401 && password ? 'Wrong password' : error }
}

/**
 * A Nextcloud Calendar booking page's name, length and owner, from the page itself (it's public, and
 * Calendar has no API for other people's pages); null when there is no such page
 */
export async function davBookingPage(
  creds: Credentials,
  token: string
): Promise<{
  name: string
  description: string
  length: number
  userId: string
  displayName: string
} | null> {
  if (!/^[A-Za-z0-9]{4,64}$/.test(token)) throw new Error(mt('polish2.dav.notBookingPage'))
  const res = await accountSession(creds.id).fetch(
    buildUrl(creds.serverUrl, `/index.php/apps/calendar/appointment/${token}`),
    { headers: { ...authHeaders(creds), Accept: 'text/html' } }
  )
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const html = await res.text()
  const state = <T>(key: string): Partial<T> => {
    const value = new RegExp(`id="initial-state-calendar-${key}"\\s+value="([A-Za-z0-9+/=]*)"`).exec(
      html
    )?.[1]
    try {
      return value ? (JSON.parse(Buffer.from(value, 'base64').toString('utf8')) as Partial<T>) : {}
    } catch {
      return {}
    }
  }
  const config = state<{ name: string; description: string; length: number; userId: string }>('config')
  const user = state<{ uid: string; displayName: string }>('userInfo')
  if (typeof config.name !== 'string') return null
  return {
    name: config.name,
    description: typeof config.description === 'string' ? config.description : '',
    length: Number(config.length) || 0,
    userId: String(user.uid ?? config.userId ?? ''),
    displayName: String(user.displayName ?? '')
  }
}

/** Sets an uploaded picture (PNG or JPEG) as a conversation's picture; Talk's multipart upload */
export async function roomAvatarUpload(
  creds: Credentials,
  token: string,
  data: Uint8Array,
  type: string
): Promise<OcsResponse> {
  if (!/^[a-z0-9]{4,30}$/i.test(token)) throw new Error(mt('polish2.dav.notConversation'))
  if (type !== 'image/png' && type !== 'image/jpeg') throw new Error(mt('polish2.dav.pictureKinds'))
  if (data.byteLength > 10 * 1024 * 1024) throw new Error(mt('polish2.dav.pictureTooBig'))
  const form = new FormData()
  form.append('file', new Blob([data], { type }), type === 'image/png' ? 'avatar.png' : 'avatar.jpg')
  const res = await accountSession(creds.id).fetch(
    buildUrl(creds.serverUrl, `/ocs/v2.php/apps/spreed/api/v1/room/${token}/avatar`),
    { method: 'POST', headers: authHeaders(creds), body: form, signal: AbortSignal.timeout(60_000) }
  )
  const json = (await res.json().catch(() => null)) as {
    ocs?: { data?: { message?: string } | unknown; meta?: { message?: string } }
  } | null
  const out = json?.ocs?.data ?? null
  const message = (out as { message?: string } | null)?.message || json?.ocs?.meta?.message
  return res.ok
    ? { ok: true, status: res.status, data: out, headers: {} }
    : { ok: false, status: res.status, data: out, headers: {}, error: message || `HTTP ${res.status}` }
}

/**
 * Uploads a calendar invitation (.ics) to Nextcloud Mail as an attachment for a message to send;
 * resolves with the attachment's id. Only invitations: Mail sends it with the type given here.
 */
export async function mailInvitationAttachment(creds: Credentials, ics: string): Promise<number> {
  if (!/^BEGIN:VCALENDAR\r?\n/.test(ics) || !/\r?\nMETHOD:REQUEST\r?\n/.test(ics)) {
    throw new Error(mt('polish2.dav.notInvitation'))
  }
  if (ics.length > 1024 * 1024) throw new Error(mt('polish2.dav.invitationTooBig'))
  const form = new FormData()
  form.append(
    'attachment',
    new Blob([ics], { type: 'text/calendar; method=REQUEST; charset=utf-8' }),
    'invite.ics'
  )
  const res = await accountSession(creds.id).fetch(
    buildUrl(creds.serverUrl, '/index.php/apps/mail/api/attachments'),
    { method: 'POST', headers: authHeaders(creds), body: form, signal: AbortSignal.timeout(60_000) }
  )
  const json = (await res.json().catch(() => null)) as { id?: unknown; message?: string } | null
  if (!res.ok || typeof json?.id !== 'number') {
    throw new Error(json?.message || mt('polish2.dav.invitationNotAttached', { status: res.status }))
  }
  return json.id
}

/** A whole calendar as one iCalendar file (Nextcloud's ?export), as text */
export async function davExportCalendar(creds: Credentials, userId: string, href: string): Promise<string> {
  const url = calendarUrl(creds, userId, href)
  const res = await accountSession(creds.id).fetch(`${url.replace(/\/?$/, '/')}?export`, {
    headers: { ...authHeaders(creds), Accept: 'text/calendar', 'Cache-Control': 'no-cache' }
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.text()
}
