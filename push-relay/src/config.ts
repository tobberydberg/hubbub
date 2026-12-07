// Configuration from environment variables; secrets (APNs key, FCM service account, Redis password) from
// mounted files. Every variable is listed in README.md. Invalid configuration stops the relay at start.

import { readFileSync } from 'node:fs'
import type { LogLevel } from './log.ts'
import type { ApnsEnvironment } from './pushtoken.ts'
import type { RateLimit } from './ratelimit.ts'
import { APNS_URLS } from './providers/apns.ts'

export type ProviderMode = 'off' | 'fake' | 'live'

export interface Config {
  host: string
  port: number
  adminPort: number
  basePath: string
  logLevel: LogLevel
  logClientIp: boolean
  maxBodyBytes: number
  maxNotificationsPerRequest: number
  requestTimeoutMs: number
  shutdownDelayMs: number
  shutdownTimeoutMs: number
  trustedProxies: string[]
  allowedServers: string[]
  subscriptionKeys: string[]
  rates: {
    notificationsPerSource: RateLimit
    registrationsPerSource: RateLimit
    pushesPerDevice: RateLimit
    registrationsPerDevice: RateLimit
  }
  store:
    { kind: 'memory' } | { kind: 'redis'; url: string; password?: string; ca?: string; keyPrefix: string }
  deviceTtlMs: number
  maxRecordsPerDevice: number
  legacyTokens: false | ApnsEnvironment
  sendConcurrency: number
  providerTimeoutMs: number
  apns:
    | { mode: 'off' | 'fake' }
    | {
        mode: 'live'
        keyPem: string
        keyId: string
        teamId: string
        topic: string
        environments: ApnsEnvironment[]
        urls: Record<ApnsEnvironment, string>
        alertBody: string
        alertExpirationSeconds: number
        voipExpirationSeconds: number
        backgroundExpirationSeconds: number
        ca?: string
      }
  fcm:
    | { mode: 'off' | 'fake' }
    | {
        mode: 'live'
        serviceAccountJson: string
        projectId?: string
        apiUrl: string
        tokenUrl?: string
        alertTtlSeconds: number
        voipTtlSeconds: number
        backgroundTtlSeconds: number
      }
}

export class ConfigError extends Error {}

type Env = Record<string, string | undefined>

class Reader {
  private readonly env: Env

  constructor(env: Env) {
    this.env = env
  }

  str(name: string, fallback: string): string {
    const v = this.env[name]
    return v === undefined || v.trim() === '' ? fallback : v.trim()
  }

  optional(name: string): string | undefined {
    const v = this.env[name]
    return v === undefined || v.trim() === '' ? undefined : v.trim()
  }

  required(name: string, why: string): string {
    const v = this.optional(name)
    if (v === undefined) throw new ConfigError(`${name} is required ${why}`)
    return v
  }

  int(name: string, fallback: number, min: number, max: number): number {
    const raw = this.optional(name)
    if (raw === undefined) return fallback
    const n = Number(raw)
    if (!Number.isInteger(n) || n < min || n > max) {
      throw new ConfigError(`${name} must be a whole number from ${min} to ${max}`)
    }
    return n
  }

  bool(name: string, fallback: boolean): boolean {
    const raw = this.optional(name)?.toLowerCase()
    if (raw === undefined) return fallback
    if (['1', 'true', 'yes', 'on'].includes(raw)) return true
    if (['0', 'false', 'no', 'off'].includes(raw)) return false
    throw new ConfigError(`${name} must be true or false`)
  }

  oneOf<T extends string>(name: string, fallback: T, values: readonly T[]): T {
    const raw = this.str(name, fallback)
    if (!(values as readonly string[]).includes(raw)) {
      throw new ConfigError(`${name} must be one of: ${values.join(', ')}`)
    }
    return raw as T
  }

  list(name: string): string[] {
    return (this.optional(name) ?? '')
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean)
  }

  file(name: string, why: string): string {
    const path = this.required(name, why)
    try {
      return readFileSync(path, 'utf8')
    } catch (err) {
      throw new ConfigError(
        `${name}: cannot read ${path} (${(err as NodeJS.ErrnoException).code ?? 'error'})`
      )
    }
  }

  optionalFile(name: string): string | undefined {
    return this.optional(name) === undefined ? undefined : this.file(name, '')
  }

  rate(prefix: string, perMinute: number, burst: number): RateLimit {
    return {
      perMinute: this.int(`${prefix}_PER_MINUTE`, perMinute, 0, 10_000_000),
      burst: this.int(`${prefix}_BURST`, burst, 1, 10_000_000)
    }
  }
}

const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const
const MODES = ['off', 'fake', 'live'] as const

export function loadConfig(env: Env = process.env): Config {
  const r = new Reader(env)

  const basePath = r.str('BASE_PATH', '').replace(/\/+$/, '')
  if (basePath !== '' && !/^\/[A-Za-z0-9._~\-/]*$/.test(basePath)) {
    throw new ConfigError('BASE_PATH must start with / and contain only URL path characters')
  }

  const storeKind = r.oneOf('STORE', 'memory', ['memory', 'redis'] as const)
  const store: Config['store'] =
    storeKind === 'memory'
      ? { kind: 'memory' }
      : {
          kind: 'redis',
          url: r.required('REDIS_URL', 'when STORE=redis'),
          password: r.optionalFile('REDIS_PASSWORD_FILE')?.trim(),
          ca: r.optionalFile('REDIS_CA_FILE'),
          keyPrefix: r.str('REDIS_KEY_PREFIX', 'hubbub-relay:')
        }
  if (store.kind === 'redis' && !/^rediss?:\/\//.test(store.url)) {
    throw new ConfigError('REDIS_URL must start with redis:// or rediss://')
  }

  const legacy = r.oneOf('LEGACY_TOKENS', 'off', ['off', 'production', 'sandbox'] as const)

  const apnsMode = r.oneOf<ProviderMode>('APNS_MODE', 'fake', MODES)
  let apns: Config['apns'] = { mode: apnsMode === 'live' ? 'off' : apnsMode }
  if (apnsMode === 'live') {
    const why = 'when APNS_MODE=live'
    const environments = r.list('APNS_ENVIRONMENTS')
    const envs = (environments.length ? environments : ['production']) as ApnsEnvironment[]
    for (const e of envs) {
      if (e !== 'production' && e !== 'sandbox') {
        throw new ConfigError('APNS_ENVIRONMENTS may contain production and sandbox')
      }
    }
    const keyId = r.required('APNS_KEY_ID', why)
    const teamId = r.required('APNS_TEAM_ID', why)
    if (!/^[A-Z0-9]{10}$/.test(keyId)) throw new ConfigError('APNS_KEY_ID must be the 10-character key ID')
    if (!/^[A-Z0-9]{10}$/.test(teamId)) throw new ConfigError('APNS_TEAM_ID must be the 10-character team ID')
    const topic = r.required('APNS_TOPIC', why)
    if (!/^[A-Za-z0-9.-]+$/.test(topic)) throw new ConfigError('APNS_TOPIC must be a bundle ID')
    apns = {
      mode: 'live',
      keyPem: r.file('APNS_KEY_FILE', why),
      keyId,
      teamId,
      topic,
      environments: envs,
      urls: {
        production: r.str('APNS_PRODUCTION_URL', APNS_URLS.production),
        sandbox: r.str('APNS_SANDBOX_URL', APNS_URLS.sandbox)
      },
      alertBody: r.str('APNS_ALERT_BODY', 'New notification'),
      alertExpirationSeconds: r.int('APNS_ALERT_EXPIRATION_SECONDS', 86_400, 0, 30 * 86_400),
      voipExpirationSeconds: r.int('APNS_VOIP_EXPIRATION_SECONDS', 30, 0, 86_400),
      backgroundExpirationSeconds: r.int('APNS_BACKGROUND_EXPIRATION_SECONDS', 3600, 0, 30 * 86_400),
      ca: r.optionalFile('APNS_CA_FILE')
    }
  }

  const fcmMode = r.oneOf<ProviderMode>('FCM_MODE', 'off', MODES)
  let fcm: Config['fcm'] = { mode: fcmMode === 'live' ? 'off' : fcmMode }
  if (fcmMode === 'live') {
    fcm = {
      mode: 'live',
      serviceAccountJson: r.file('FCM_SERVICE_ACCOUNT_FILE', 'when FCM_MODE=live'),
      projectId: r.optional('FCM_PROJECT_ID'),
      apiUrl: r.str('FCM_API_URL', 'https://fcm.googleapis.com'),
      tokenUrl: r.optional('FCM_TOKEN_URL'),
      alertTtlSeconds: r.int('FCM_ALERT_TTL_SECONDS', 86_400, 0, 28 * 86_400),
      voipTtlSeconds: r.int('FCM_VOIP_TTL_SECONDS', 30, 0, 86_400),
      backgroundTtlSeconds: r.int('FCM_BACKGROUND_TTL_SECONDS', 3600, 0, 28 * 86_400)
    }
  }

  const subscriptionKeys = (r.optionalFile('SUBSCRIPTION_KEYS_FILE') ?? '')
    .split('\n')
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('#'))

  return {
    host: r.str('HOST', '0.0.0.0'),
    port: r.int('PORT', 8080, 0, 65535),
    adminPort: r.int('ADMIN_PORT', 9090, 0, 65535),
    basePath,
    logLevel: r.oneOf('LOG_LEVEL', 'info', LOG_LEVELS),
    logClientIp: r.bool('LOG_CLIENT_IP', false),
    maxBodyBytes: r.int('MAX_BODY_BYTES', 2 * 1024 * 1024, 1024, 64 * 1024 * 1024),
    maxNotificationsPerRequest: r.int('MAX_NOTIFICATIONS_PER_REQUEST', 1000, 1, 100_000),
    requestTimeoutMs: r.int('REQUEST_TIMEOUT_MS', 30_000, 1000, 600_000),
    shutdownDelayMs: r.int('SHUTDOWN_DELAY_SECONDS', 5, 0, 300) * 1000,
    shutdownTimeoutMs: r.int('SHUTDOWN_TIMEOUT_SECONDS', 20, 1, 600) * 1000,
    trustedProxies: r.list('TRUSTED_PROXIES'),
    allowedServers: r.list('ALLOWED_SERVERS'),
    subscriptionKeys,
    rates: {
      notificationsPerSource: r.rate('RATE_NOTIFICATIONS_PER_SOURCE', 6000, 3000),
      registrationsPerSource: r.rate('RATE_REGISTRATIONS_PER_SOURCE', 60, 30),
      pushesPerDevice: r.rate('RATE_PUSHES_PER_DEVICE', 120, 60),
      registrationsPerDevice: r.rate('RATE_REGISTRATIONS_PER_DEVICE', 10, 10)
    },
    store,
    deviceTtlMs: r.int('DEVICE_TTL_DAYS', 90, 1, 3650) * 86_400_000,
    maxRecordsPerDevice: r.int('MAX_RECORDS_PER_DEVICE', 4, 1, 100),
    legacyTokens: legacy === 'off' ? false : legacy,
    sendConcurrency: r.int('SEND_CONCURRENCY', 32, 1, 10_000),
    providerTimeoutMs: r.int('PROVIDER_TIMEOUT_MS', 10_000, 100, 120_000),
    apns,
    fcm
  }
}
