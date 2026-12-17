import { app, session, shell, type BrowserWindow } from 'electron'
import { createHash, randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import {
  cleanParts,
  consentRefused,
  isPersonal,
  msScopes,
  LATER_SCOPES,
  lacksLater,
  tenantOfIdToken,
  type GraphRequest,
  type GraphResponse,
  type MsAccountInfo,
  type MsAccountPatch,
  type MsBusyInto,
  type MsSignInInput,
  type MsSignInResult
} from '@shared/microsoft'
import type { BusyBlocking } from '@shared/ipc'
import { retryAfterSeconds } from '@shared/retry-after'
import { decryptSecret, encryptSecret, readJson, writeJson, type SecretKeeper } from './storage'
import { userAgent } from './http'
import { mt } from './i18n'

// Microsoft 365 and Outlook.com accounts: signed in in the system browser with OAuth 2.0 (authorization
// code with PKCE, as a public client: no secret), the answer coming back to a one-time local address
// (http://localhost:<port>). The refresh token is kept encrypted like the servers' app passwords; access
// tokens only in memory. Every Graph request goes through here, so the window never sees a token.

/**
 * A client ID Hubbub could come with (an app registered for all Microsoft tenants by the project). Empty:
 * each user (or their admin) registers an app and enters its ID in Settings.
 */
const BUILT_IN_CLIENT_ID = ''

const FILE = 'microsoft.json'
const COLORS = ['#0f6cbd', '#0a8a9c', '#6b4dc4', '#c43e8a']
const SIGN_IN_TIMEOUT = 10 * 60_000

/**
 * Where to sign in and where Graph is. Only a development build may point them elsewhere (a local stand-in
 * for testing, HUBBUB_MS_LOGIN_URL and HUBBUB_MS_GRAPH_URL); the app as shipped always uses Microsoft's.
 */
const dev = (name: string): string | undefined =>
  app.isPackaged ? undefined : process.env[name] || undefined
const loginBase = (): string =>
  (dev('HUBBUB_MS_LOGIN_URL') ?? 'https://login.microsoftonline.com').replace(/\/+$/, '')
const graphBase = (): string =>
  (dev('HUBBUB_MS_GRAPH_URL') ?? 'https://graph.microsoft.com/v1.0').replace(/\/+$/, '')

interface Stored extends MsAccountInfo {
  refresh: { value: string; encrypted: boolean }
  /** The scopes agreed to */
  scopes: string[]
  /** The tenant Microsoft signed it in with (from the ID token): tells a personal account */
  tenantId?: string
}

let accounts: Stored[] | null = null
const tokens = new Map<string, { token: string; expires: number }>()
const refreshing = new Map<string, Promise<string>>()
let notify: ((list: MsAccountInfo[]) => void) | null = null

const load = (): Stored[] => (accounts ??= readJson<{ accounts: Stored[] }>(FILE, { accounts: [] }).accounts)
const save = (): void => {
  writeJson(FILE, { accounts: load() })
  notify?.(listMicrosoft())
}

/** The refresh tokens, read at startup */
export const microsoftSecrets: SecretKeeper = {
  secrets: () =>
    load()
      .filter((a) => a.refresh.encrypted)
      .map((a) => a.refresh.value),
  replace(old, fresh) {
    const a = load().find((x) => x.refresh.encrypted && x.refresh.value === old)
    if (!a) return
    a.refresh = { value: fresh, encrypted: true }
    writeJson(FILE, { accounts: load() })
  }
}

const personalOf = (a: Pick<Stored, 'tenant' | 'tenantId'>): boolean | undefined =>
  isPersonal(a.tenant, a.tenantId)

const missing = (a: Stored): boolean => {
  const have = new Set(a.scopes.map((s) => s.toLowerCase()))
  return msScopes(a.parts, personalOf(a)).some(
    (s) => !['openid', 'profile', 'offline_access', ...LATER_SCOPES].includes(s) && !have.has(s.toLowerCase())
  )
}

const publicInfo = (stored: Stored): MsAccountInfo => {
  const { refresh: _r, scopes: _s, tenantId: _t, ...a } = stored
  const personal = personalOf(stored)
  return {
    ...a,
    ...(personal !== undefined ? { personal } : {}),
    ...(missing(stored) ? { missingScopes: true } : {}),
    ...(lacksLater(stored.parts, stored.scopes) ? { lacksLater: true } : {})
  }
}

export function listMicrosoft(): MsAccountInfo[] {
  return load().map(publicInfo)
}

export const builtInClientId = (): string => BUILT_IN_CLIENT_ID

export function watchMicrosoft(getWindow: () => BrowserWindow | null): void {
  notify = (list) => getWindow()?.webContents.send('ms:changed', list)
}

const msSession = (): Electron.Session => session.fromPartition('hubbub-microsoft')

const tenantOf = (t: string): string => {
  const v = t.trim() || 'common'
  if (!/^[\w.-]{1,100}$/.test(v)) throw new Error(mt('polish2.microsoft.tenant'))
  return v
}

const b64url = (buf: Buffer): string => buf.toString('base64url')

// Signing in

let pending: { server: Server; reject: (err: Error) => void } | null = null

/** Waits on a local address for the browser to come back with the code */
function listen(state: string): Promise<{ port: number; code: Promise<string>; server: Server }> {
  return new Promise((resolveListen, rejectListen) => {
    let done: (code: string) => void = () => undefined
    let fail: (err: Error) => void = () => undefined
    const code = new Promise<string>((res, rej) => {
      done = res
      fail = rej
    })
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const got = url.searchParams
      if (!got.has('code') && !got.has('error')) {
        res.writeHead(404).end()
        return
      }
      const ok = got.get('state') === state && got.has('code')
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(
        `<!doctype html><meta charset="utf-8"><title>Hubbub</title><body style="font:16px system-ui;margin:4em;text-align:center">${
          ok
            ? '<h2>You’re signed in</h2><p>You can close this tab and go back to Hubbub.</p>'
            : '<h2>Signing in didn’t work</h2><p>Go back to Hubbub and try again.</p>'
        }</body>`
      )
      if (ok) done(got.get('code')!)
      else {
        const err = new Error(
          got.get('state') !== state
            ? 'The answer from Microsoft didn’t match: try again'
            : got.get('error_description')?.split(/\r?\n/)[0] || got.get('error') || 'Signing in didn’t work'
        ) as Error & { code?: string }
        if (got.get('state') === state) err.code = got.get('error') ?? undefined
        fail(err)
      }
    })
    server.on('error', rejectListen)
    server.listen(0, '127.0.0.1', () =>
      resolveListen({ port: (server.address() as AddressInfo).port, code, server })
    )
    pending = { server, reject: fail }
  })
}

interface TokenAnswer {
  access_token?: string
  refresh_token?: string
  id_token?: string
  expires_in?: number
  scope?: string
  error?: string
  error_description?: string
}

async function tokenRequest(tenant: string, form: Record<string, string>): Promise<TokenAnswer> {
  const res = await msSession().fetch(`${loginBase()}/${tenant}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': userAgent() },
    body: new URLSearchParams(form).toString()
  })
  const data = (await res.json().catch(() => ({}))) as TokenAnswer
  if (!res.ok || !data.access_token) {
    const why = data.error_description?.split(/\r?\n/)[0] || data.error || `HTTP ${res.status}`
    const err = new Error(why) as Error & { code?: string }
    err.code = data.error
    throw err
  }
  return data
}

export async function signInMicrosoft(input: MsSignInInput): Promise<MsSignInResult> {
  cancelSignIn()
  const clientId = (input.clientId || BUILT_IN_CLIENT_ID).trim()
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) return { ok: false, error: mt('polish2.microsoft.clientId') }
  let server: Server | null = null
  // Signing in again: whether it's a personal account is known (they never ask for the directory)
  const before = load().find((a) => a.id === input.replaces)
  const parts = cleanParts(input.parts, before ? personalOf(before) : undefined)
  try {
    const tenant = tenantOf(input.tenant)
    const verifier = b64url(randomBytes(32))
    const challenge = b64url(createHash('sha256').update(verifier).digest())
    const state = b64url(randomBytes(16))
    const listening = await listen(state)
    server = listening.server
    const redirect = `http://localhost:${listening.port}`
    const scope = msScopes(parts).join(' ')
    const authorize = new URL(`${loginBase()}/${tenant}/oauth2/v2.0/authorize`)
    for (const [k, v] of Object.entries({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: redirect,
      response_mode: 'query',
      scope,
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      prompt: 'select_account'
    }))
      authorize.searchParams.set(k, v)
    const timeout = setTimeout(() => pending?.reject(new Error('Signing in took too long')), SIGN_IN_TIMEOUT)
    if (dev('HUBBUB_MS_LOGIN_URL')) {
      // Testing against the local stand-in: it agrees at once, and its answer is followed here
      void fetch(authorize.toString(), { redirect: 'manual' })
        .then(async (r) => {
          const to = r.headers.get('location')
          if (to?.startsWith(redirect)) await fetch(to.replace('localhost', '127.0.0.1'))
          else pending?.reject(new Error((await r.text()).slice(0, 200) || `HTTP ${r.status}`))
        })
        .catch((err: unknown) => pending?.reject(err instanceof Error ? err : new Error(String(err))))
    } else await shell.openExternal(authorize.toString())
    const code = await listening.code.finally(() => clearTimeout(timeout))
    const answer = await tokenRequest(tenant, {
      client_id: clientId,
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirect,
      code_verifier: verifier,
      scope
    })
    if (!answer.refresh_token) throw new Error(mt('polish2.microsoft.noOfflineAccess'))
    const me = await rawGraph(answer.access_token!, { method: 'GET', path: '/me' })
    const user = me.data as { mail?: string | null; userPrincipalName?: string; displayName?: string } | null
    if (!me.ok || !user) throw new Error(me.error || mt('polish2.microsoft.accountUnreadable'))
    const email = (user.mail || user.userPrincipalName || '').trim()
    const tenantId = tenantOfIdToken(answer.id_token)
    // Before the list is looked at: nothing changes it between here and saving
    const secret = await encryptSecret(answer.refresh_token)
    const list = load()
    const existing =
      list.find((a) => a.id === input.replaces) ??
      list.find((a) => a.email.toLowerCase() === email.toLowerCase() && a.clientId === clientId)
    const scopes = (answer.scope ?? scope).split(/\s+/).filter(Boolean)
    const fields = {
      email,
      tenant,
      clientId,
      mode: input.mode,
      serverId: input.serverId,
      parts: cleanParts(parts, isPersonal(tenant, tenantId)),
      refresh: secret,
      scopes,
      ...(tenantId ? { tenantId } : {}),
      needsSignIn: undefined
    }
    let account: Stored
    if (existing) {
      account = Object.assign(existing, fields)
      delete account.needsSignIn
    } else {
      account = {
        id: b64url(randomBytes(6)).replace(/[^\w]/g, 'x'),
        name: user.displayName || email,
        color: COLORS[list.length % COLORS.length],
        ...fields
      } as Stored
      delete account.needsSignIn
      list.push(account)
    }
    tokens.set(account.id, {
      token: answer.access_token!,
      expires: Date.now() + (answer.expires_in ?? 3600) * 1000 - 60_000
    })
    save()
    return { ok: true, account: publicInfo(account) }
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err)
    // Asked for the company directory, and the organization hasn't allowed it
    const consent = !!parts.directory && consentRefused((err as { code?: string }).code, error)
    return { ok: false, error, ...(consent ? { consent } : {}) }
  } finally {
    server?.close()
    pending = null
  }
}

export function cancelSignIn(): void {
  pending?.reject(new Error('cancelled'))
  pending?.server.close()
  pending = null
}

/** A calendar's busy time setting as kept, or null to turn it off */
function cleanBusy(v: unknown): BusyBlocking | null {
  if (!v || typeof v !== 'object') return null
  const b = v as Partial<BusyBlocking>
  if (typeof b.calendarHref !== 'string' || !b.calendarHref) return null
  return {
    calendarHref: b.calendarHref,
    title: (typeof b.title === 'string' ? b.title.trim().slice(0, 100) : '') || 'Busy',
    allDay: !!b.allDay
  }
}

/** A Microsoft calendar's busy time from the server's calendars as kept, or null to turn it off */
function cleanBusyInto(v: unknown): MsBusyInto | null {
  if (!v || typeof v !== 'object') return null
  const b = v as Partial<MsBusyInto>
  const from = Array.isArray(b.from)
    ? [...new Set(b.from.filter((h): h is string => typeof h === 'string' && !!h && h.length < 1000))].slice(
        0,
        100
      )
    : []
  if (!from.length) return null
  return {
    from,
    title: (typeof b.title === 'string' ? b.title.trim().slice(0, 100) : '') || 'Busy',
    allDay: !!b.allDay
  }
}

export function updateMicrosoft(id: string, patch: MsAccountPatch): MsAccountInfo[] {
  const a = load().find((x) => x.id === id)
  if (a) {
    if (patch.mode === 'hub' || patch.mode === 'integrated') a.mode = patch.mode
    if (typeof patch.serverId === 'string' && patch.serverId && patch.serverId !== a.serverId) {
      a.serverId = patch.serverId
      // Busy time went into the other server's calendars, or came from them
      delete a.busy
      delete a.busyInto
    }
    if (patch.busy && typeof patch.busy === 'object') {
      const busy = { ...a.busy }
      for (const [calendar, v] of Object.entries(patch.busy)) {
        if (!calendar || calendar.length > 1000) continue
        const clean = cleanBusy(v)
        if (clean) busy[calendar] = clean
        else delete busy[calendar]
      }
      if (Object.keys(busy).length) a.busy = busy
      else delete a.busy
    }
    if (patch.busyInto && typeof patch.busyInto === 'object') {
      const into = { ...a.busyInto }
      for (const [calendar, v] of Object.entries(patch.busyInto)) {
        if (!calendar || calendar.length > 1000) continue
        const clean = cleanBusyInto(v)
        if (clean) into[calendar] = clean
        else delete into[calendar]
      }
      if (Object.keys(into).length) a.busyInto = into
      else delete a.busyInto
    }
    if (typeof patch.name === 'string' && patch.name.trim()) a.name = patch.name.trim().slice(0, 80)
    if (typeof patch.color === 'string' && /^#[0-9a-f]{6}$/i.test(patch.color)) a.color = patch.color
    if (patch.parts && typeof patch.parts === 'object') {
      for (const p of ['mail', 'calendar', 'contacts'] as const)
        if (typeof patch.parts[p] === 'boolean') a.parts[p] = patch.parts[p]
      // Only for a work or school account (Outlook.com has no company directory), known to be one
      if (typeof patch.parts.directory === 'boolean')
        a.parts.directory = patch.parts.directory && personalOf(a) === false
    }
    save()
  }
  return listMicrosoft()
}

export function removeMicrosoft(id: string): MsAccountInfo[] {
  accounts = load().filter((a) => a.id !== id)
  tokens.delete(id)
  for (const k of [...photos.keys()]) if (k.startsWith(`${id}/`)) photos.delete(k)
  save()
  return listMicrosoft()
}

/** The accounts that showed with a server that's gone */
export function removeMicrosoftOf(serverId: string): void {
  if (!load().some((a) => a.serverId === serverId)) return
  accounts = load().filter((a) => a.serverId !== serverId)
  save()
}

// Tokens and Graph

async function accessToken(id: string): Promise<string> {
  const have = tokens.get(id)
  if (have && have.expires > Date.now()) return have.token
  const busy = refreshing.get(id)
  if (busy) return busy
  const run = (async () => {
    const a = load().find((x) => x.id === id)
    if (!a) throw new Error(mt('polish2.microsoft.unknownAccount'))
    if (a.needsSignIn) throw new Error(mt('polish2.microsoft.signInAgain'))
    try {
      const answer = await tokenRequest(a.tenant, {
        client_id: a.clientId,
        grant_type: 'refresh_token',
        refresh_token: decryptSecret(a.refresh.value, a.refresh.encrypted),
        // With openid, an ID token comes too: it tells a personal account from a work one
        scope: [...new Set([...a.scopes, 'openid'])].join(' ')
      })
      if (answer.refresh_token) a.refresh = await encryptSecret(answer.refresh_token)
      const tenantId = tenantOfIdToken(answer.id_token)
      if (tenantId && tenantId !== a.tenantId) {
        a.tenantId = tenantId
        if (personalOf(a)) a.parts.directory = false
        notify?.(listMicrosoft())
      }
      tokens.set(id, {
        token: answer.access_token!,
        expires: Date.now() + (answer.expires_in ?? 3600) * 1000 - 60_000
      })
      writeJson(FILE, { accounts: load() })
      return answer.access_token!
    } catch (err) {
      // The sign-in was taken back or ran out: signing in again is needed (else it's the connection)
      if ((err as { code?: string }).code === 'invalid_grant') {
        a.needsSignIn = true
        save()
        throw new Error(mt('polish2.microsoft.signInAgain'))
      }
      throw err
    }
  })().finally(() => refreshing.delete(id))
  refreshing.set(id, run)
  return run
}

/** Graph's address for a request: a path under it, or a next or delta link it gave (only its own) */
function graphUrl(req: GraphRequest): string {
  const base = graphBase()
  let url: URL
  if (/^https?:\/\//i.test(req.path)) {
    url = new URL(req.path)
    const origin = new URL(base).origin
    if (url.origin !== origin) throw new Error('Not a Microsoft Graph address')
  } else {
    if (!req.path.startsWith('/') || req.path.includes('..')) throw new Error('Invalid Graph path')
    url = new URL(base + req.path)
  }
  for (const [k, v] of Object.entries(req.query ?? {}))
    if (v !== undefined) url.searchParams.set(k, String(v))
  return url.toString()
}

async function rawGraph<T>(
  token: string,
  req: GraphRequest,
  raw?: 'buffer'
): Promise<GraphResponse<T> & { buffer?: Buffer; type?: string }> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    'User-Agent': userAgent(),
    Accept: 'application/json',
    ...(req.headers ?? {})
  }
  let body: string | undefined
  if (req.body !== undefined) {
    if (typeof req.body === 'string') body = req.body
    else {
      body = JSON.stringify(req.body)
      headers['Content-Type'] = 'application/json'
    }
  }
  for (let attempt = 0; ; attempt++) {
    const res = await msSession().fetch(graphUrl(req), { method: req.method, headers, body })
    // Too many requests: once more, after the wait Graph asks for (up to 10 s)
    if (res.status === 429 && attempt === 0) {
      const wait = Math.min(10, Number(res.headers.get('retry-after')) || 2)
      await new Promise((r) => setTimeout(r, wait * 1000))
      continue
    }
    if (raw === 'buffer' && res.ok) {
      return {
        ok: true,
        status: res.status,
        data: null,
        buffer: Buffer.from(await res.arrayBuffer()),
        type: res.headers.get('content-type') ?? undefined
      }
    }
    const text = await res.text()
    let data: unknown = null
    try {
      data = text ? JSON.parse(text) : null
    } catch {
      data = text
    }
    const failure = res.ok
      ? undefined
      : (data as { error?: { message?: string; code?: string } } | null)?.error
    const error = res.ok ? undefined : (failure?.message ?? `HTTP ${res.status}`)
    const code = typeof failure?.code === 'string' && failure.code ? failure.code : undefined
    const retryAfter = res.status === 429 ? retryAfterSeconds(res.headers.get('retry-after')) : undefined
    return {
      ok: res.ok,
      status: res.status,
      data: data as T,
      ...(error ? { error } : {}),
      ...(code ? { code } : {}),
      ...(retryAfter !== undefined ? { retryAfter } : {})
    }
  }
}

/** A request to Graph as the account (a token refreshed when it ran out) */
export async function graph<T = unknown>(id: string, req: GraphRequest): Promise<GraphResponse<T>> {
  const res = await rawGraph<T>(await accessToken(id), req)
  if (res.status === 401) {
    tokens.delete(id)
    return rawGraph<T>(await accessToken(id), req)
  }
  return res
}

/** A request for something that isn't JSON (a message's MIME, a picture) */
async function graphBuffer(id: string, req: GraphRequest): ReturnType<typeof rawGraph> {
  const res = await rawGraph(await accessToken(id), req, 'buffer')
  if (res.status !== 401) return res
  tokens.delete(id)
  return rawGraph(await accessToken(id), req, 'buffer')
}

/** A message as it came (MIME), to read it as any other */
export async function graphMessageSource(id: string, messageId: string): Promise<Buffer> {
  const req: GraphRequest = { method: 'GET', path: `/me/messages/${encodeURIComponent(messageId)}/$value` }
  const res = await graphBuffer(id, req)
  if (!res.buffer)
    throw new Error(
      res.status === 404
        ? mt('polish2.common.messageGone')
        : res.error || mt('polish2.common.messageUnreadable')
    )
  return res.buffer
}

export function knownMicrosoft(id: string): boolean {
  return load().some((a) => a.id === id)
}

// Pictures of the people in the organization's directory: read a few at a time (a list shows many), kept
// an hour (those without one too), as small data: URLs the window can show without a token

const PHOTO_AGE = 60 * 60_000
/** Asked again sooner when reading it failed (throttled, say) */
const PHOTO_RETRY = 5 * 60_000
const PHOTO_KEEP = 1500
const PHOTO_MAX_BYTES = 400_000
const PHOTO_AT_ONCE = 4
const photos = new Map<string, { url: string | null; until: number }>()
const photoRuns = new Map<string, Promise<string | null>>()
let photosBusy = 0
const photoWaiting: (() => void)[] = []

async function oneAtATime<T>(fn: () => Promise<T>): Promise<T> {
  if (photosBusy >= PHOTO_AT_ONCE) await new Promise<void>((r) => photoWaiting.push(r))
  photosBusy++
  try {
    return await fn()
  } finally {
    photosBusy--
    photoWaiting.shift()?.()
  }
}

/** A picture's type, from what it says or its first bytes */
const imageType = (buf: Buffer, said?: string): string | null => {
  if (said && /^image\/(jpeg|png|gif|webp)$/i.test(said.split(';')[0].trim()))
    return said.split(';')[0].trim()
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg'
  if (buf.subarray(0, 4).toString('latin1') === '\x89PNG') return 'image/png'
  return null
}

export function graphPhoto(id: string, userId: string): Promise<string | null> {
  const key = `${id}/${userId}`
  const had = photos.get(key)
  if (had && had.until > Date.now()) return Promise.resolve(had.url)
  const busy = photoRuns.get(key)
  if (busy) return busy
  const run = oneAtATime(async () => {
    const user = encodeURIComponent(userId)
    let url: string | null = null
    let keep = PHOTO_AGE
    try {
      // A small one; someone whose picture is only in the directory (no mailbox) has just the original.
      // "ImageNotFound" is someone without a picture: not asked again
      let res = await graphBuffer(id, { method: 'GET', path: `/users/${user}/photos/96x96/$value` })
      const code = (res.data as { error?: { code?: string } } | null)?.error?.code
      if (res.status === 404 && code !== 'ImageNotFound')
        res = await graphBuffer(id, { method: 'GET', path: `/users/${user}/photo/$value` })
      const type = res.buffer ? imageType(res.buffer, res.type) : null
      if (res.buffer && type && res.buffer.length <= PHOTO_MAX_BYTES)
        url = `data:${type};base64,${res.buffer.toString('base64')}`
      else if (res.status !== 404 && !res.ok) keep = PHOTO_RETRY
    } catch {
      keep = PHOTO_RETRY
    }
    photos.delete(key)
    photos.set(key, { url, until: Date.now() + keep })
    while (photos.size > PHOTO_KEEP) photos.delete(photos.keys().next().value!)
    return url
  }).finally(() => photoRuns.delete(key))
  photoRuns.set(key, run)
  return run
}
