// The push services the relay hands notifications to. Each one gets the encrypted subject and the
// signature exactly as the Nextcloud server made them; the relay adds nothing that tells what the
// notification is about.

import type { Priority, PushType } from '../contract.ts'
import type { PushTarget } from '../pushtoken.ts'

export interface PushMessage {
  type: PushType
  priority: Priority
  /** base64, as the server sent it */
  subject: string
  /** base64, as the server sent it */
  signature: string
}

export type SendFailure =
  /** The service says this token is gone or invalid: forget the device and tell the server */
  | 'unregistered'
  /** The service refused this push (payload, topic, credentials…); keep the device */
  | 'rejected'
  /** The service throttled us */
  | 'rate-limited'
  /** Network trouble, timeouts, 5xx */
  | 'unavailable'
  /** The relay isn't set up for this platform or environment */
  | 'not-configured'

export type SendResult = { ok: true } | { ok: false; reason: SendFailure; detail?: string }

export interface Provider {
  readonly name: string
  send(target: PushTarget, message: PushMessage): Promise<SendResult>
  close(): Promise<void>
}

/** What a provider reports to the relay for logging and metrics. */
export type ProviderKind = 'apns' | 'fcm'
