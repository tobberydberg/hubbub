import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Everything here talks to a fake server: each account's session is a stand-in whose fetch answers what
// the test says, and Electron's net.request (uploads) is a stand-in the test drives by hand.

type Init = RequestInit & { timeoutMs?: number; idleMs?: number }
interface Sent {
  partition: string
  url: string
  init: Init
}

/** What the fake server answers; by default an empty OCS answer */
const serve = vi.fn<(url: string, init: Init) => Promise<Response>>()
const sent: Sent[] = []

interface FakeSession {
  partition: string
  fetch: (url: string, init?: Init) => Promise<Response>
  setCertificateVerifyProc: () => void
  clearStorageData: ReturnType<typeof vi.fn<() => Promise<void>>>
}
const sessions = new Map<string, FakeSession>()
function sessionFor(partition: string): FakeSession {
  let s = sessions.get(partition)
  if (!s) {
    const own: FakeSession = {
      partition,
      fetch: (url, init = {}) => {
        sent.push({ partition, url, init })
        return serve(url, init)
      },
      setCertificateVerifyProc: () => undefined,
      clearStorageData: vi.fn(() => Promise.resolve())
    }
    s = own
    sessions.set(partition, s)
  }
  return s
}

/** One of Electron's net.request, driven by the test */
class FakeUpload extends EventEmitter {
  headers: Record<string, string> = {}
  progress = { active: false, started: false, current: 0, total: 0 }
  aborted = false
  body: Buffer | undefined
  constructor(readonly opts: { method: string; url: string; session: FakeSession; redirect: string }) {
    super()
  }
  setHeader(k: string, v: string): void {
    this.headers[k] = v
  }
  getUploadProgress(): typeof this.progress {
    return this.progress
  }
  abort(): void {
    this.aborted = true
  }
  end(body: Buffer): void {
    this.body = body
  }
  /** The server answers with this status */
  answer(statusCode: number, headers?: Record<string, string | string[]>): void {
    const res = Object.assign(new EventEmitter(), { statusCode, headers })
    this.emit('response', res)
    res.emit('data', Buffer.from('x'))
    res.emit('end')
  }
}
const uploads: FakeUpload[] = []

const appEvents = new EventEmitter()
vi.mock('electron', () => ({
  app: {
    getVersion: () => '1.2.3',
    on: (event: string, fn: (...args: unknown[]) => void) => appEvents.on(event, fn),
    whenReady: () => Promise.resolve()
  },
  session: {
    fromPartition: (p: string) => sessionFor(p),
    get defaultSession() {
      return sessionFor('default')
    }
  },
  net: {
    request: (opts: FakeUpload['opts']) => {
      const req = new FakeUpload(opts)
      uploads.push(req)
      return req
    }
  }
}))
vi.mock('./certificates', () => ({ withCertificateTrust: <T>(s: T) => s }))

const http = await import('./http')
const {
  abortRequest,
  accountSession,
  addAccountEmail,
  authHeaders,
  buildUrl,
  davAddressBooks,
  davBookingPage,
  calendarSlug,
  davCalendarColor,
  davCalendars,
  davCard,
  davContacts,
  davDeleteCalendar,
  davEvents,
  davExportCalendar,
  davFindByUid,
  davFolder,
  davFreeBusy,
  davMakeCalendar,
  davMakeTaskList,
  davMkcol,
  davObject,
  davTrashed,
  davPrincipalAddresses,
  davPublishCalendar,
  davRecentFiles,
  davRenameCalendar,
  davRooms,
  davShareCalendar,
  davTasks,
  CONTACTS_TIMEOUT,
  davUpload,
  uploadedFileId,
  installRequestTimeouts,
  mailInvitationAttachment,
  ocsRequest,
  roomAvatarUpload,
  userAgent
} = http

const SERVER = 'https://cloud.example.com/nextcloud'
const ORIGIN = 'https://cloud.example.com'
const creds = { id: 'acc-1', serverUrl: `${SERVER}/`, loginName: 'anna', appPassword: 'app-secret-1' }
const basic = `Basic ${Buffer.from('anna:app-secret-1').toString('base64')}`

const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Promise<Response> =>
  Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json', ...headers }
    })
  )
const text = (body: string, status = 200, headers: Record<string, string> = {}): Promise<Response> =>
  Promise.resolve(new Response(status === 204 ? null : body, { status, headers }))
/** A server that never answers, until the request is aborted */
const silent = (_url: string, init: Init): Promise<Response> =>
  new Promise((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
  })

const headersOf = (s: Sent): Record<string, string> => s.init.headers as Record<string, string>
const last = (): Sent => sent[sent.length - 1]

beforeEach(() => {
  sent.length = 0
  uploads.length = 0
  serve.mockReset()
  serve.mockImplementation(() => json({ ocs: { meta: { status: 'ok' }, data: [] } }))
})
afterEach(() => void vi.useRealTimers())

describe('a request address on the account’s server', () => {
  it('joins the server’s address and the path, with or without slashes at the end', () => {
    expect(buildUrl(`${SERVER}//`, '/ocs/v2.php/cloud/user')).toBe(`${SERVER}/ocs/v2.php/cloud/user`)
    expect(buildUrl(ORIGIN, '/status.php')).toBe(`${ORIGIN}/status.php`)
  })

  it('puts the query in, leaving out what has no value', () => {
    const url = new URL(
      buildUrl(SERVER, '/ocs/v2.php/apps/spreed/api/v4/room', {
        includeStatus: true,
        noStatusUpdate: false,
        limit: 50,
        search: 'a&b=c #d',
        skip: undefined,
        none: null
      })
    )
    expect(url.searchParams.get('includeStatus')).toBe('1')
    expect(url.searchParams.get('noStatusUpdate')).toBe('0')
    expect(url.searchParams.get('limit')).toBe('50')
    // One value, however it's written: it can't add parameters of its own
    expect(url.searchParams.get('search')).toBe('a&b=c #d')
    expect([...url.searchParams.keys()]).toEqual(['includeStatus', 'noStatusUpdate', 'limit', 'search'])
  })

  it('sends a list as key[] once for each value', () => {
    const url = new URL(buildUrl(SERVER, '/x', { ids: [1, 'two'] }))
    expect(url.searchParams.getAll('ids[]')).toEqual(['1', 'two'])
  })

  it('refuses a path that isn’t one on the server', () => {
    for (const path of [
      'ocs/v2.php',
      'https://evil.example/steal',
      '/x?next=https://evil.example',
      '/ocs/../../admin',
      '/..'
    ]) {
      expect(() => buildUrl(SERVER, path), path).toThrow(/Invalid request path/)
    }
  })

  it('refuses climbing out of the server’s folder written with escaped dots', () => {
    // The address parser takes %2e%2e for "..", so this would leave /nextcloud for the host's root
    for (const path of ['/%2e%2e/admin', '/%2E%2E/admin', '/ocs/.%2e/x', '/ocs/%2e./x']) {
      expect(() => buildUrl(SERVER, path), path).toThrow(/Invalid request path/)
    }
  })

  it('never ends up on another host, however the path is written', () => {
    for (const path of ['//evil.example/x', '/\\evil.example/x', '/@evil.example/x', '/:@evil.example']) {
      expect(new URL(buildUrl(SERVER, path)).origin, path).toBe(ORIGIN)
    }
  })
})

describe('the account’s login on a request', () => {
  it('is the login name and app password as Basic auth, with the OCS and JSON headers', () => {
    const headers = authHeaders(creds)
    expect(headers.Authorization).toBe(basic)
    expect(headers['OCS-APIRequest']).toBe('true')
    expect(headers.Accept).toBe('application/json')
    expect(headers['User-Agent']).toBe(userAgent())
    expect(userAgent()).toMatch(/^Hubbub\/1\.2\.3 \(.+\)$/)
  })

  it('keeps letters outside ASCII in the password as UTF-8', () => {
    const { Authorization } = authHeaders({ ...creds, loginName: 'åsa', appPassword: 'lösen€' })
    const decoded = Buffer.from(Authorization.replace(/^Basic /, ''), 'base64').toString('utf8')
    expect(decoded).toBe('åsa:lösen€')
  })

  it('goes out on a session of the account’s own, so cookies aren’t shared with another account', () => {
    expect((accountSession('acc-1') as unknown as FakeSession).partition).toBe('hubbub-account-acc-1')
    expect(accountSession('acc-2')).not.toBe(accountSession('acc-1'))
  })
})

describe('an OCS request', () => {
  const req = { accountId: 'acc-1', method: 'GET' as const, path: '/ocs/v2.php/cloud/user' }

  it('goes to the account’s server on its own session, with its login', async () => {
    await ocsRequest(creds, { ...req, query: { format: 'json' } })
    expect(sent).toHaveLength(1)
    expect(last().partition).toBe('hubbub-account-acc-1')
    expect(last().url).toBe(`${SERVER}/ocs/v2.php/cloud/user?format=json`)
    expect(last().init.method).toBe('GET')
    expect(headersOf(last()).Authorization).toBe(basic)
    expect(headersOf(last())['OCS-APIRequest']).toBe('true')
    expect(headersOf(last())['Content-Type']).toBeUndefined()
    expect(last().init.body).toBeUndefined()
  })

  it('never sends the login anywhere but the account’s server', async () => {
    const res = await ocsRequest(creds, { ...req, path: 'https://evil.example/collect' })
    expect(sent).toHaveLength(0)
    expect(res).toMatchObject({ ok: false, status: 0 })
    expect(res.error).toMatch(/Invalid request path/)
  })

  it('sends a body as JSON', async () => {
    await ocsRequest(creds, { ...req, method: 'POST', body: { message: 'Hej', silent: true } })
    expect(headersOf(last())['Content-Type']).toBe('application/json')
    expect(JSON.parse(last().init.body as string)).toEqual({ message: 'Hej', silent: true })
  })

  it('carries the ETags it is given', async () => {
    await ocsRequest(creds, { ...req, ifNoneMatch: '"a"', ifMatch: '"b"' })
    expect(headersOf(last())['If-None-Match']).toBe('"a"')
    expect(headersOf(last())['If-Match']).toBe('"b"')
  })

  it('keeps its own time limit instead of the session’s', async () => {
    await ocsRequest(creds, req)
    expect(last().init).toMatchObject({ timeoutMs: 0, idleMs: 0 })
    expect(last().init.signal).toBeInstanceOf(AbortSignal)
  })

  it('unwraps the OCS envelope', async () => {
    serve.mockImplementationOnce(() => json({ ocs: { meta: { status: 'ok' }, data: { id: 'anna' } } }))
    expect(await ocsRequest(creds, req)).toEqual({ ok: true, status: 200, data: { id: 'anna' }, headers: {} })
  })

  it('hands on JSON without an envelope as it is, and an empty answer as nothing', async () => {
    serve.mockImplementationOnce(() => json({ version: '30.0.1' }))
    expect((await ocsRequest(creds, req)).data).toEqual({ version: '30.0.1' })
    serve.mockImplementationOnce(() => text('', 201))
    expect(await ocsRequest(creds, req)).toMatchObject({ ok: true, status: 201, data: null })
  })

  it('dot segments are gone once an address is parsed, so a path is checked as it will be sent', () => {
    // Why the DAV checks compare the parsed path with the home only (see davContacts, davCard, calendarUrl)
    const home = new URL(`${SERVER}/remote.php/dav/calendars/anna/`)
    for (const href of [
      '../bob/',
      '%2e%2e/bob/',
      '%2E%2E/bob/',
      'work/../../bob/',
      '/x/../nextcloud/remote.php/'
    ])
      expect(new URL(href, home).pathname, href).not.toMatch(/\/\.\.?\/|%2e/i)
  })

  it('passes on only the headers the window needs, never cookies or login challenges', async () => {
    serve.mockImplementationOnce(() =>
      json({ ocs: { data: [] } }, 200, {
        'X-Chat-Last-Given': '42',
        'X-Chat-Last-Common-Read': '40',
        'X-Nextcloud-Talk-Hash': 'abc',
        'X-Powered-By': 'PHP',
        'X-Request-Id': 'r1',
        ETag: '"e1"',
        'Retry-After': '30',
        'Set-Cookie': 'nc_session=secret; Path=/',
        'WWW-Authenticate': 'Basic realm="Nextcloud"',
        Location: 'https://evil.example/',
        'Content-Security-Policy': "default-src 'none'"
      })
    )
    const { headers } = await ocsRequest(creds, req)
    expect(headers).toEqual({
      'x-chat-last-given': '42',
      'x-chat-last-common-read': '40',
      etag: '"e1"',
      'retry-after': '30'
    })
  })

  it('says nothing changed on 304, with the headers', async () => {
    serve.mockImplementationOnce(() =>
      Promise.resolve(new Response(null, { status: 304, headers: { ETag: '"same"' } }))
    )
    expect(await ocsRequest(creds, { ...req, ifNoneMatch: '"same"' })).toEqual({
      ok: true,
      status: 304,
      data: null,
      headers: { etag: '"same"' }
    })
  })

  it('says “unauthorized” for 401, whatever the server says with it', async () => {
    serve.mockImplementationOnce(() =>
      json({ ocs: { meta: { status: 'failure', message: 'Current user is not logged in' }, data: [] } }, 401)
    )
    expect(await ocsRequest(creds, req)).toMatchObject({ ok: false, status: 401, error: 'unauthorized' })
  })

  it('gives the server’s own message for a failure, else its error, else the status', async () => {
    serve.mockImplementationOnce(() =>
      json({ ocs: { meta: { status: 'failure', message: 'Room not found' }, data: [] } }, 404)
    )
    expect((await ocsRequest(creds, req)).error).toBe('Room not found')
    serve.mockImplementationOnce(() => json({ ocs: { meta: {}, data: { error: 'message' } } }, 400))
    expect(await ocsRequest(creds, req)).toMatchObject({ error: 'message', data: { error: 'message' } })
    serve.mockImplementationOnce(() => json({ error: 'quota' }, 507))
    expect((await ocsRequest(creds, req)).error).toBe('quota')
    serve.mockImplementationOnce(() => json({ ocs: { meta: {}, data: [] } }, 403))
    expect((await ocsRequest(creds, req)).error).toBe('HTTP 403')
  })

  it('copes with an HTML error page from a proxy', async () => {
    serve.mockImplementationOnce(() => text('<html><body>Bad Gateway</body></html>', 502))
    expect(await ocsRequest(creds, req)).toEqual({
      ok: false,
      status: 502,
      data: null,
      headers: {},
      error: 'HTTP 502'
    })
  })

  it('says what went wrong when the server can’t be reached', async () => {
    serve.mockImplementationOnce(() => Promise.reject(new TypeError('net::ERR_NAME_NOT_RESOLVED')))
    expect(await ocsRequest(creds, req)).toEqual({
      ok: false,
      status: 0,
      data: null,
      headers: {},
      error: 'net::ERR_NAME_NOT_RESOLVED'
    })
  })

  it('can be stopped by its request id', async () => {
    serve.mockImplementationOnce(silent)
    const pending = ocsRequest(creds, { ...req, requestId: 'poll-1' })
    await Promise.resolve()
    abortRequest('poll-1')
    expect(await pending).toMatchObject({ ok: false, status: 0, error: 'aborted' })
    // Forgotten once it's over: stopping it again does nothing
    expect(() => abortRequest('poll-1')).not.toThrow()
    await ocsRequest(creds, { ...req, requestId: 'poll-1' })
    abortRequest('unknown')
  })

  it('stopping one request leaves the others alone', async () => {
    serve.mockImplementation(silent)
    const one = ocsRequest(creds, { ...req, requestId: 'one' })
    const two = ocsRequest(creds, { ...req, requestId: 'two' })
    await Promise.resolve()
    abortRequest('one')
    expect((await one).error).toBe('aborted')
    const state = await Promise.race([two.then(() => 'done'), Promise.resolve('pending')])
    expect(state).toBe('pending')
    abortRequest('two')
    await two
  })

  it('gives up after 30 seconds, or the time it asks for', async () => {
    vi.useFakeTimers()
    serve.mockImplementation(silent)
    const normal = ocsRequest(creds, req)
    const longPoll = ocsRequest(creds, { ...req, timeoutMs: 60_000 })
    await vi.advanceTimersByTimeAsync(30_000)
    expect((await normal).error).toBe('aborted')
    const state = await Promise.race([longPoll.then(() => 'done'), Promise.resolve('pending')])
    expect(state).toBe('pending')
    await vi.advanceTimersByTimeAsync(30_000)
    expect((await longPoll).error).toBe('aborted')
  })

  it('leaves no timer behind once answered', async () => {
    vi.useFakeTimers()
    await ocsRequest(creds, req)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('the time limit on every request', () => {
  it('is put on every session, once, and on the plain fetch', async () => {
    const plain = globalThis.fetch
    try {
      appEvents.removeAllListeners()
      const def = sessionFor('default')
      const defOwn = def.fetch
      installRequestTimeouts()
      expect(globalThis.fetch).not.toBe(plain)
      // The default session (net.fetch's) once the app is ready
      await Promise.resolve()
      expect(def.fetch).not.toBe(defOwn)
      const other = sessionFor('hubbub-account-new')
      const own = other.fetch
      appEvents.emit('session-created', other)
      const wrapped = other.fetch
      expect(wrapped).not.toBe(own)
      // Made again: not wrapped twice
      appEvents.emit('session-created', other)
      expect(other.fetch).toBe(wrapped)
      // The wrapped fetch still reaches the server
      await other.fetch(`${ORIGIN}/status.php`)
      expect(last().url).toBe(`${ORIGIN}/status.php`)
    } finally {
      globalThis.fetch = plain
      appEvents.removeAllListeners()
      sessions.delete('hubbub-account-new')
      sessions.delete('default')
    }
  })
})

describe('uploading a file', () => {
  const data = new TextEncoder().encode('hello').buffer as ArrayBuffer

  it('puts it in the user’s own files on the account’s server, never overwriting and never redirected', async () => {
    const done = davUpload(creds, 'anna b', '/Talk/my file #1?.txt', data)
    const up = uploads[0]
    expect(up.opts.method).toBe('PUT')
    expect(up.opts.url).toBe(`${SERVER}/remote.php/dav/files/anna%20b/Talk/my%20file%20%231%3F.txt`)
    expect(up.opts.session.partition).toBe('hubbub-account-acc-1')
    expect(up.opts.redirect).toBe('error')
    expect(up.headers.Authorization).toBe(basic)
    expect(up.headers['If-None-Match']).toBe('*')
    expect(up.headers['Content-Type']).toBe('application/octet-stream')
    expect(up.body?.toString()).toBe('hello')
    up.answer(201)
    expect(await done).toEqual({ ok: true, status: 201, error: undefined })
  })

  it('refuses a path that climbs out of the user’s files, sending nothing', async () => {
    for (const path of ['Talk/../../other/x.txt', '../x.txt', 'Talk/./x.txt']) {
      expect(await davUpload(creds, 'anna', path, data)).toEqual({
        ok: false,
        status: 0,
        error: 'Invalid path'
      })
    }
    expect(uploads).toHaveLength(0)
  })

  it('says what kind of file it is when told', async () => {
    const done = davUpload(creds, 'anna', 'a.png', data, 'image/png')
    expect(uploads[0].headers['Content-Type']).toBe('image/png')
    uploads[0].answer(201)
    await done
  })

  it('replaces a file only when it is still the version given, and tells the version it is now', async () => {
    const done = davUpload(creds, 'anna', 'Deck.pptx', data, undefined, { ifMatch: '"v1"' })
    expect(uploads[0].headers['If-Match']).toBe('"v1"')
    expect(uploads[0].headers['If-None-Match']).toBeUndefined()
    uploads[0].answer(204, { 'oc-etag': 'W/"v2"', etag: '"other"' })
    expect(await done).toEqual({ ok: true, status: 204, etag: '"v2"' })
    // Without Nextcloud's own header, the plain one; a refusal has none
    const plain = davUpload(creds, 'anna', 'Deck.pptx', data, undefined, { ifMatch: '"v2"' })
    uploads[1].answer(201, { etag: ['"v3"'] })
    expect((await plain).etag).toBe('"v3"')
    const refused = davUpload(creds, 'anna', 'Deck.pptx', data, undefined, { ifMatch: '"v1"' })
    uploads[2].answer(412, { etag: '"v3"' })
    expect((await refused).etag).toBeUndefined()
  })

  it('sends names in the form the server keeps them in, and tells the new file’s id', async () => {
    // "Skärmavbild höst.png" as macOS names it: each å, ä, ö a letter and its dots (NFD)
    const done = davUpload(creds, 'anna', '/Assistant/Ska\u0308rmavbild ho\u0308st.png', data)
    expect(uploads[0].opts.url).toBe(
      `${SERVER}/remote.php/dav/files/anna/Assistant/Sk%C3%A4rmavbild%20h%C3%B6st.png`
    )
    uploads[0].answer(201, { 'oc-fileid': '00001326oc0patkrxj9m', 'oc-etag': '"v1"' })
    expect(await done).toEqual({ ok: true, status: 201, error: undefined, etag: '"v1"', fileId: '1326' })
  })

  it('reads the file id only from Nextcloud’s own form of it', () => {
    expect(uploadedFileId('00000042ocabc')).toBe('42')
    expect(uploadedFileId(' 1326ocX ')).toBe('1326')
    expect(uploadedFileId('abc')).toBeUndefined()
    expect(uploadedFileId(undefined)).toBeUndefined()
  })

  it('reports the server’s refusal with its status', async () => {
    const done = davUpload(creds, 'anna', 'taken.txt', data)
    uploads[0].answer(412)
    expect(await done).toEqual({ ok: false, status: 412, error: 'Upload failed (HTTP 412)' })
  })

  it('reports how far it is while it goes, and all of it once answered', async () => {
    vi.useFakeTimers()
    const progress = vi.fn()
    const done = davUpload(creds, 'anna', 'big.bin', data, undefined, { onProgress: progress })
    const up = uploads[0]
    await vi.advanceTimersByTimeAsync(150)
    // Not started yet: nothing to say
    expect(progress).not.toHaveBeenCalled()
    up.progress = { active: true, started: true, current: 2, total: 0 }
    await vi.advanceTimersByTimeAsync(150)
    // No total from Electron: the file's size
    expect(progress).toHaveBeenLastCalledWith(2, 5)
    up.answer(201)
    expect(progress).toHaveBeenLastCalledWith(5, 5)
    await done
    expect(vi.getTimerCount()).toBe(0)
  })

  it('gives up when nothing has moved for two minutes', async () => {
    vi.useFakeTimers()
    const done = davUpload(creds, 'anna', 'stuck.bin', data)
    const up = uploads[0]
    up.progress = { active: true, started: true, current: 1, total: 5 }
    await vi.advanceTimersByTimeAsync(119_000)
    expect(up.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(up.aborted).toBe(true)
    expect(await done).toEqual({ ok: false, status: 0, error: 'The server stopped answering' })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps going as long as it moves', async () => {
    vi.useFakeTimers()
    const done = davUpload(creds, 'anna', 'slow.bin', data)
    const up = uploads[0]
    for (let i = 1; i <= 5; i++) {
      up.progress = { active: true, started: true, current: i, total: 5 }
      await vi.advanceTimersByTimeAsync(100_000)
    }
    expect(up.aborted).toBe(false)
    up.answer(201)
    expect((await done).ok).toBe(true)
  })

  it('isn’t started when it’s cancelled already', async () => {
    const controller = new AbortController()
    controller.abort()
    expect(await davUpload(creds, 'anna', 'a.txt', data, undefined, { signal: controller.signal })).toEqual({
      ok: false,
      status: 0,
      cancelled: true,
      error: 'Cancelled'
    })
    expect(uploads).toHaveLength(0)
  })

  it('stops when cancelled on the way, and a late answer changes nothing', async () => {
    const controller = new AbortController()
    const done = davUpload(creds, 'anna', 'a.txt', data, undefined, { signal: controller.signal })
    controller.abort()
    expect(uploads[0].aborted).toBe(true)
    uploads[0].answer(201)
    expect(await done).toEqual({ ok: false, status: 0, cancelled: true, error: 'Cancelled' })
  })

  it('says why when the connection fails', async () => {
    const done = davUpload(creds, 'anna', 'a.txt', data)
    uploads[0].emit('error', new Error('net::ERR_CONNECTION_RESET'))
    expect(await done).toEqual({ ok: false, status: 0, error: 'net::ERR_CONNECTION_RESET' })
  })

  it('says why when the answer breaks off', async () => {
    const done = davUpload(creds, 'anna', 'a.txt', data)
    const res = Object.assign(new EventEmitter(), { statusCode: 201 })
    uploads[0].emit('response', res)
    res.emit('error', new Error('aborted'))
    expect(await done).toEqual({ ok: false, status: 201, error: 'aborted' })
  })
})

describe('making a folder', () => {
  it('makes each level in turn, in the user’s own files', async () => {
    await davMkcol(creds, 'anna', '/Talk/Ä b/')
    expect(sent.map((s) => [s.init.method, s.url])).toEqual([
      ['MKCOL', `${SERVER}/remote.php/dav/files/anna/Talk`],
      ['MKCOL', `${SERVER}/remote.php/dav/files/anna/Talk/%C3%84%20b`]
    ])
    expect(headersOf(sent[0]).Authorization).toBe(basic)
  })

  it('refuses a path that climbs out of the user’s files, sending nothing', async () => {
    await expect(davMkcol(creds, 'anna', 'Talk/../../other')).rejects.toThrow('Invalid path')
    expect(sent).toHaveLength(0)
  })

  it('goes on when a level is there already or can’t be reached', async () => {
    serve.mockImplementationOnce(() => Promise.reject(new Error('offline')))
    await expect(davMkcol(creds, 'anna', 'a/b')).resolves.toBeUndefined()
    expect(sent).toHaveLength(2)
  })
})

describe('reading the user’s files', () => {
  it('lists a folder with one PROPFIND', async () => {
    serve.mockImplementationOnce(() => text('<d:multistatus/>', 207))
    expect(await davFolder(creds, 'anna', '/Photos/2026')).toBe('<d:multistatus/>')
    expect(last().url).toBe(`${SERVER}/remote.php/dav/files/anna/Photos/2026/`)
    expect(last().init.method).toBe('PROPFIND')
    expect(headersOf(last()).Depth).toBe('1')
    expect(last().init.body).toContain('<oc:fileid/>')
  })

  it('lists the top folder', async () => {
    serve.mockImplementationOnce(() => text('', 207))
    await davFolder(creds, 'anna', '/')
    expect(last().url).toBe(`${SERVER}/remote.php/dav/files/anna/`)
  })

  it('refuses a path that climbs out of the user’s files', async () => {
    await expect(davFolder(creds, 'anna', '/../bob')).rejects.toThrow('Invalid path')
    await expect(davFolder(creds, 'anna', 'a/./b')).rejects.toThrow('Invalid path')
    expect(sent).toHaveLength(0)
  })

  it('fails with the status when the server says no', async () => {
    serve.mockImplementationOnce(() => text('', 404))
    await expect(davFolder(creds, 'anna', '/gone')).rejects.toThrow('HTTP 404')
  })

  it('finds the files changed lately, at most 50 and at least one', async () => {
    serve.mockImplementation(() => text('<ok/>', 207))
    await davRecentFiles(creds, 'anna', 500)
    expect(last().init.method).toBe('SEARCH')
    expect(last().url).toBe(`${SERVER}/remote.php/dav/`)
    expect(last().init.body).toContain('<d:nresults>50</d:nresults>')
    expect(last().init.body).toContain('<d:href>/files/anna</d:href>')
    await davRecentFiles(creds, 'anna', 0)
    expect(last().init.body).toContain('<d:nresults>1</d:nresults>')
    serve.mockImplementationOnce(() => text('', 500))
    await expect(davRecentFiles(creds, 'anna', 5)).rejects.toThrow('HTTP 500')
  })
})

describe('contacts', () => {
  const home = `${SERVER}/remote.php/dav/addressbooks/users/anna/`

  it('lists the address books', async () => {
    serve.mockImplementationOnce(() => text('<books/>', 207))
    expect(await davAddressBooks(creds, 'anna')).toBe('<books/>')
    expect(last().url).toBe(home)
    serve.mockImplementationOnce(() => text('', 401))
    await expect(davAddressBooks(creds, 'anna')).rejects.toThrow('HTTP 401')
  })

  it('reads one of the user’s address books by its path there', async () => {
    serve.mockImplementationOnce(() => text('<cards/>', 207))
    expect(
      await davContacts(creds, 'anna', '/nextcloud/remote.php/dav/addressbooks/users/anna/contacts/')
    ).toBe('<cards/>')
    expect(last().url).toBe(`${home}contacts/`)
    expect(last().init.method).toBe('REPORT')
    expect(last().init.body).not.toContain('card:filter')
    // A whole book may take the server a while to make: longer than the usual limit to start
    expect((last().init as { timeoutMs?: number }).timeoutMs).toBe(CONTACTS_TIMEOUT)
  })

  it('asks for the fields a list needs, without pictures, when only listing', async () => {
    serve.mockImplementationOnce(() => text('', 207))
    await davContacts(creds, 'anna', 'z-server-generated--system/', undefined, true)
    const body = String(last().init.body)
    for (const f of ['UID', 'FN', 'EMAIL', 'ORG']) expect(body).toContain(`<card:prop name="${f}"/>`)
    expect(body).not.toContain('PHOTO')
    expect(body).not.toContain('<card:address-data/>')
    expect(body).not.toContain('card:filter')
  })

  it('looks for one card by UID, escaped in the query', async () => {
    serve.mockImplementationOnce(() => text('', 207))
    await davContacts(creds, 'anna', 'z-server-generated--system/', 'a"b<c>&\'')
    expect(last().url).toBe(`${home}z-server-generated--system/`)
    expect(last().init.body).toContain(
      '<card:text-match match-type="equals">a&#34;b&#60;c&#62;&#38;&#39;</card:text-match>'
    )
    expect((last().init as { timeoutMs?: number }).timeoutMs).toBeUndefined()
  })

  it('refuses an address book that isn’t the user’s, before anything is sent', async () => {
    for (const href of [
      'https://evil.example/remote.php/dav/addressbooks/users/anna/contacts/',
      '//evil.example/remote.php/dav/addressbooks/users/anna/contacts/',
      '/nextcloud/remote.php/dav/addressbooks/users/bob/contacts/',
      '/nextcloud/remote.php/dav/addressbooks/users/anna-evil/contacts/',
      '/nextcloud/remote.php/dav/addressbooks/users/anna/../bob/contacts/',
      '/nextcloud/remote.php/dav/addressbooks/users/anna/%2E%2e/bob/contacts/',
      'contacts/../../../../files/anna/',
      '../../files/anna/'
    ]) {
      await expect(davContacts(creds, 'anna', href), href).rejects.toThrow('Not one of your address books')
    }
    expect(sent).toHaveLength(0)
  })

  it('writes a new card only if there isn’t one by that name, and a changed one only over what was read', async () => {
    serve.mockImplementation(() => text('', 201, { ETag: 'W/"v2-gzip"' }))
    expect(
      await davCard(creds, 'anna', { method: 'PUT', href: 'contacts/new.vcf', body: 'BEGIN:VCARD' })
    ).toEqual({
      status: 201,
      etag: '"v2"'
    })
    expect(headersOf(last())['If-None-Match']).toBe('*')
    expect(headersOf(last())['If-Match']).toBeUndefined()
    expect(headersOf(last())['Content-Type']).toBe('text/vcard; charset=utf-8')
    expect(last().init.body).toBe('BEGIN:VCARD')
    await davCard(creds, 'anna', { method: 'PUT', href: 'contacts/old.vcf', body: 'x', etag: '"v1"' })
    expect(headersOf(last())['If-Match']).toBe('"v1"')
    expect(headersOf(last())['If-None-Match']).toBeUndefined()
  })

  it('deletes a card, only as it was read when it knows how that was', async () => {
    serve.mockImplementation(() => text('', 204))
    await davCard(creds, 'anna', { method: 'DELETE', href: 'contacts/a.vcf', etag: '"v1"' })
    expect(last().init.method).toBe('DELETE')
    expect(headersOf(last())['If-Match']).toBe('"v1"')
    expect(await davCard(creds, 'anna', { method: 'DELETE', href: 'contacts/b.vcf' })).toEqual({
      status: 204,
      etag: null
    })
    expect(headersOf(last())['If-Match']).toBeUndefined()
  })

  it('refuses to write anything but a card in the user’s address books', async () => {
    for (const href of [
      'contacts/',
      'contacts/a.ics',
      '/nextcloud/remote.php/dav/addressbooks/users/bob/contacts/a.vcf',
      '/nextcloud/remote.php/dav/addressbooks/users/anna/../bob/contacts/a.vcf',
      'contacts/%2e%2e/%2e%2e/%2e%2e/bob/contacts/a.vcf',
      'https://evil.example/remote.php/dav/addressbooks/users/anna/contacts/a.vcf'
    ]) {
      await expect(davCard(creds, 'anna', { method: 'DELETE', href }), href).rejects.toThrow(
        'Not a contact in your address books'
      )
    }
    expect(sent).toHaveLength(0)
  })
})

describe('calendars', () => {
  const home = `${SERVER}/remote.php/dav/calendars/anna/`
  const cal = '/nextcloud/remote.php/dav/calendars/anna/work/'
  const outside = [
    'https://evil.example/remote.php/dav/calendars/anna/work/',
    '//evil.example/nextcloud/remote.php/dav/calendars/anna/work/',
    '/nextcloud/remote.php/dav/calendars/bob/work/',
    '/nextcloud/remote.php/dav/calendars/anna/../bob/work/',
    '/nextcloud/remote.php/dav/calendars/anna/%2e%2e/bob/work/',
    '/remote.php/dav/calendars/anna/work/'
  ]

  it('lists them', async () => {
    serve.mockImplementationOnce(() => text('<cals/>', 207))
    expect(await davCalendars(creds, 'anna')).toBe('<cals/>')
    expect(last().url).toBe(home)
    expect(last().init.body).toContain('<a:calendar-color/>')
    serve.mockImplementationOnce(() => text('', 500))
    await expect(davCalendars(creds, 'anna')).rejects.toThrow('HTTP 500')
  })

  it('only ever touches one of the user’s own calendars', async () => {
    for (const href of outside) {
      await expect(
        davEvents(creds, 'anna', href, '20261201T000000Z', '20261231T000000Z'),
        href
      ).rejects.toThrow('Not one of your calendars')
      await expect(davTasks(creds, 'anna', href), href).rejects.toThrow('Not one of your calendars')
      await expect(davObject(creds, 'anna', { method: 'GET', href: `${href}e.ics` }), href).rejects.toThrow(
        'Not one of your calendars'
      )
      await expect(davExportCalendar(creds, 'anna', href), href).rejects.toThrow('Not one of your calendars')
    }
    expect(sent).toHaveLength(0)
  })

  it('reads events between two times, expanded, from Nextcloud’s copy of a subscription', async () => {
    serve.mockImplementationOnce(() => text('<events/>', 207))
    expect(await davEvents(creds, 'anna', cal, '20261201T000000Z', '20261231T000000Z')).toBe('<events/>')
    expect(last().url).toBe(`${home}work/`)
    expect(last().init.method).toBe('REPORT')
    expect(headersOf(last())['X-NC-CalDAV-Webcal-Caching']).toBe('On')
    expect(last().init.body).toContain('<c:expand start="20261201T000000Z" end="20261231T000000Z"/>')
    expect(last().init.body).not.toContain('ATTENDEE')
  })

  it('reads only meetings when asked', async () => {
    serve.mockImplementationOnce(() => text('', 207))
    await davEvents(creds, 'anna', cal, '20261201T000000Z', '20261231T000000Z', true)
    expect(last().init.body).toContain('<c:prop-filter name="ATTENDEE"/>')
  })

  it('refuses a time that isn’t a UTC stamp, so nothing can be added to the query', async () => {
    await expect(davEvents(creds, 'anna', cal, '20261201T000000Z"/><x', '20261231T000000Z')).rejects.toThrow(
      'Invalid time range'
    )
    serve.mockImplementationOnce(() => text('', 403))
    await expect(davEvents(creds, 'anna', cal, '20261201T000000Z', '20261231T000000Z')).rejects.toThrow(
      'HTTP 403'
    )
  })

  it('sets a calendar’s color, failing when the server didn’t set it', async () => {
    serve.mockImplementationOnce(() =>
      text(
        '<d:multistatus><d:propstat><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:multistatus>',
        207
      )
    )
    await davCalendarColor(creds, 'anna', cal, '#AA00ff')
    expect(last().init.method).toBe('PROPPATCH')
    expect(last().init.body).toContain('<a:calendar-color>#AA00ff</a:calendar-color>')
    serve.mockImplementationOnce(() => text('<d:status>HTTP/1.1 403 Forbidden</d:status>', 207))
    await expect(davCalendarColor(creds, 'anna', cal, '#000000')).rejects.toThrow('HTTP 403')
    serve.mockImplementationOnce(() => text('', 423))
    await expect(davCalendarColor(creds, 'anna', cal, '#000000')).rejects.toThrow('HTTP 423')
    serve.mockImplementationOnce(() => text('<garbled/>', 207))
    await expect(davCalendarColor(creds, 'anna', cal, '#000000')).rejects.toThrow('HTTP 207')
  })

  it('refuses a color that isn’t one', async () => {
    await expect(davCalendarColor(creds, 'anna', cal, 'red</a:calendar-color>')).rejects.toThrow(
      'Not a color'
    )
    expect(sent).toHaveLength(0)
  })

  it('takes the user’s own color away, so a shared calendar shows its owner’s again', async () => {
    serve.mockImplementationOnce(() => text('', 204))
    await davCalendarColor(creds, 'anna', cal, '')
    expect(last().init.method).toBe('PROPPATCH')
    expect(last().init.body).toContain('<d:remove><d:prop><a:calendar-color/></d:prop></d:remove>')
    expect(last().init.body).not.toContain('<d:set>')
  })

  it('names a calendar’s address after it, as Nextcloud Calendar does', () => {
    expect(calendarSlug('Team Ålö 2')).toBe('team-alo-2')
    expect(calendarSlug('  --Work & play!  ')).toBe('work-play')
    expect(calendarSlug('日本')).toBe('calendar')
    expect(calendarSlug('a'.repeat(39) + ' b')).toBe('a'.repeat(39))
  })

  it('makes a calendar for events under the first free address, and gives its path', async () => {
    serve.mockImplementationOnce(() => text('', 405)).mockImplementationOnce(() => text('', 201))
    expect(await davMakeCalendar(creds, 'anna', ' Family <&> ', '#3db887')).toBe(
      '/nextcloud/remote.php/dav/calendars/anna/family-1/'
    )
    expect(sent.map((s) => s.url)).toEqual([`${home}family/`, `${home}family-1/`])
    expect(last().init.method).toBe('MKCALENDAR')
    expect(last().init.body).toContain('<d:displayname>Family &lt;&amp;&gt;</d:displayname>')
    expect(last().init.body).toContain('<a:calendar-color>#3db887</a:calendar-color>')
    expect(last().init.body).toContain('<c:comp name="VEVENT"/>')
    expect(last().init.body).not.toContain('VTODO')
  })

  it('stops making a calendar on any other answer, after 20 addresses, or without a name or color', async () => {
    serve.mockImplementationOnce(() => text('', 403))
    await expect(davMakeCalendar(creds, 'anna', 'x')).rejects.toThrow('HTTP 403')
    expect(last().init.body).toContain('<a:calendar-color>#0082c9</a:calendar-color>')
    serve.mockImplementation(() => text('', 405))
    await expect(davMakeCalendar(creds, 'anna', 'x')).rejects.toThrow(
      'Could not find a free name for the calendar'
    )
    expect(sent).toHaveLength(21)
    await expect(davMakeCalendar(creds, 'anna', '  ')).rejects.toThrow('A name is needed')
    await expect(davMakeCalendar(creds, 'anna', 'x', 'blue')).rejects.toThrow('Not a color')
    expect(sent).toHaveLength(21)
  })

  it('makes a task list under the first free name, and gives its path', async () => {
    serve
      .mockImplementationOnce(() => text('', 405))
      .mockImplementationOnce(() => text('', 405))
      .mockImplementationOnce(() => text('', 201))
    expect(await davMakeTaskList(creds, 'anna', 'Shopping <&>')).toBe(
      '/nextcloud/remote.php/dav/calendars/anna/hubbub-tasks-2/'
    )
    expect(sent.map((s) => s.url)).toEqual([
      `${home}hubbub-tasks/`,
      `${home}hubbub-tasks-1/`,
      `${home}hubbub-tasks-2/`
    ])
    expect(last().init.method).toBe('MKCALENDAR')
    expect(last().init.body).toContain('<d:displayname>Shopping &lt;&amp;&gt;</d:displayname>')
    expect(last().init.body).toContain('<a:calendar-color>#0082c9</a:calendar-color>')
  })

  it('stops making a task list on any other answer, or after 20 names', async () => {
    serve.mockImplementationOnce(() => text('', 507))
    await expect(davMakeTaskList(creds, 'anna', 'x')).rejects.toThrow('HTTP 507')
    serve.mockImplementation(() => text('', 405))
    await expect(davMakeTaskList(creds, 'anna', 'x')).rejects.toThrow(
      'Could not find a free name for the list'
    )
    expect(sent).toHaveLength(21)
    await expect(davMakeTaskList(creds, 'anna', 'x', 'blue')).rejects.toThrow('Not a color')
  })

  it('renames a calendar, with the name escaped', async () => {
    serve.mockImplementationOnce(() => text('', 207))
    // No status in the answer: not known to be done
    await expect(davRenameCalendar(creds, 'anna', cal, 'x')).rejects.toThrow('HTTP 207')
    serve.mockImplementationOnce(() => text('', 200))
    await davRenameCalendar(creds, 'anna', cal, '  Home & <work>  ')
    expect(last().init.body).toContain('<d:displayname>Home &amp; &lt;work&gt;</d:displayname>')
    await expect(davRenameCalendar(creds, 'anna', cal, '   ')).rejects.toThrow('A name is needed')
  })

  it('deletes a calendar, but never the calendar home or an event', async () => {
    serve.mockImplementationOnce(() => text('', 204))
    await davDeleteCalendar(creds, 'anna', '/nextcloud/remote.php/dav/calendars/anna/work')
    expect(last()).toMatchObject({ url: `${home}work/`, init: { method: 'DELETE' } })
    await expect(
      davDeleteCalendar(creds, 'anna', '/nextcloud/remote.php/dav/calendars/anna/')
    ).rejects.toThrow('Not a calendar')
    await expect(
      davDeleteCalendar(creds, 'anna', '/nextcloud/remote.php/dav/calendars/anna')
    ).rejects.toThrow('Not one of your calendars')
    await expect(davDeleteCalendar(creds, 'anna', `${cal}e.ics`)).rejects.toThrow('Not a calendar')
    expect(sent).toHaveLength(1)
    serve.mockImplementationOnce(() => text('', 403))
    await expect(davDeleteCalendar(creds, 'anna', cal)).rejects.toThrow('HTTP 403')
  })

  it('shares a calendar with people, groups and teams', async () => {
    serve.mockImplementationOnce(() => text('', 200))
    await davShareCalendar(creds, 'anna', cal, {
      set: [
        { principal: 'principal:principals/users/bob', readOnly: true },
        { principal: 'principal:principals/groups/staff', readOnly: false }
      ],
      remove: ['principal:principals/circles/abc']
    })
    expect(last().init.method).toBe('POST')
    expect(last().init.body).toContain(
      '<o:set><d:href>principal:principals/users/bob</d:href></o:set>' +
        '<o:set><d:href>principal:principals/groups/staff</d:href><o:read-write/></o:set>' +
        '<o:remove><d:href>principal:principals/circles/abc</d:href></o:remove>'
    )
  })

  it('shares with no one but a principal, and sends nothing for no change', async () => {
    for (const principal of [
      'mailto:eve@evil.example',
      'principal:principals/users/bob/../../x',
      'principal:principals/users/a</d:href><o:set>'
    ]) {
      await expect(
        davShareCalendar(creds, 'anna', cal, { set: [{ principal, readOnly: true }] }),
        principal
      ).rejects.toThrow('Not someone to share with')
    }
    await davShareCalendar(creds, 'anna', cal, {})
    expect(sent).toHaveLength(0)
    serve.mockImplementationOnce(() => text('', 500))
    await expect(
      davShareCalendar(creds, 'anna', cal, { remove: ['principal:principals/users/bob'] })
    ).rejects.toThrow('HTTP 500')
  })

  it('publishes a calendar by link, and stops that', async () => {
    serve.mockImplementation(() => text('', 202))
    await davPublishCalendar(creds, 'anna', cal, true)
    expect(last().init.body).toContain('<cs:publish-calendar')
    await davPublishCalendar(creds, 'anna', cal, false)
    expect(last().init.body).toContain('<cs:unpublish-calendar')
    serve.mockImplementationOnce(() => text('', 403))
    await expect(davPublishCalendar(creds, 'anna', cal, true)).rejects.toThrow('HTTP 403')
  })

  it('reads the open tasks of a list, or all of them', async () => {
    serve.mockImplementation(() => text('<tasks/>', 207))
    expect(await davTasks(creds, 'anna', cal)).toBe('<tasks/>')
    expect(last().init.body).toContain('<c:prop-filter name="COMPLETED"><c:is-not-defined/></c:prop-filter>')
    await davTasks(creds, 'anna', cal, true)
    expect(last().init.body).not.toContain('COMPLETED')
    serve.mockImplementationOnce(() => text('', 404))
    await expect(davTasks(creds, 'anna', cal)).rejects.toThrow('HTTP 404')
  })

  it('exports a whole calendar, always fresh', async () => {
    serve.mockImplementationOnce(() => text('BEGIN:VCALENDAR'))
    expect(await davExportCalendar(creds, 'anna', '/nextcloud/remote.php/dav/calendars/anna/work')).toBe(
      'BEGIN:VCALENDAR'
    )
    expect(last().url).toBe(`${home}work/?export`)
    expect(headersOf(last())['Cache-Control']).toBe('no-cache')
    serve.mockImplementationOnce(() => text('', 404))
    await expect(davExportCalendar(creds, 'anna', cal)).rejects.toThrow('HTTP 404')
  })

  it('lists the rooms that can be booked, or none when the server has no such thing', async () => {
    serve.mockImplementationOnce(() => text('<rooms/>', 207))
    expect(await davRooms(creds)).toBe('<rooms/>')
    expect(last().url).toBe(`${SERVER}/remote.php/dav/principals/calendar-rooms/`)
    serve.mockImplementationOnce(() => text('', 404))
    expect(await davRooms(creds)).toBe('')
    serve.mockImplementationOnce(() => text('', 500))
    await expect(davRooms(creds)).rejects.toThrow('HTTP 500')
  })
})

describe('one event', () => {
  const cal = '/nextcloud/remote.php/dav/calendars/anna/work/'
  const href = `${cal}e1.ics`
  const url = `${SERVER}/remote.php/dav/calendars/anna/work/e1.ics`

  it('is read fresh, with the ETag the calendar keeps rather than the compressed one', async () => {
    serve
      .mockImplementationOnce(() => text('BEGIN:VCALENDAR', 200, { ETag: '"abc-gzip"' }))
      .mockImplementationOnce(() =>
        text('<d:multistatus><d:getetag>&quot;real&quot;</d:getetag></d:multistatus>', 207)
      )
    expect(await davObject(creds, 'anna', { method: 'GET', href })).toEqual({
      status: 200,
      body: 'BEGIN:VCALENDAR',
      etag: '"real"'
    })
    expect(sent[0]).toMatchObject({ url, init: { method: 'GET' } })
    expect(headersOf(sent[0])['Cache-Control']).toBe('no-cache')
    expect(sent[1]).toMatchObject({ url, init: { method: 'PROPFIND' } })
    expect(headersOf(sent[1]).Depth).toBe('0')
  })

  it('keeps the ETag of the answer when the calendar can’t be asked for its own', async () => {
    serve
      .mockImplementationOnce(() => text('x', 200, { ETag: '"abc-gzip"' }))
      .mockImplementationOnce(() => Promise.reject(new Error('offline')))
    expect((await davObject(creds, 'anna', { method: 'GET', href })).etag).toBe('"abc"')
    serve
      .mockImplementationOnce(() => text('x', 200, { ETag: '"abc"' }))
      .mockImplementationOnce(() => text('', 404))
    expect((await davObject(creds, 'anna', { method: 'GET', href })).etag).toBe('"abc"')
    serve
      .mockImplementationOnce(() => text('x', 200, { ETag: '"abc"' }))
      .mockImplementationOnce(() => text('<d:multistatus/>', 207))
    expect((await davObject(creds, 'anna', { method: 'GET', href })).etag).toBe('"abc"')
  })

  it('is written over only as it was read, or only if new', async () => {
    serve.mockImplementation(() => text('', 204, { ETag: '"v2"' }))
    expect(await davObject(creds, 'anna', { method: 'PUT', href, body: 'ICS', etag: '"v1"' })).toEqual({
      status: 204,
      body: '',
      etag: '"v2"'
    })
    expect(headersOf(last())['If-Match']).toBe('"v1"')
    expect(headersOf(last())['Content-Type']).toBe('text/calendar; charset=utf-8')
    await davObject(creds, 'anna', { method: 'PUT', href, body: 'ICS' })
    expect(headersOf(last())['If-None-Match']).toBe('*')
    await davObject(creds, 'anna', { method: 'DELETE', href, etag: '"v2"' })
    expect(headersOf(last())['If-Match']).toBe('"v2"')
    await davObject(creds, 'anna', { method: 'DELETE', href })
    expect(headersOf(last())['If-Match']).toBeUndefined()
    // Only reads ask the calendar again
    expect(sent.every((s) => s.init.method !== 'PROPFIND')).toBe(true)
  })

  it('moves to another of the user’s calendars under the same name, never over another', async () => {
    serve.mockImplementationOnce(() => text('', 201))
    await davObject(creds, 'anna', {
      method: 'MOVE',
      href,
      etag: '"v1"',
      destination: '/nextcloud/remote.php/dav/calendars/anna/home'
    })
    expect(last().init.method).toBe('MOVE')
    expect(headersOf(last()).Destination).toBe(`${SERVER}/remote.php/dav/calendars/anna/home/e1.ics`)
    expect(headersOf(last()).Overwrite).toBe('F')
    expect(headersOf(last())['If-Match']).toBe('"v1"')
  })

  it('can’t be moved out of the user’s calendars', async () => {
    for (const destination of ['https://evil.example/x/', '/nextcloud/remote.php/dav/calendars/bob/']) {
      await expect(
        davObject(creds, 'anna', { method: 'MOVE', href, destination }),
        destination
      ).rejects.toThrow('Not one of your calendars')
    }
    expect(sent).toHaveLength(0)
  })

  it('is only ever an event', async () => {
    await expect(davObject(creds, 'anna', { method: 'GET', href: `${cal}notes.txt` })).rejects.toThrow(
      'Not an event'
    )
    expect(sent).toHaveLength(0)
  })

  it('says how long the server asks to wait', async () => {
    serve.mockImplementationOnce(() => text('', 503, { 'Retry-After': '120' }))
    expect(await davObject(creds, 'anna', { method: 'PUT', href, body: 'x' })).toEqual({
      status: 503,
      body: '',
      etag: null,
      retryAfter: 120
    })
    serve.mockImplementationOnce(() => text('', 503, { 'Retry-After': 'soon' }))
    expect(await davObject(creds, 'anna', { method: 'PUT', href, body: 'x' })).not.toHaveProperty(
      'retryAfter'
    )
  })

  it('can be deleted or changed without a reply to the organizer', async () => {
    serve.mockImplementation(() => text('', 204))
    await davObject(creds, 'anna', { method: 'DELETE', href, noReply: true })
    expect(headersOf(last())['Schedule-Reply']).toBe('F')
    await davObject(creds, 'anna', { method: 'PUT', href, body: 'ICS', etag: '"v1"', noReply: true })
    expect(headersOf(last())['Schedule-Reply']).toBe('F')
    await davObject(creds, 'anna', { method: 'DELETE', href })
    expect(headersOf(last())['Schedule-Reply']).toBeUndefined()
  })

  it('says why the calendar refused it, in the server’s words', async () => {
    const refusal =
      '<d:error xmlns:d="DAV:" xmlns:s="http://sabredav.org/ns"><s:exception>Sabre\\DAV\\Exception\\Forbidden</s:exception>' +
      '<s:message>A calendar object with URI e1-deleted.ics already exists in calendar 3</s:message></d:error>'
    serve.mockImplementationOnce(() => text(refusal, 403))
    expect(await davObject(creds, 'anna', { method: 'DELETE', href })).toEqual({
      status: 403,
      body: refusal,
      etag: null
    })
    // A delete that worked has nothing to say
    serve.mockImplementationOnce(() => text('', 204))
    expect((await davObject(creds, 'anna', { method: 'DELETE', href })).body).toBe('')
  })

  it('finds deleted events with a UID in the calendar trash bin', async () => {
    serve.mockImplementationOnce(() => text('<d:multistatus>trashed</d:multistatus>', 207))
    expect(await davTrashed(creds, 'anna', 'a&b')).toBe('<d:multistatus>trashed</d:multistatus>')
    expect(last().url).toBe(`${SERVER}/remote.php/dav/calendars/anna/trashbin/objects/`)
    expect(last().init.method).toBe('REPORT')
    expect(headersOf(last()).Depth).toBe('1')
    expect(last().init.body).toContain('<nc:calendar-uri/>')
    expect(last().init.body).toContain('<c:text-match collation="i;octet">a&#38;b</c:text-match>')
    // A server without a calendar trash bin (before Nextcloud 22)
    serve.mockImplementationOnce(() => text('', 404))
    expect(await davTrashed(creds, 'anna', 'x')).toBe('')
  })

  it('is found by its exact UID, not one that only contains it', async () => {
    const response = (path: string, uid: string, etag: string): string =>
      `<d:response><d:href>${path}</d:href><d:propstat><d:prop><d:getetag>&quot;${etag}&quot;</d:getetag>` +
      `<cal:calendar-data>BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:${uid}\r\nEND:VEVENT\r\nEND:VCALENDAR</cal:calendar-data>` +
      `</d:prop></d:propstat></d:response>`
    serve.mockImplementationOnce(() =>
      text(
        `<d:multistatus>${response(`${cal}long.ics`, 'abc-1-more', 'x')}${response(`${cal}a.ics`, 'abc-1', 'y')}</d:multistatus>`,
        207
      )
    )
    expect(await davFindByUid(creds, 'anna', cal, 'abc-1')).toEqual({ href: `${cal}a.ics`, etag: '"y"' })
    expect(last().init.body).toContain('<c:text-match collation="i;octet">abc-1</c:text-match>')
  })

  it('is found by a UID folded over lines and escaped in the answer', async () => {
    serve.mockImplementationOnce(() =>
      text(
        `<d:response><d:href>${cal}b.ics</d:href><c:calendar-data>BEGIN:VEVENT\r\nUID:a&amp;b&lt;\r\n c&#62;&#x3e;\r\nEND:VEVENT</c:calendar-data></d:response>`,
        207
      )
    )
    expect(await davFindByUid(creds, 'anna', cal, 'a&b<c>>')).toEqual({ href: `${cal}b.ics`, etag: null })
    expect(last().init.body).toContain('a&#38;b&#60;c&#62;&#62;')
  })

  it('is found under a name that doesn’t end in .ics', async () => {
    serve.mockImplementationOnce(() =>
      text(
        `<d:response><d:href>${cal}from-another-app</d:href><c:calendar-data>BEGIN:VEVENT\r\nUID:abc-2\r\nEND:VEVENT</c:calendar-data></d:response>`,
        207
      )
    )
    expect(await davFindByUid(creds, 'anna', cal, 'abc-2')).toEqual({
      href: `${cal}from-another-app`,
      etag: null
    })
  })

  it('isn’t found when the server has none, or says no', async () => {
    serve.mockImplementationOnce(() => text('<d:multistatus/>', 207))
    expect(await davFindByUid(creds, 'anna', cal, 'x')).toBeNull()
    serve.mockImplementationOnce(() => text('', 403))
    expect(await davFindByUid(creds, 'anna', cal, 'x')).toBeNull()
  })
})

describe('scheduling', () => {
  it('reads someone’s calendar addresses', async () => {
    serve.mockImplementationOnce(() =>
      text(
        '<d:multistatus><c:calendar-user-address-set><d:href>mailto:bob@example.com</d:href>' +
          '<d:href>/remote.php/dav/principals/users/bob/</d:href><d:href>MAILTO:Bob@Example.com</d:href>' +
          '</c:calendar-user-address-set></d:multistatus>',
        207
      )
    )
    // Only mailto: addresses, however it's written
    expect(await davPrincipalAddresses(creds, 'bob smith')).toEqual([
      'mailto:bob@example.com',
      'MAILTO:Bob@Example.com'
    ])
    expect(last().url).toBe(`${SERVER}/remote.php/dav/principals/users/bob%20smith/`)
    serve.mockImplementationOnce(() => text('', 404))
    expect(await davPrincipalAddresses(creds, 'bob')).toEqual([])
  })

  it('gives the account’s own address first, the one the server knows when they’re busy by', async () => {
    const set =
      '<c:calendar-user-address-set><d:href>mailto:bob.alias@example.com</d:href>' +
      '<d:href>mailto:bob.second@example.com</d:href><d:href>mailto:Bob@example.com</d:href>' +
      '</c:calendar-user-address-set>'
    serve.mockImplementationOnce(() =>
      text(`<d:multistatus>${set}<s:email-address>bob@example.com</s:email-address></d:multistatus>`, 207)
    )
    expect(await davPrincipalAddresses(creds, 'bob')).toEqual([
      'mailto:Bob@example.com',
      'mailto:bob.alias@example.com',
      'mailto:bob.second@example.com'
    ])
    expect(last().init.body).toContain('<s:email-address/>')
    // Its own address isn't among them (or is first already): as the server gives them
    serve.mockImplementationOnce(() =>
      text(`<d:multistatus>${set}<s:email-address>other@example.com</s:email-address></d:multistatus>`, 207)
    )
    expect(await davPrincipalAddresses(creds, 'bob')).toHaveLength(3)
  })

  it('refuses a user id with a slash in it', async () => {
    await expect(davPrincipalAddresses(creds, '../groups/admin')).rejects.toThrow('Invalid user')
    await expect(davPrincipalAddresses(creds, 'a\\b')).rejects.toThrow('Invalid user')
    expect(sent).toHaveLength(0)
  })

  it('asks when people are busy in one request to the user’s outbox', async () => {
    serve.mockImplementationOnce(() => text('<schedule-response/>'))
    expect(
      await davFreeBusy(
        creds,
        'anna',
        'anna@example.com',
        ['bob@example.com', 'cia@example.com'],
        '20261208T080000Z',
        '20261208T170000Z'
      )
    ).toBe('<schedule-response/>')
    expect(last().url).toBe(`${SERVER}/remote.php/dav/calendars/anna/outbox/`)
    expect(last().init.method).toBe('POST')
    const lines = (last().init.body as string).split('\r\n')
    expect(lines).toContain('METHOD:REQUEST')
    expect(lines).toContain('ORGANIZER:mailto:anna@example.com')
    expect(lines).toContain('ATTENDEE:mailto:bob@example.com')
    expect(lines).toContain('ATTENDEE:mailto:cia@example.com')
    expect(lines).toContain('DTSTART:20261208T080000Z')
    expect(lines.find((l) => l.startsWith('DTSTAMP:'))).toMatch(/^DTSTAMP:\d{8}T\d{6}Z$/)
  })

  it('won’t let an address add lines of its own to the request', async () => {
    await expect(
      davFreeBusy(
        creds,
        'anna',
        'anna@example.com',
        ['bob@example.com\r\nATTENDEE:mailto:x@y'],
        '20261208T080000Z',
        '20261208T170000Z'
      )
    ).rejects.toThrow('Invalid address')
    await expect(
      davFreeBusy(creds, 'anna', 'anna@example.com', [], '2026-12-08', '20261208T170000Z')
    ).rejects.toThrow('Invalid time range')
    expect(sent).toHaveLength(0)
    serve.mockImplementationOnce(() => text('', 403))
    await expect(
      davFreeBusy(creds, 'anna', 'anna@example.com', [], '20261208T080000Z', '20261208T170000Z')
    ).rejects.toThrow('HTTP 403')
  })

  it('reads a booking page’s name, length and owner from the page', async () => {
    const state = (key: string, value: unknown): string =>
      `<input type="hidden" id="initial-state-calendar-${key}" value="${Buffer.from(JSON.stringify(value)).toString('base64')}">`
    serve.mockImplementationOnce(() =>
      text(
        `<html>${state('config', { name: 'Intro call', description: 'Hi', length: 1800, userId: 'x' })}${state('userInfo', { uid: 'bob', displayName: 'Bob' })}</html>`
      )
    )
    expect(await davBookingPage(creds, 'Ab12Cd34')).toEqual({
      name: 'Intro call',
      description: 'Hi',
      length: 1800,
      userId: 'bob',
      displayName: 'Bob'
    })
    expect(last().url).toBe(`${SERVER}/index.php/apps/calendar/appointment/Ab12Cd34`)
    expect(headersOf(last()).Accept).toBe('text/html')
  })

  it('takes a booking page without the owner’s details, and none without a name', async () => {
    const config = Buffer.from(JSON.stringify({ name: 'Call', userId: 'cia', length: 'x' })).toString(
      'base64'
    )
    serve.mockImplementationOnce(() => text(`<i id="initial-state-calendar-config" value="${config}">`))
    expect(await davBookingPage(creds, 'Ab12Cd34')).toEqual({
      name: 'Call',
      description: '',
      length: 0,
      userId: 'cia',
      displayName: ''
    })
    serve.mockImplementationOnce(() => text('<i id="initial-state-calendar-config" value="bm90IGpzb24=">'))
    expect(await davBookingPage(creds, 'Ab12Cd34')).toBeNull()
    serve.mockImplementationOnce(() => text('', 404))
    expect(await davBookingPage(creds, 'Ab12Cd34')).toBeNull()
    serve.mockImplementationOnce(() => text('', 500))
    await expect(davBookingPage(creds, 'Ab12Cd34')).rejects.toThrow('HTTP 500')
  })

  it('refuses a booking token that could be a path', async () => {
    await expect(davBookingPage(creds, '../../settings')).rejects.toThrow('Not a booking page')
    expect(sent).toHaveLength(0)
  })
})

describe('adding an email address to the account', () => {
  it('refuses something that isn’t an address', async () => {
    expect(await addAccountEmail(creds, 'anna', 'not an address')).toEqual({
      ok: false,
      needsPassword: false,
      error: 'Invalid address'
    })
    expect(sent).toHaveLength(0)
  })

  it('asks with the app password first', async () => {
    serve.mockImplementationOnce(() => json({ ocs: { meta: {}, data: [] } }))
    expect(await addAccountEmail(creds, 'anna b', 'anna@example.org')).toEqual({
      ok: true,
      needsPassword: false
    })
    expect(last()).toMatchObject({
      partition: 'hubbub-account-acc-1',
      url: `${SERVER}/ocs/v2.php/cloud/users/anna%20b`,
      init: { method: 'PUT' }
    })
    expect(JSON.parse(last().init.body as string)).toEqual({
      key: 'additional_mail',
      value: 'anna@example.org'
    })
  })

  it('says when Nextcloud wants the password confirmed', async () => {
    serve.mockImplementationOnce(() =>
      json({ ocs: { meta: { message: 'Password confirmation is required' }, data: [] } }, 403)
    )
    expect(await addAccountEmail(creds, 'anna', 'anna@example.org')).toEqual({
      ok: false,
      needsPassword: true,
      error: 'Password confirmation is required'
    })
  })

  it('sends the typed password on a fresh connection without the account’s cookies, then forgets it', async () => {
    serve.mockImplementationOnce(() => json({ ocs: { meta: {}, data: [] } }))
    expect(await addAccountEmail(creds, 'anna', 'anna@example.org', 'login-pw')).toEqual({
      ok: true,
      needsPassword: false
    })
    const used = last()
    expect(used.partition).toMatch(/^hubbub-confirm-\d+$/)
    expect(used.url).toBe(`${SERVER}/ocs/v2.php/cloud/users/anna`)
    expect(headersOf(used).Authorization).toBe(`Basic ${Buffer.from('anna:login-pw').toString('base64')}`)
    expect(headersOf(used)['Content-Type']).toBe('application/json')
    expect(sessionFor(used.partition).clearStorageData).toHaveBeenCalled()
  })

  it('says the password is wrong on 401, and passes on other refusals', async () => {
    serve.mockImplementationOnce(() => json({ ocs: { meta: { message: 'nope' } } }, 401))
    expect(await addAccountEmail(creds, 'anna', 'anna@example.org', 'bad')).toEqual({
      ok: false,
      needsPassword: false,
      error: 'Wrong password'
    })
    serve.mockImplementationOnce(() => json({ ocs: { meta: { message: 'Email already in use' } } }, 400))
    expect((await addAccountEmail(creds, 'anna', 'anna@example.org', 'pw')).error).toBe(
      'Email already in use'
    )
    serve.mockImplementationOnce(() => text('<html>', 500))
    expect((await addAccountEmail(creds, 'anna', 'anna@example.org', 'pw')).error).toBe('HTTP 500')
  })

  it('says when Nextcloud didn’t answer in time, or couldn’t be reached', async () => {
    const timeout = Object.assign(new Error('The operation timed out'), { name: 'TimeoutError' })
    serve.mockImplementationOnce(() => Promise.reject(timeout))
    expect((await addAccountEmail(creds, 'anna', 'anna@example.org', 'pw')).error).toBe(
      'Nextcloud didn’t answer'
    )
    serve.mockImplementationOnce(() => Promise.reject(new Error('net::ERR_CONNECTION_REFUSED')))
    expect((await addAccountEmail(creds, 'anna', 'anna@example.org', 'pw')).error).toMatch(
      /ERR_CONNECTION_REFUSED/
    )
  })
})

describe('uploads through Talk and Mail', () => {
  const png = new Uint8Array([137, 80, 78, 71])

  it('sets a conversation’s picture as a form upload', async () => {
    serve.mockImplementationOnce(() => json({ ocs: { meta: {}, data: { token: 'abcd1234' } } }))
    expect(await roomAvatarUpload(creds, 'abcd1234', png, 'image/png')).toEqual({
      ok: true,
      status: 200,
      data: { token: 'abcd1234' },
      headers: {}
    })
    expect(last().url).toBe(`${SERVER}/ocs/v2.php/apps/spreed/api/v1/room/abcd1234/avatar`)
    expect(last().init.method).toBe('POST')
    const file = (last().init.body as FormData).get('file') as File
    expect(file.name).toBe('avatar.png')
    expect(file.type).toBe('image/png')
  })

  it('names a JPEG picture so, and gives the server’s reason when it refuses', async () => {
    serve.mockImplementationOnce(() => json({ ocs: { meta: {}, data: { message: 'Image too small' } } }, 400))
    expect(await roomAvatarUpload(creds, 'abcd1234', png, 'image/jpeg')).toMatchObject({
      ok: false,
      status: 400,
      error: 'Image too small'
    })
    expect(((last().init.body as FormData).get('file') as File).name).toBe('avatar.jpg')
    serve.mockImplementationOnce(() => text('oops', 500))
    expect(await roomAvatarUpload(creds, 'abcd1234', png, 'image/png')).toMatchObject({
      data: null,
      error: 'HTTP 500'
    })
  })

  it('refuses a picture that isn’t a PNG or JPEG, or is too big, or a token that isn’t one', async () => {
    await expect(roomAvatarUpload(creds, '../x', png, 'image/png')).rejects.toThrow('Not a conversation')
    await expect(roomAvatarUpload(creds, 'abcd1234', png, 'image/svg+xml')).rejects.toThrow(
      'Only PNG and JPEG pictures can be used'
    )
    await expect(
      roomAvatarUpload(creds, 'abcd1234', new Uint8Array(10 * 1024 * 1024 + 1), 'image/png')
    ).rejects.toThrow('The picture is too big')
    expect(sent).toHaveLength(0)
  })

  it('attaches an invitation to a message in Nextcloud Mail', async () => {
    const ics = 'BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nEND:VCALENDAR\r\n'
    serve.mockImplementationOnce(() => json({ id: 17 }))
    expect(await mailInvitationAttachment(creds, ics)).toBe(17)
    expect(last().url).toBe(`${SERVER}/index.php/apps/mail/api/attachments`)
    const file = (last().init.body as FormData).get('attachment') as File
    expect(file.name).toBe('invite.ics')
    expect(file.type).toBe('text/calendar; method=request; charset=utf-8')
    serve.mockImplementationOnce(() => json({ message: 'Quota exceeded' }, 507))
    await expect(mailInvitationAttachment(creds, ics)).rejects.toThrow('Quota exceeded')
    serve.mockImplementationOnce(() => text('', 500))
    await expect(mailInvitationAttachment(creds, ics)).rejects.toThrow(/HTTP 500/)
  })

  it('attaches nothing but an invitation of a sane size', async () => {
    await expect(mailInvitationAttachment(creds, 'BEGIN:VCALENDAR\r\nMETHOD:PUBLISH\r\n')).rejects.toThrow(
      'Not an invitation'
    )
    await expect(
      mailInvitationAttachment(creds, `BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\n${'x'.repeat(1024 * 1024)}`)
    ).rejects.toThrow('The invitation is too big')
    expect(sent).toHaveLength(0)
  })
})
