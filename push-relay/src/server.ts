// HTTP: the public server (the contract's three endpoints) and the admin server (health, readiness and
// metrics, on its own port so it isn't published through the ingress).

import http from 'node:http'
import type { BlockList } from 'node:net'
import { timingSafeEqual } from 'node:crypto'
import {
  ContractError,
  notificationEntries,
  parseDeviceRegistration,
  parseDeviceRemoval
} from './contract.ts'
import type { Fields } from './contract.ts'
import type { Logger } from './log.ts'
import type { Metrics } from './metrics.ts'
import { clientIp } from './network.ts'
import type { ServerAllowList } from './network.ts'
import type { RateLimiter } from './ratelimit.ts'
import { StoreUnavailableError } from './relay.ts'
import type { Answer, Relay } from './relay.ts'
import type { DeviceStore } from './store/types.ts'

export interface PublicServerOptions {
  relay: Relay
  log: Logger
  metrics: Metrics
  basePath: string
  maxBodyBytes: number
  requestTimeoutMs: number
  logClientIp: boolean
  trustedProxies: BlockList | null
  allowList: ServerAllowList
  subscriptionKeys: string[]
  notificationLimiter: RateLimiter
  registrationLimiter: RateLimiter
}

class HttpError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string) {
    super(code)
    this.status = status
    this.code = code
  }
}

function send(res: http.ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  })
  res.end(text)
}

/** Reads the body up to `max` bytes; larger bodies are refused without reading them all. */
function readBody(req: http.IncomingMessage, max: number): Promise<Buffer> {
  const declared = Number(req.headers['content-length'] ?? 0)
  if (declared > max) return Promise.reject(new HttpError(413, 'BODY_TOO_LARGE'))
  const encoding = req.headers['content-encoding']
  if (encoding && encoding !== 'identity') return Promise.reject(new HttpError(415, 'UNSUPPORTED_ENCODING'))
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (c: Buffer) => {
      if (size > max) return
      size += c.length
      if (size > max) {
        // The answer closes the connection, which discards the rest
        reject(new HttpError(413, 'BODY_TOO_LARGE'))
        chunks.length = 0
        return
      }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

function addField(fields: Fields, key: string, value: string): void {
  const list = fields.get(key)
  if (list) list.push(value)
  else fields.set(key, [value])
}

/** Form fields from the query string and the body (form-encoded or JSON). */
export function parseFields(contentType: string | undefined, body: Buffer, query: URLSearchParams): Fields {
  const fields: Fields = new Map()
  for (const [k, v] of query) addField(fields, k, v)
  if (body.length === 0) return fields
  const type = (contentType ?? 'application/x-www-form-urlencoded').split(';')[0]!.trim().toLowerCase()
  if (type === 'application/x-www-form-urlencoded') {
    for (const [k, v] of new URLSearchParams(body.toString('utf8'))) addField(fields, k, v)
    return fields
  }
  if (type === 'application/json') {
    let parsed: unknown
    try {
      parsed = JSON.parse(body.toString('utf8'))
    } catch {
      throw new HttpError(400, 'INVALID_JSON')
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new HttpError(400, 'INVALID_JSON')
    }
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string') addField(fields, k, v)
      else if (Array.isArray(v))
        for (const item of v) addField(fields, k, typeof item === 'string' ? item : JSON.stringify(item))
    }
    return fields
  }
  throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE')
}

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

type Route = 'devices' | 'notifications' | 'root' | 'other'

export function createPublicServer(o: PublicServerOptions): http.Server {
  const routeOf = (path: string): Route => {
    if (!path.startsWith(o.basePath)) return 'other'
    const rest = path.slice(o.basePath.length).replace(/\/+$/, '')
    if (rest === '/devices') return 'devices'
    if (rest === '/notifications') return 'notifications'
    if (rest === '') return 'root'
    return 'other'
  }

  const serverAllowed = (ip: string, req: http.IncomingMessage): boolean => {
    const open = o.allowList.open && o.subscriptionKeys.length === 0
    if (open || (!o.allowList.open && o.allowList.allows(ip))) return true
    const key = req.headers['x-nextcloud-subscription-key']
    return typeof key === 'string' && o.subscriptionKeys.some((k) => sameSecret(k, key))
  }

  const handle = async (req: http.IncomingMessage, res: http.ServerResponse, route: Route, ip: string) => {
    const url = new URL(req.url ?? '/', 'http://relay')
    const method = req.method ?? 'GET'

    if (route === 'root' && (method === 'GET' || method === 'HEAD')) {
      return send(res, 200, { service: 'hubbub-push-relay' })
    }
    if (route === 'devices' && (method === 'POST' || method === 'DELETE')) {
      if (!o.registrationLimiter.take(ip)) {
        o.metrics.rateLimited.inc({ scope: 'source_registration' })
        throw new HttpError(429, 'TOO_MANY_REQUESTS')
      }
      const fields = parseFields(
        req.headers['content-type'],
        await readBody(req, 16 * 1024),
        url.searchParams
      )
      let answer: Answer
      try {
        answer =
          method === 'POST'
            ? await o.relay.registerDevice(parseDeviceRegistration(fields))
            : await o.relay.unregisterDevice(parseDeviceRemoval(fields))
      } catch (err) {
        if (err instanceof ContractError) {
          o.metrics.registrations.inc({ result: 'malformed' })
          throw new HttpError(400, err.code)
        }
        throw err
      }
      return send(res, answer.status, answer.body)
    }
    if (route === 'notifications' && method === 'POST') {
      if (!serverAllowed(ip, req)) {
        o.metrics.notifications.inc({ outcome: 'server_not_allowed' })
        throw new HttpError(403, 'SERVER_NOT_ALLOWED')
      }
      const fields = parseFields(
        req.headers['content-type'],
        await readBody(req, o.maxBodyBytes),
        new URLSearchParams()
      )
      const entries = notificationEntries(fields)
      if (!o.notificationLimiter.take(ip, Math.max(1, entries.length))) {
        o.metrics.rateLimited.inc({ scope: 'source_notifications' })
        throw new HttpError(429, 'TOO_MANY_REQUESTS')
      }
      try {
        return send(res, 200, await o.relay.handleNotifications(entries))
      } catch (err) {
        if (err instanceof ContractError) throw new HttpError(413, err.code)
        throw err
      }
    }
    if (route === 'other') throw new HttpError(404, 'NOT_FOUND')
    res.setHeader('allow', route === 'root' ? 'GET, HEAD' : route === 'devices' ? 'POST, DELETE' : 'POST')
    throw new HttpError(405, 'METHOD_NOT_ALLOWED')
  }

  const server = http.createServer((req, res) => {
    const started = performance.now()
    const path = new URL(req.url ?? '/', 'http://relay').pathname
    const route = routeOf(path)
    const ip = clientIp(
      req.socket.remoteAddress,
      req.headers['x-forwarded-for'] as string | undefined,
      o.trustedProxies
    )
    o.metrics.inFlight.inc()
    res.on('close', () => {
      o.metrics.inFlight.dec()
      const seconds = (performance.now() - started) / 1000
      o.metrics.httpRequests.inc({ route, method: req.method ?? '', status: String(res.statusCode) })
      o.metrics.httpDuration.observe(seconds, { route })
      o.log.debug('request', {
        method: req.method,
        route,
        status: res.statusCode,
        ms: Math.round(seconds * 1000),
        ...(o.logClientIp ? { ip } : {})
      })
    })
    handle(req, res, route, ip).catch((err: unknown) => {
      if (res.headersSent) return
      if (err instanceof HttpError) {
        if (err.status === 413) res.setHeader('connection', 'close')
        return send(res, err.status, { message: err.code })
      }
      if (err instanceof StoreUnavailableError) {
        res.setHeader('retry-after', '30')
        return send(res, 503, { message: 'STORE_UNAVAILABLE' })
      }
      o.log.error('request failed', { route, error: err as Error })
      send(res, 500, { message: 'INTERNAL_ERROR' })
    })
  })
  server.requestTimeout = o.requestTimeoutMs
  server.headersTimeout = Math.min(10_000, o.requestTimeoutMs)
  // Longer than the idle timeouts of common load balancers, so they close idle connections first
  server.keepAliveTimeout = 65_000
  server.maxHeadersCount = 64
  return server
}

export interface AdminServerOptions {
  metrics: Metrics
  store: DeviceStore
  isReady: () => boolean
}

export function createAdminServer(o: AdminServerOptions): http.Server {
  return http.createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://relay').pathname
    if (req.method !== 'GET' && req.method !== 'HEAD')
      return send(res, 405, { message: 'METHOD_NOT_ALLOWED' })
    if (path === '/healthz') return send(res, 200, { status: 'ok' })
    if (path === '/readyz') {
      if (!o.isReady()) return send(res, 503, { status: 'shutting down' })
      const timeout = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('timeout')), 1500).unref()
      )
      Promise.race([o.store.ping(), timeout]).then(
        () => send(res, 200, { status: 'ready' }),
        () => send(res, 503, { status: 'store unavailable' })
      )
      return
    }
    if (path === '/metrics') {
      const text = o.metrics.registry.render()
      res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' })
      return res.end(text)
    }
    send(res, 404, { message: 'NOT_FOUND' })
  })
}
