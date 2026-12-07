// Firebase Cloud Messaging, HTTP v1 API with a service account
// (https://firebase.google.com/docs/cloud-messaging/send/v1-api), for the Android app to come.
//
// NOT YET TESTED AGAINST GOOGLE: written to Google's documentation and tested against the mock in
// test/mocks/fcm-mock.ts only, because there is no Firebase project yet.
//
// Pushes are data messages carrying only the encrypted subject and the signature, like Nextcloud's own
// proxy sends them to Nextcloud Talk for Android; the app decrypts them and builds the notification.

import { createPrivateKey } from 'node:crypto'
import type { KeyObject } from 'node:crypto'
import type { PushTarget } from '../pushtoken.ts'
import { signJwt } from './jwt.ts'
import type { Provider, PushMessage, SendResult } from './types.ts'

export interface ServiceAccount {
  client_email: string
  private_key: string
  project_id?: string
  token_uri?: string
}

export interface FcmConfig {
  serviceAccount: ServiceAccount
  projectId: string
  /** https://fcm.googleapis.com; tests point this at the mock */
  apiUrl: string
  /** OAuth token endpoint; defaults to the service account's token_uri */
  tokenUrl: string
  alertTtlSeconds: number
  voipTtlSeconds: number
  backgroundTtlSeconds: number
  requestTimeoutMs: number
}

export const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging'

export function parseServiceAccount(json: string): ServiceAccount {
  const sa = JSON.parse(json) as Partial<ServiceAccount> & { type?: string }
  if (sa.type !== undefined && sa.type !== 'service_account') throw new Error('not a service account key')
  if (typeof sa.client_email !== 'string' || typeof sa.private_key !== 'string') {
    throw new Error('the service account key has no client_email or private_key')
  }
  return sa as ServiceAccount
}

/** The FCM v1 message for one push. Pure, so the wire format is unit-tested. */
export function buildFcmMessage(
  target: Extract<PushTarget, { platform: 'fcm' }>,
  message: PushMessage,
  config: Pick<FcmConfig, 'alertTtlSeconds' | 'voipTtlSeconds' | 'backgroundTtlSeconds'>
): Record<string, unknown> {
  const ttl =
    message.type === 'voip'
      ? config.voipTtlSeconds
      : message.type === 'background'
        ? config.backgroundTtlSeconds
        : config.alertTtlSeconds
  const high = message.type === 'voip' || (message.type === 'alert' && message.priority === 'high')
  return {
    message: {
      token: target.token,
      data: { subject: message.subject, signature: message.signature },
      android: { priority: high ? 'high' : 'normal', ttl: `${ttl}s` }
    }
  }
}

interface FcmErrorBody {
  error?: { status?: string; message?: string; details?: Array<{ '@type'?: string; errorCode?: string }> }
}

/** Maps an FCM response to the relay's outcome (FCM's ErrorCode table). */
export function classifyFcmResponse(status: number, body: string): SendResult {
  if (status === 200) return { ok: true }
  let parsed: FcmErrorBody = {}
  try {
    parsed = JSON.parse(body) as FcmErrorBody
  } catch {
    parsed = {}
  }
  const code =
    parsed.error?.details?.find((d) => d.errorCode)?.errorCode ?? parsed.error?.status ?? String(status)
  const detail = `${status} ${code}`
  if (code === 'UNREGISTERED') return { ok: false, reason: 'unregistered', detail }
  if (code === 'INVALID_ARGUMENT' && /registration token/i.test(parsed.error?.message ?? '')) {
    return { ok: false, reason: 'unregistered', detail }
  }
  if (status === 429 || code === 'QUOTA_EXCEEDED') return { ok: false, reason: 'rate-limited', detail }
  if (status >= 500 || code === 'UNAVAILABLE' || code === 'INTERNAL') {
    return { ok: false, reason: 'unavailable', detail }
  }
  return { ok: false, reason: 'rejected', detail }
}

export class FcmProvider implements Provider {
  readonly name = 'fcm'
  private readonly key: KeyObject
  private accessToken: { value: string; expiresAt: number } | null = null
  private refreshing: Promise<string> | null = null

  private readonly config: FcmConfig

  private readonly now: () => number

  constructor(config: FcmConfig, now: () => number = Date.now) {
    this.config = config
    this.now = now
    this.key = createPrivateKey({ key: config.serviceAccount.private_key, format: 'pem' })
  }

  private async token(force = false): Promise<string> {
    if (!force && this.accessToken && this.now() < this.accessToken.expiresAt - 5 * 60 * 1000) {
      return this.accessToken.value
    }
    this.refreshing ??= this.fetchToken().finally(() => {
      this.refreshing = null
    })
    return this.refreshing
  }

  private async fetchToken(): Promise<string> {
    const iat = Math.floor(this.now() / 1000)
    const assertion = signJwt(
      { typ: 'JWT' },
      {
        iss: this.config.serviceAccount.client_email,
        scope: FCM_SCOPE,
        aud: this.config.tokenUrl,
        iat,
        exp: iat + 3600
      },
      this.key,
      'RS256'
    )
    const res = await fetch(this.config.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
      signal: AbortSignal.timeout(this.config.requestTimeoutMs)
    })
    if (!res.ok) throw new Error(`token endpoint answered ${res.status}`)
    const body = (await res.json()) as { access_token?: string; expires_in?: number }
    if (!body.access_token) throw new Error('token endpoint gave no access_token')
    this.accessToken = { value: body.access_token, expiresAt: this.now() + (body.expires_in ?? 3600) * 1000 }
    return body.access_token
  }

  async send(target: PushTarget, message: PushMessage): Promise<SendResult> {
    if (target.platform !== 'fcm') return { ok: false, reason: 'not-configured' }
    const body = JSON.stringify(buildFcmMessage(target, message, this.config))
    let result = await this.post(body, false)
    if (!result.ok && result.detail?.startsWith('401')) result = await this.post(body, true)
    return result
  }

  private async post(body: string, freshToken: boolean): Promise<SendResult> {
    let token: string
    try {
      token = await this.token(freshToken)
    } catch (err) {
      return { ok: false, reason: 'unavailable', detail: (err as Error).message }
    }
    try {
      const res = await fetch(`${this.config.apiUrl}/v1/projects/${this.config.projectId}/messages:send`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json; charset=UTF-8' },
        body,
        signal: AbortSignal.timeout(this.config.requestTimeoutMs)
      })
      const text = res.status === 200 ? '' : (await res.text()).slice(0, 4096)
      if (res.status === 200) await res.body?.cancel()
      return classifyFcmResponse(res.status, text)
    } catch (err) {
      return { ok: false, reason: 'unavailable', detail: (err as Error).message }
    }
  }

  async close(): Promise<void> {}
}
