// Test helpers: a Nextcloud server and a phone in miniature, doing the same crypto as
// notifications/lib/Controller/PushController.php, notifications/lib/Push.php and the Talk apps.

import {
  constants,
  createHash,
  generateKeyPairSync,
  privateDecrypt,
  publicEncrypt,
  sign,
  verify
} from 'node:crypto'
import type { KeyObject } from 'node:crypto'
import { createApp } from '../src/app.ts'
import type { App, AppOverrides } from '../src/app.ts'
import { loadConfig } from '../src/config.ts'
import { silentLogger } from '../src/log.ts'

export interface KeyPair {
  publicPem: string
  privatePem: string
  publicKey: KeyObject
  privateKey: KeyObject
}

/** An RSA 2048 key pair. The public key is PEM with 64-character lines, 451 characters: what Nextcloud accepts. */
export function rsaKeyPair(): KeyPair {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  return {
    publicKey,
    privateKey,
    publicPem: publicKey.export({ type: 'spki', format: 'pem' }) as string,
    privatePem: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
  }
}

/** PHP's json_encode escapes slashes; the server hashes exactly that. */
export const phpJson = (value: unknown): string => JSON.stringify(value).replace(/\//g, '\\/')

/** What PushController::registerDevice() answers: the device identifier and the user key's signature of it. */
export function serverRegistration(user: KeyPair, cloudId: string, tokenId: number) {
  const json = phpJson([cloudId, tokenId])
  return {
    publicKey: user.publicPem,
    deviceIdentifier: createHash('sha512').update(json).digest('base64'),
    signature: sign('sha512', Buffer.from(json), user.privateKey).toString('base64')
  }
}

/** What Push::encryptAndSign() puts in a notification for a device. */
export function serverNotification(
  user: KeyPair,
  devicePublicPem: string,
  device: { deviceIdentifier: string; pushTokenHash: string },
  data: unknown,
  priority = 'high',
  type = 'alert'
) {
  const encrypted = publicEncrypt(
    { key: devicePublicPem, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha1' },
    Buffer.from(phpJson(data))
  )
  return {
    deviceIdentifier: device.deviceIdentifier,
    pushTokenHash: device.pushTokenHash,
    subject: encrypted.toString('base64'),
    signature: sign('sha512', encrypted, user.privateKey).toString('base64'),
    priority,
    type
  }
}

/** What the phone does with a push: check the server's signature, then decrypt with its own key. */
export function phoneDecrypt(
  userPublicPem: string,
  devicePrivatePem: string,
  subjectB64: string,
  signatureB64: string
) {
  const subject = Buffer.from(subjectB64, 'base64')
  if (!verify('sha512', subject, userPublicPem, Buffer.from(signatureB64, 'base64'))) return null
  return JSON.parse(
    privateDecrypt(
      { key: devicePrivatePem, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha1' },
      subject
    ).toString('utf8')
  ) as Record<string, unknown>
}

export const sha512Hex = (s: string): string => createHash('sha512').update(s).digest('hex')

export const hexToken = (prefix = ''): string =>
  (prefix + createHash('sha256').update(Math.random().toString()).digest('hex') + '0'.repeat(64)).slice(0, 64)

/** A relay on free ports with quiet logs; env overrides the defaults. */
export async function startRelay(env: Record<string, string> = {}, overrides: AppOverrides = {}) {
  const config = loadConfig({
    HOST: '127.0.0.1',
    PORT: '0',
    ADMIN_PORT: '0',
    SHUTDOWN_DELAY_SECONDS: '0',
    ...env
  })
  const app: App = createApp(config, { log: silentLogger, ...overrides })
  const { port, adminPort } = await app.listen()
  return { app, url: `http://127.0.0.1:${port}`, adminUrl: `http://127.0.0.1:${adminPort}` }
}

export function form(fields: Record<string, string>): RequestInit {
  return {
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString()
  }
}

/** The body Nextcloud's HTTP client makes of ['notifications' => [...]] (Guzzle form_params). */
export function notificationsForm(items: unknown[]): RequestInit {
  const params = new URLSearchParams()
  items.forEach((item, i) => params.append(`notifications[${i}]`, phpJson(item)))
  return {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: params.toString()
  }
}
