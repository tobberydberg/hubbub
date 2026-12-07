// What the relay does with the three requests of the contract (see contract.ts). The HTTP layer
// (server.ts) turns requests into calls here and the results back into responses.

import { ContractError, parseNotification } from './contract.ts'
import type {
  DeviceRegistration,
  DeviceRemoval,
  NotificationItem,
  NotificationsResponse
} from './contract.ts'
import {
  keyFingerprint,
  parseUserPublicKey,
  sha512Hex,
  verifyDeviceIdentifier,
  verifyNotification
} from './crypto.ts'
import { deviceRef } from './log.ts'
import type { Logger } from './log.ts'
import type { Metrics } from './metrics.ts'
import { parsePushToken } from './pushtoken.ts'
import type { ApnsEnvironment, PushTarget } from './pushtoken.ts'
import type { Provider } from './providers/types.ts'
import type { RateLimiter } from './ratelimit.ts'
import type { DeviceRecord, DeviceStore } from './store/types.ts'

export interface RelayOptions {
  store: DeviceStore
  /** The provider for a device, or null if the relay doesn't serve that platform or environment */
  route: (target: PushTarget) => Provider | null
  log: Logger
  metrics: Metrics
  /** Accept the Talk apps' untyped push tokens (APNs ones then go to this environment) */
  legacyTokens: false | ApnsEnvironment
  /** Records kept per deviceIdentifier (see store/types.ts) */
  maxRecordsPerDevice: number
  maxNotificationsPerRequest: number
  /** Pushes per device */
  deviceLimiter: RateLimiter
  /** Registrations and removals per deviceIdentifier */
  registrationLimiter: RateLimiter
  /** Pushes in flight at once per request */
  sendConcurrency: number
  now?: () => number
}

export interface Answer {
  status: number
  body: Record<string, unknown>
}

/** The store failed; the request can be retried, and nothing may be reported as unknown. */
export class StoreUnavailableError extends Error {}

/** A verified push marks its record as used at most this often, to keep store writes down. */
const TOUCH_INTERVAL_MS = 60 * 60 * 1000

async function forEachLimited<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) await fn(items[next++]!)
  })
  await Promise.all(workers)
}

export class Relay {
  private readonly now: () => number

  private readonly o: RelayOptions

  constructor(o: RelayOptions) {
    this.o = o
    this.now = o.now ?? Date.now
  }

  private storeError(operation: string, err: unknown): StoreUnavailableError {
    this.o.metrics.storeErrors.inc({ operation })
    this.o.log.error('device store failed', { operation, error: err as Error })
    return new StoreUnavailableError('device store unavailable')
  }

  private registrationResult(result: string): void {
    this.o.metrics.registrations.inc({ result })
  }

  /** POST /devices */
  async registerDevice(reg: DeviceRegistration): Promise<Answer> {
    const key = parseUserPublicKey(reg.userPublicKey)
    if (!key) {
      this.registrationResult('invalid_key')
      return { status: 400, body: { message: 'INVALID_USER_PUBLIC_KEY' } }
    }
    if (!verifyDeviceIdentifier(reg.deviceIdentifier, reg.deviceIdentifierSignature, key)) {
      this.registrationResult('invalid_signature')
      return { status: 400, body: { message: 'INVALID_SIGNATURE' } }
    }
    const target = parsePushToken(reg.pushToken, { legacy: this.o.legacyTokens })
    if (!target) {
      this.registrationResult('invalid_push_token')
      return { status: 400, body: { message: 'INVALID_PUSH_TOKEN' } }
    }
    if (!this.o.route(target)) {
      this.registrationResult('unsupported_platform')
      return { status: 400, body: { message: 'PLATFORM_NOT_SUPPORTED' } }
    }
    if (!this.o.registrationLimiter.take(reg.deviceIdentifier)) {
      this.o.metrics.rateLimited.inc({ scope: 'registration' })
      return { status: 429, body: { message: 'TOO_MANY_REQUESTS' } }
    }

    const keyId = keyFingerprint(key)
    const now = this.now()
    let existing: DeviceRecord | undefined
    try {
      existing = (await this.o.store.get(reg.deviceIdentifier)).find((r) => r.keyId === keyId)
    } catch (err) {
      throw this.storeError('get', err)
    }
    const record: DeviceRecord = {
      deviceIdentifier: reg.deviceIdentifier,
      keyId,
      userPublicKey: reg.userPublicKey,
      pushToken: reg.pushToken,
      pushTokenHash: sha512Hex(reg.pushToken),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      lastPushAt: existing?.lastPushAt ?? 0
    }
    try {
      await this.o.store.put(record, this.o.maxRecordsPerDevice)
    } catch (err) {
      throw this.storeError('put', err)
    }
    this.registrationResult(existing ? 'updated' : 'created')
    this.o.log.info('device registered', {
      device: deviceRef(reg.deviceIdentifier),
      platform: target.platform,
      ...(target.platform === 'apns' ? { environment: target.environment, voip: !!target.voipToken } : {}),
      updated: !!existing
    })
    return { status: 200, body: { success: true } }
  }

  /** DELETE /devices */
  async unregisterDevice(rem: DeviceRemoval): Promise<Answer> {
    const key = parseUserPublicKey(rem.userPublicKey)
    if (!key) {
      this.registrationResult('invalid_key')
      return { status: 400, body: { message: 'INVALID_USER_PUBLIC_KEY' } }
    }
    if (!verifyDeviceIdentifier(rem.deviceIdentifier, rem.deviceIdentifierSignature, key)) {
      this.registrationResult('invalid_signature')
      return { status: 403, body: { message: 'INVALID_SIGNATURE' } }
    }
    if (!this.o.registrationLimiter.take(rem.deviceIdentifier)) {
      this.o.metrics.rateLimited.inc({ scope: 'registration' })
      return { status: 429, body: { message: 'TOO_MANY_REQUESTS' } }
    }
    let deleted: boolean
    try {
      deleted = await this.o.store.delete(rem.deviceIdentifier, keyFingerprint(key))
    } catch (err) {
      throw this.storeError('delete', err)
    }
    this.registrationResult(deleted ? 'deleted' : 'delete_not_found')
    if (!deleted) return { status: 403, body: { message: 'DEVICE_NOT_FOUND' } }
    this.o.log.info('device removed', { device: deviceRef(rem.deviceIdentifier) })
    return { status: 200, body: { success: true } }
  }

  /** POST /notifications. Throws ContractError (too many) or StoreUnavailableError. */
  async handleNotifications(entries: unknown[]): Promise<NotificationsResponse> {
    if (entries.length > this.o.maxNotificationsPerRequest) {
      throw new ContractError('TOO_MANY_NOTIFICATIONS', 'too many notifications in one request')
    }
    const m = this.o.metrics
    let failed = 0
    const unknown = new Set<string>()
    const fail = (outcome: string) => {
      failed++
      m.notifications.inc({ outcome })
    }

    const items: NotificationItem[] = []
    for (const entry of entries) {
      try {
        items.push(parseNotification(entry))
      } catch (err) {
        fail(err instanceof ContractError ? `invalid_${err.code.toLowerCase()}` : 'invalid')
      }
    }
    if (items.length === 0) return { failed, unknown: [] }

    let records: Map<string, DeviceRecord[]>
    try {
      records = await this.o.store.getMany(items.map((i) => i.deviceIdentifier))
    } catch (err) {
      throw this.storeError('get_many', err)
    }

    // Pushes for one device go out in the order the server sent them (a notification, then its delete)
    const byDevice = new Map<string, NotificationItem[]>()
    for (const item of items) {
      const list = byDevice.get(item.deviceIdentifier) ?? []
      list.push(item)
      byDevice.set(item.deviceIdentifier, list)
    }

    await forEachLimited([...byDevice], this.o.sendConcurrency, async ([deviceIdentifier, deviceItems]) => {
      for (const item of deviceItems) {
        const outcome = await this.deliver(item, records.get(deviceIdentifier) ?? [])
        if (outcome === 'sent') {
          m.notifications.inc({ outcome })
        } else if (outcome === 'unknown' || outcome === 'unregistered') {
          unknown.add(deviceIdentifier)
          m.notifications.inc({ outcome })
        } else {
          fail(outcome)
        }
      }
    })
    return { failed, unknown: [...unknown] }
  }

  private async deliver(item: NotificationItem, records: DeviceRecord[]): Promise<string> {
    if (records.length === 0) return 'unknown'
    const candidates = records.filter((r) => r.pushTokenHash === item.pushTokenHash)
    if (candidates.length === 0) return 'token_mismatch'
    const record = candidates.find((r) => {
      const key = parseUserPublicKey(r.userPublicKey)
      return key !== null && verifyNotification(item.subject, item.signature, key)
    })
    if (!record) return 'bad_signature'
    if (!this.o.deviceLimiter.take(`${record.deviceIdentifier}|${record.keyId}`)) {
      this.o.metrics.rateLimited.inc({ scope: 'device' })
      return 'rate_limited'
    }
    const target = parsePushToken(record.pushToken, { legacy: this.o.legacyTokens })
    const provider = target ? this.o.route(target) : null
    if (!target || !provider) return 'not_configured'

    const started = performance.now()
    const result = await provider.send(target, {
      type: item.type,
      priority: item.priority,
      subject: item.subject.toString('base64'),
      signature: item.signature.toString('base64')
    })
    const labels = { provider: provider.name, type: item.type }
    this.o.metrics.providerDuration.observe((performance.now() - started) / 1000, labels)
    this.o.metrics.pushes.inc({ ...labels, result: result.ok ? 'ok' : result.reason })

    if (result.ok) {
      const now = this.now()
      if (now - record.lastPushAt > TOUCH_INTERVAL_MS) {
        record.lastPushAt = now
        this.o.store.touch(record.deviceIdentifier, record.keyId, now).catch((err: unknown) => {
          this.storeError('touch', err)
        })
      }
      return 'sent'
    }

    this.o.log.warn('push not delivered', {
      device: deviceRef(record.deviceIdentifier),
      provider: provider.name,
      type: item.type,
      reason: result.reason,
      detail: result.detail
    })
    if (result.reason === 'unregistered') {
      try {
        await this.o.store.delete(record.deviceIdentifier, record.keyId)
      } catch (err) {
        // Not reported as unknown: the device stays at the server until the store has forgotten it too
        this.storeError('delete', err)
        return 'provider_unregistered_store_error'
      }
      // Later notifications in this request for the same device then count as unknown, not as sends
      records.splice(records.indexOf(record), 1)
      return 'unregistered'
    }
    return `provider_${result.reason.replace('-', '_')}`
  }
}
