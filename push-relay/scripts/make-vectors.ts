// Writes test/fixtures/client-vectors.json: test vectors for the phone apps (see CLIENT.md).
//
// Most come from the recording of a real Nextcloud 35 (PHP's OpenSSL did the encryption and signing);
// each is shown as the APNs request the relay makes of it. A "delete-all" push, which the recording
// doesn't have, is made here with Node's crypto in the same way as the server.
//
//   node scripts/make-vectors.ts

import { readFileSync, writeFileSync } from 'node:fs'
import { buildApnsRequest } from '../src/providers/apns.ts'
import { buildFcmMessage } from '../src/providers/fcm.ts'
import { parsePushToken } from '../src/pushtoken.ts'
import { rsaKeyPair, serverNotification, serverRegistration, sha512Hex } from '../test/helpers.ts'

const fixtures = new URL('../test/fixtures/', import.meta.url)
const recording = JSON.parse(readFileSync(new URL('nextcloud-35-recording.json', fixtures), 'utf8'))
const d = recording.device
const target = parsePushToken(d.pushToken, { legacy: false })
if (!target || target.platform !== 'apns') throw new Error('unexpected push token in the recording')

const apnsConfig = {
  topic: 'io.github.tobberydberg.hubbub',
  alertBody: 'New notification',
  alertExpirationSeconds: 86400,
  voipExpirationSeconds: 30,
  backgroundExpirationSeconds: 3600
}
const fcmConfig = { alertTtlSeconds: 86400, voipTtlSeconds: 30, backgroundTtlSeconds: 3600 }
const NOW = 1_800_000_000

const pushes = recording.requests.flatMap(
  (r: { scenario: string; body: string; expect: Array<{ decrypted: unknown }> }) =>
    [...new URLSearchParams(r.body)].map(([, json], i) => {
      const n = JSON.parse(json)
      const message = { type: n.type, priority: n.priority, subject: n.subject, signature: n.signature }
      const apns = buildApnsRequest(target, message, apnsConfig, NOW)
      return {
        scenario: r.scenario,
        fromServer: n,
        apns: { token: apns.token, headers: apns.headers, payload: apns.payload },
        fcm: buildFcmMessage({ platform: 'fcm', token: 'FCM_TOKEN' }, message, fcmConfig),
        decrypted: r.expect[i]!.decrypted
      }
    })
)

// delete-all is not in the recording: made here the way Push::encryptAndSignDelete() does it
const user = rsaKeyPair()
const device = rsaKeyPair()
const reg = serverRegistration(user, 'alice@cloud.example.com', 1234)
const pushToken = `apns:production:${'0f'.repeat(32)}`
const deleteAll = serverNotification(
  user,
  device.publicPem,
  { deviceIdentifier: reg.deviceIdentifier, pushTokenHash: sha512Hex(pushToken) },
  { 'delete-all': true },
  'normal',
  'background'
)

const vectors = {
  _comment:
    'Test vectors for the Hubbub phone apps (CLIENT.md). Keys are throwaway test keys. Made by scripts/make-vectors.ts; checked by test/vectors.test.ts.',
  crypto: {
    deviceKey:
      'RSA 2048, public key as SPKI PEM with 64-character lines (451 characters with the final newline)',
    encryption: 'RSA-OAEP with SHA-1 and MGF1-SHA-1 (PHP openssl_public_encrypt OPENSSL_PKCS1_OAEP_PADDING)',
    signature: 'RSASSA-PKCS1-v1_5 with SHA-512 over the encrypted bytes, by the user key the server returned',
    legacyEncryption:
      'Servers before Nextcloud 35 may use PKCS#1 v1.5 padding: try OAEP first, then PKCS#1 v1.5'
  },
  registration: {
    pushToken: d.pushToken,
    pushTokenHash: d.pushTokenHash,
    devicePublicKey: d.devicePublicKey,
    devicePrivateKey: d.devicePrivateKey,
    serverAnswer: d.registration,
    proxyRequest: {
      method: 'POST',
      path: '/devices',
      contentType: 'application/x-www-form-urlencoded',
      fields: {
        pushToken: d.pushToken,
        deviceIdentifier: d.registration.deviceIdentifier,
        deviceIdentifierSignature: d.registration.signature,
        userPublicKey: d.registration.publicKey
      }
    }
  },
  pushes,
  deleteAll: {
    userPublicKey: user.publicPem,
    devicePrivateKey: device.privatePem,
    fromServer: deleteAll,
    apns: buildApnsRequest(
      { platform: 'apns', environment: 'production', token: '0f'.repeat(32) },
      { type: 'background', priority: 'normal', subject: deleteAll.subject, signature: deleteAll.signature },
      apnsConfig,
      NOW
    ),
    decrypted: { 'delete-all': true }
  }
}

writeFileSync(new URL('client-vectors.json', fixtures), JSON.stringify(vectors, null, 2) + '\n')
console.log(`wrote ${pushes.length + 1} push vectors`)
