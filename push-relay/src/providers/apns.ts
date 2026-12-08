// Apple Push Notification service, HTTP/2 provider API with token-based authentication
// (https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns).
//
// NOT YET TESTED AGAINST APPLE: written to Apple's documentation and tested against the mock in
// test/mocks/apns-mock.ts only, because the Apple Developer account doesn't exist yet.
//
// What goes to Apple per push: the device token, the app's topic, the push type, and the payload below
// (the encrypted subject and the server's signature, plus a fixed placeholder text for alerts).

import http2 from 'node:http2'
import { createPrivateKey } from 'node:crypto'
import type { KeyObject } from 'node:crypto'
import type { ApnsEnvironment, PushTarget } from '../pushtoken.ts'
import { signJwt } from './jwt.ts'
import type { Provider, PushMessage, SendResult } from './types.ts'

export interface ApnsConfig {
  /** Contents of the AuthKey_XXXXXXXXXX.p8 file */
  keyPem: string
  keyId: string
  teamId: string
  /** The app's bundle ID; VoIP pushes go to `${topic}.voip` */
  topic: string
  /** Environments this relay accepts devices for */
  environments: ApnsEnvironment[]
  /** Base URLs; tests point these at the mock */
  urls: Record<ApnsEnvironment, string>
  /** Shown if the app's Notification Service Extension can't run (it replaces it with the real text) */
  alertBody: string
  alertExpirationSeconds: number
  voipExpirationSeconds: number
  backgroundExpirationSeconds: number
  requestTimeoutMs: number
  /** Extra CA (PEM) for the APNs connection; only for tests against a TLS mock */
  ca?: string
}

export const APNS_URLS: Record<ApnsEnvironment, string> = {
  production: 'https://api.push.apple.com',
  sandbox: 'https://api.sandbox.push.apple.com'
}

export interface ApnsRequest {
  token: string
  headers: Record<string, string>
  payload: Record<string, unknown>
}

/**
 * Builds the APNs request for one push. Pure, so the exact wire format is unit-tested.
 *
 * - alert: a visible notification with `mutable-content`, so the app's Notification Service Extension
 *   decrypts `subject` and replaces the placeholder text before it is shown.
 * - background: the server's silent "delete" pushes (`content-available`, priority 5 as Apple requires).
 * - voip: incoming calls, to the PushKit token and the `.voip` topic, when the app registered one;
 *   otherwise the call goes out as an alert, which the app shows as a notification.
 */
export function buildApnsRequest(
  target: Extract<PushTarget, { platform: 'apns' }>,
  message: PushMessage,
  config: Pick<
    ApnsConfig,
    'topic' | 'alertBody' | 'alertExpirationSeconds' | 'voipExpirationSeconds' | 'backgroundExpirationSeconds'
  >,
  nowSeconds: number
): ApnsRequest {
  const custom = { subject: message.subject, signature: message.signature }
  const expiration = (seconds: number) => String(seconds > 0 ? nowSeconds + seconds : 0)

  if (message.type === 'voip' && target.voipToken) {
    return {
      token: target.voipToken,
      headers: {
        'apns-topic': `${config.topic}.voip`,
        'apns-push-type': 'voip',
        'apns-priority': '10',
        'apns-expiration': expiration(config.voipExpirationSeconds)
      },
      payload: { aps: {}, ...custom }
    }
  }

  if (message.type === 'background') {
    return {
      token: target.token,
      headers: {
        'apns-topic': config.topic,
        'apns-push-type': 'background',
        'apns-priority': '5',
        'apns-expiration': expiration(config.backgroundExpirationSeconds)
      },
      payload: { aps: { 'content-available': 1 }, ...custom }
    }
  }

  // alert, and voip for devices without a PushKit token
  const urgent = message.priority === 'high' || message.type === 'voip'
  return {
    token: target.token,
    headers: {
      'apns-topic': config.topic,
      'apns-push-type': 'alert',
      'apns-priority': urgent ? '10' : '5',
      'apns-expiration': expiration(config.alertExpirationSeconds)
    },
    payload: {
      aps: { alert: { body: config.alertBody }, sound: 'default', 'mutable-content': 1 },
      ...custom
    }
  }
}

/** Maps an APNs response to the relay's outcome (Apple's table of status codes and reasons). */
export function classifyApnsResponse(status: number, reason: string | undefined): SendResult {
  if (status === 200) return { ok: true }
  const detail = reason ? `${status} ${reason}` : String(status)
  if (status === 410) return { ok: false, reason: 'unregistered', detail }
  if (status === 400 && (reason === 'BadDeviceToken' || reason === 'ExpiredToken')) {
    return { ok: false, reason: 'unregistered', detail }
  }
  if (status === 429) return { ok: false, reason: 'rate-limited', detail }
  if (status >= 500) return { ok: false, reason: 'unavailable', detail }
  return { ok: false, reason: 'rejected', detail }
}

/** Apple wants a new provider token at most every 20 minutes and refuses ones older than an hour. */
const TOKEN_LIFETIME_MS = 40 * 60 * 1000

/**
 * Requests on one connection at once. APNs announces its limit in its SETTINGS (it starts low and raises
 * it once a request has gone through); sending more than that gets the extra ones refused, so they wait
 * here instead. Until the SETTINGS arrive, one at a time.
 */
const MAX_STREAMS = 1000
const STREAMS_BEFORE_SETTINGS = 1
/** A request refused before APNs handled it (the stream limit, a connection going away) is tried again */
const ATTEMPTS = 3

interface Lane {
  active: number
  waiting: (() => void)[]
}

type Posted = { result: SendResult; again: boolean }

export class ApnsProvider implements Provider {
  readonly name = 'apns'
  private readonly key: KeyObject
  private jwt: { value: string; at: number } | null = null
  private readonly sessions = new Map<ApnsEnvironment, http2.ClientHttp2Session>()
  private readonly lanes = new Map<ApnsEnvironment, Lane>()
  private readonly settled = new WeakSet<http2.ClientHttp2Session>()

  private readonly config: ApnsConfig

  private readonly now: () => number

  constructor(config: ApnsConfig, now: () => number = Date.now) {
    this.config = config
    this.now = now
    this.key = createPrivateKey({ key: config.keyPem, format: 'pem' })
    if (this.key.asymmetricKeyType !== 'ec') throw new Error('The APNs key must be the .p8 (EC P-256) key')
  }

  private providerToken(force = false): string {
    const now = this.now()
    if (!force && this.jwt && now - this.jwt.at < TOKEN_LIFETIME_MS) return this.jwt.value
    const value = signJwt(
      { kid: this.config.keyId },
      { iss: this.config.teamId, iat: Math.floor(now / 1000) },
      this.key,
      'ES256'
    )
    this.jwt = { value, at: now }
    return value
  }

  private session(environment: ApnsEnvironment): http2.ClientHttp2Session {
    const existing = this.sessions.get(environment)
    if (existing && !existing.closed && !existing.destroyed) return existing
    const session = http2.connect(this.config.urls[environment], this.config.ca ? { ca: this.config.ca } : {})
    const forget = () => {
      if (this.sessions.get(environment) === session) this.sessions.delete(environment)
    }
    session.on('error', forget)
    session.on('goaway', forget)
    session.on('close', forget)
    // APNs's limit on streams at once arrived (or changed): let waiting requests go
    session.on('remoteSettings', () => {
      this.settled.add(session)
      this.pump(environment)
    })
    this.sessions.set(environment, session)
    return session
  }

  private lane(environment: ApnsEnvironment): Lane {
    let lane = this.lanes.get(environment)
    if (!lane) this.lanes.set(environment, (lane = { active: 0, waiting: [] }))
    return lane
  }

  /** How many requests may be on the connection at once, as APNs has announced it */
  private limit(environment: ApnsEnvironment): number {
    const session = this.sessions.get(environment)
    if (!session || !this.settled.has(session)) return STREAMS_BEFORE_SETTINGS
    const announced = session.remoteSettings.maxConcurrentStreams ?? MAX_STREAMS
    return Math.max(1, Math.min(announced, MAX_STREAMS))
  }

  private pump(environment: ApnsEnvironment): void {
    const lane = this.lane(environment)
    while (lane.waiting.length && lane.active < this.limit(environment)) {
      lane.active++
      lane.waiting.shift()!()
    }
  }

  /** Runs one request when the connection has room for it */
  private async inLane<T>(environment: ApnsEnvironment, run: () => Promise<T>): Promise<T> {
    const lane = this.lane(environment)
    // Opens the connection first, so its SETTINGS are on their way while this waits
    try {
      this.session(environment)
    } catch {
      // post() reports it
    }
    await new Promise<void>((go) => {
      lane.waiting.push(go)
      this.pump(environment)
    })
    try {
      return await run()
    } finally {
      lane.active--
      this.pump(environment)
    }
  }

  async send(target: PushTarget, message: PushMessage): Promise<SendResult> {
    if (target.platform !== 'apns') return { ok: false, reason: 'not-configured' }
    if (!this.config.environments.includes(target.environment)) {
      return { ok: false, reason: 'not-configured', detail: `APNs ${target.environment} is not enabled` }
    }
    const request = buildApnsRequest(target, message, this.config, Math.floor(this.now() / 1000))
    let freshToken = false
    let result: SendResult = { ok: false, reason: 'unavailable' }
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      const posted = await this.inLane(target.environment, () =>
        this.post(target.environment, request, freshToken)
      )
      result = posted.result
      if (!result.ok && !freshToken && result.detail?.startsWith('403 ExpiredProviderToken')) {
        freshToken = true
        continue
      }
      if (!posted.again) break
    }
    return result
  }

  private post(environment: ApnsEnvironment, request: ApnsRequest, freshToken: boolean): Promise<Posted> {
    return new Promise((resolve) => {
      let session: http2.ClientHttp2Session
      try {
        session = this.session(environment)
      } catch (err) {
        resolve({
          result: { ok: false, reason: 'unavailable', detail: (err as Error).message },
          again: false
        })
        return
      }
      const body = Buffer.from(JSON.stringify(request.payload))
      const stream = session.request({
        ':method': 'POST',
        ':path': `/3/device/${request.token}`,
        authorization: `bearer ${this.providerToken(freshToken)}`,
        'content-type': 'application/json',
        'content-length': String(body.length),
        ...request.headers
      })
      let status = 0
      const chunks: Buffer[] = []
      let settled = false
      const done = (result: SendResult, again = false) => {
        if (settled) return
        settled = true
        resolve({ result, again })
      }
      // Refused before APNs looked at it: nothing was delivered, so it can be sent again
      const refused = (detail: string) => done({ ok: false, reason: 'unavailable', detail }, true)
      stream.setTimeout(this.config.requestTimeoutMs, () => {
        stream.close(http2.constants.NGHTTP2_CANCEL)
        done({ ok: false, reason: 'unavailable', detail: 'timeout' })
      })
      stream.on('response', (headers) => {
        status = Number(headers[':status'] ?? 0)
      })
      stream.on('data', (c: Buffer) => {
        if (chunks.length < 16) chunks.push(c)
      })
      stream.on('end', () => {
        let reason: string | undefined
        if (chunks.length) {
          try {
            reason = (JSON.parse(Buffer.concat(chunks).toString('utf8')) as { reason?: string }).reason
          } catch {
            reason = undefined
          }
        }
        if (!status) return refused('no answer on the stream')
        done(classifyApnsResponse(status, reason))
      })
      stream.on('close', () => {
        if (stream.rstCode === http2.constants.NGHTTP2_REFUSED_STREAM) refused('stream refused')
        else if (!status) refused(`stream closed (${stream.rstCode})`)
      })
      stream.on('error', (err) => {
        const code = (err as NodeJS.ErrnoException).code ?? ''
        if (
          !status &&
          /REFUSED_STREAM|GOAWAY|INVALID_SESSION|SESSION_ERROR|STREAM_CANCEL/.test(`${code} ${err.message}`)
        )
          refused(err.message)
        else done({ ok: false, reason: 'unavailable', detail: err.message })
      })
      stream.end(body)
    })
  }

  async close(): Promise<void> {
    await Promise.all(
      [...this.sessions.values()].map(
        (s) =>
          new Promise<void>((resolve) => {
            if (s.closed || s.destroyed) return resolve()
            s.close(() => resolve())
            setTimeout(() => {
              s.destroy()
              resolve()
            }, 2000).unref()
          })
      )
    )
    this.sessions.clear()
  }
}
