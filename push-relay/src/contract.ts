// The wire contract between a Nextcloud server, the phone and a push proxy, as implemented by the
// notifications app (lib/Controller/PushController.php, lib/Push.php) and the Talk apps. Everything here
// is pure parsing and validation; relay.ts acts on the result.
//
//   phone  -> proxy   POST   /devices        pushToken, deviceIdentifier, deviceIdentifierSignature, userPublicKey
//   phone  -> proxy   DELETE /devices        deviceIdentifier, deviceIdentifierSignature, userPublicKey
//   server -> proxy   POST   /notifications  notifications[]=<JSON>, each {deviceIdentifier, pushTokenHash,
//                                            subject, signature, priority, type}
//
// The phone sends form fields (Talk for Android sends the DELETE fields in the query string), the server
// sends PHP-style form arrays (notifications[0]=…). JSON bodies are accepted too.

import { MAX_PUSH_TOKEN_LENGTH } from './pushtoken.ts'

export type Fields = Map<string, string[]>

export type PushType = 'alert' | 'voip' | 'background'
export type Priority = 'high' | 'normal'

export interface DeviceRegistration {
  pushToken: string
  deviceIdentifier: string
  deviceIdentifierSignature: string
  userPublicKey: string
}

export type DeviceRemoval = Omit<DeviceRegistration, 'pushToken'>

export interface NotificationItem {
  deviceIdentifier: string
  pushTokenHash: string
  subject: Buffer
  signature: Buffer
  priority: Priority
  type: PushType
}

export class ContractError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/
const SHA512_HEX = /^[0-9a-f]{128}$/

/** RSA 2048 to 4096 bit: what an encrypted subject or a signature can decode to. */
const MIN_RSA_BYTES = 256
const MAX_RSA_BYTES = 512
const MAX_KEY_PEM_LENGTH = 2048
/** One notification as JSON: two 4096-bit blobs in base64 plus the small fields fit well below this. */
export const MAX_NOTIFICATION_JSON_LENGTH = 4096

export function isDeviceIdentifier(value: string): boolean {
  return value.length === 88 && BASE64.test(value)
}

function base64Blob(value: unknown, field: string): Buffer {
  if (typeof value !== 'string' || value.length > 1024 || !BASE64.test(value)) {
    throw new ContractError('INVALID_' + field.toUpperCase(), `${field} is not base64`)
  }
  const bytes = Buffer.from(value, 'base64')
  if (bytes.length < MIN_RSA_BYTES || bytes.length > MAX_RSA_BYTES) {
    throw new ContractError('INVALID_' + field.toUpperCase(), `${field} has the wrong size`)
  }
  return bytes
}

function single(fields: Fields, name: string): string | undefined {
  const values = fields.get(name)
  if (!values || values.length !== 1) return undefined
  return values[0]
}

function requireString(fields: Fields, name: string, max: number): string {
  const value = single(fields, name)
  if (value === undefined || value.length === 0)
    throw new ContractError('MISSING_FIELD', `${name} is missing`)
  if (value.length > max) throw new ContractError('FIELD_TOO_LONG', `${name} is too long`)
  return value
}

export function parseDeviceRemoval(fields: Fields): DeviceRemoval {
  const deviceIdentifier = requireString(fields, 'deviceIdentifier', 88)
  if (!isDeviceIdentifier(deviceIdentifier)) {
    throw new ContractError('INVALID_DEVICE_IDENTIFIER', 'deviceIdentifier is malformed')
  }
  const deviceIdentifierSignature = requireString(fields, 'deviceIdentifierSignature', 1024)
  base64Blob(deviceIdentifierSignature, 'deviceIdentifierSignature')
  // PHP and some HTTP stacks hand the PEM over with \r\n; the key itself is the same
  const userPublicKey = requireString(fields, 'userPublicKey', MAX_KEY_PEM_LENGTH).replace(/\r\n/g, '\n')
  return { deviceIdentifier, deviceIdentifierSignature, userPublicKey }
}

export function parseDeviceRegistration(fields: Fields): DeviceRegistration {
  const pushToken = requireString(fields, 'pushToken', MAX_PUSH_TOKEN_LENGTH)
  return { pushToken, ...parseDeviceRemoval(fields) }
}

/** Pulls the notification strings out of `notifications[0]=…`, `notifications[]=…` or `notifications=…`. */
export function notificationEntries(fields: Fields): string[] {
  const entries: Array<{ index: number; order: number; value: string }> = []
  for (const [key, values] of fields) {
    const m = /^notifications(?:\[(\d{0,6})\])?$/.exec(key)
    if (!m) continue
    const index = m[1] ? Number(m[1]) : Number.MAX_SAFE_INTEGER
    for (const value of values) entries.push({ index, order: entries.length, value })
  }
  entries.sort((a, b) => a.index - b.index || a.order - b.order)
  return entries.map((e) => e.value)
}

const PUSH_TYPES: ReadonlySet<string> = new Set(['alert', 'voip', 'background'])

/**
 * Parses one notification. Servers before Nextcloud 21 sent neither `priority` nor `type`; those default
 * to a normal-priority alert. A type the relay doesn't know is refused rather than shown as an alert.
 */
export function parseNotification(raw: unknown): NotificationItem {
  let obj: unknown = raw
  if (typeof raw === 'string') {
    if (raw.length > MAX_NOTIFICATION_JSON_LENGTH) {
      throw new ContractError('NOTIFICATION_TOO_LARGE', 'notification is too large')
    }
    try {
      obj = JSON.parse(raw)
    } catch {
      throw new ContractError('INVALID_JSON', 'notification is not JSON')
    }
  }
  if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) {
    throw new ContractError('INVALID_NOTIFICATION', 'notification is not an object')
  }
  const n = obj as Record<string, unknown>
  if (typeof n.deviceIdentifier !== 'string' || !isDeviceIdentifier(n.deviceIdentifier)) {
    throw new ContractError('INVALID_DEVICE_IDENTIFIER', 'deviceIdentifier is malformed')
  }
  if (typeof n.pushTokenHash !== 'string' || !SHA512_HEX.test(n.pushTokenHash)) {
    throw new ContractError('INVALID_PUSHTOKEN_HASH', 'pushTokenHash is malformed')
  }
  const subject = base64Blob(n.subject, 'subject')
  const signature = base64Blob(n.signature, 'signature')
  const priority: Priority = n.priority === 'high' ? 'high' : 'normal'
  if (n.priority !== undefined && n.priority !== 'high' && n.priority !== 'normal') {
    throw new ContractError('INVALID_PRIORITY', 'priority is unknown')
  }
  const type = n.type === undefined ? 'alert' : n.type
  if (typeof type !== 'string' || !PUSH_TYPES.has(type)) {
    throw new ContractError('INVALID_TYPE', 'type is unknown')
  }
  return {
    deviceIdentifier: n.deviceIdentifier,
    pushTokenHash: n.pushTokenHash,
    subject,
    signature,
    priority,
    type: type as PushType
  }
}

/** The answer Nextcloud's Push::handleProxyResponse() understands. */
export interface NotificationsResponse {
  /** Notifications that could not be delivered (counted, not named). */
  failed: number
  /**
   * Device identifiers the relay doesn't know (any more). The server deletes these registrations, so
   * only devices that are really gone may be listed: never on a temporary error.
   */
  unknown: string[]
}
