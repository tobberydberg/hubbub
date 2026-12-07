// A stand-in for APNs and FCM: accepts every push and only logs that it happened (never the token or
// the payload). For trying the relay out, for tests, and for installing it before the Apple and Google
// accounts exist.
//
// Test hook: a token starting with "deadbeef" (APNs) or "fcm-dead" (FCM) is answered as unregistered,
// so the "device is gone" path can be tried end to end.

import type { Logger } from '../log.ts'
import type { PushTarget } from '../pushtoken.ts'
import type { Provider, PushMessage, SendResult } from './types.ts'

export interface FakeDelivery {
  platform: PushTarget['platform']
  environment?: string
  voip: boolean
  type: PushMessage['type']
  priority: PushMessage['priority']
}

export class FakeProvider implements Provider {
  readonly name = 'fake'
  /** The last deliveries, without tokens or payloads (tests read this) */
  readonly deliveries: FakeDelivery[] = []

  private readonly log: Logger

  constructor(log: Logger) {
    this.log = log
  }

  async send(target: PushTarget, message: PushMessage): Promise<SendResult> {
    const dead =
      target.platform === 'apns' ? target.token.startsWith('deadbeef') : target.token.startsWith('fcm-dead')
    const delivery: FakeDelivery = {
      platform: target.platform,
      ...(target.platform === 'apns' ? { environment: target.environment } : {}),
      voip: target.platform === 'apns' && message.type === 'voip' && target.voipToken !== undefined,
      type: message.type,
      priority: message.priority
    }
    this.deliveries.push(delivery)
    if (this.deliveries.length > 1000) this.deliveries.splice(0, this.deliveries.length - 1000)
    this.log.debug('fake push', { ...delivery, result: dead ? 'unregistered' : 'ok' })
    return dead ? { ok: false, reason: 'unregistered', detail: 'fake: dead token' } : { ok: true }
  }

  async close(): Promise<void> {}
}
