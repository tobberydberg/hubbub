import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { readFileSync } from 'node:fs'
import {
  keyFingerprint,
  parseUserPublicKey,
  sha512Hex,
  verifyDeviceIdentifier,
  verifyNotification
} from '../src/crypto.ts'
import { rsaKeyPair, serverNotification, serverRegistration } from './helpers.ts'

const recording = JSON.parse(
  readFileSync(new URL('./fixtures/nextcloud-35-recording.json', import.meta.url), 'utf8')
)
const reg = recording.device.registration as {
  publicKey: string
  deviceIdentifier: string
  signature: string
}

test('a registration signed by a real Nextcloud 35 verifies', () => {
  const key = parseUserPublicKey(reg.publicKey)
  assert.ok(key)
  assert.equal(verifyDeviceIdentifier(reg.deviceIdentifier, reg.signature, key), true)
})

test('the push token hash in the recording is sha512 hex of the push token', () => {
  assert.equal(sha512Hex(recording.device.pushToken), recording.device.pushTokenHash)
})

test('a registration signature does not verify for another identifier, another key or a changed signature', () => {
  const key = parseUserPublicKey(reg.publicKey)!
  const other = Buffer.from(reg.deviceIdentifier, 'base64')
  other[0] = other[0]! ^ 1
  assert.equal(verifyDeviceIdentifier(other.toString('base64'), reg.signature, key), false)

  const stranger = parseUserPublicKey(rsaKeyPair().publicPem)!
  assert.equal(verifyDeviceIdentifier(reg.deviceIdentifier, reg.signature, stranger), false)

  const sig = Buffer.from(reg.signature, 'base64')
  sig[10] = sig[10]! ^ 0xff
  assert.equal(verifyDeviceIdentifier(reg.deviceIdentifier, sig.toString('base64'), key), false)
  assert.equal(verifyDeviceIdentifier(reg.deviceIdentifier, 'AAAA', key), false)
  assert.equal(verifyDeviceIdentifier('short', reg.signature, key), false)
})

test('our PHP stand-in signs registrations the same way as the server', () => {
  const user = rsaKeyPair()
  const r = serverRegistration(user, 'alice@cloud.example.com/sub', 42)
  assert.equal(r.deviceIdentifier.length, 88)
  assert.equal(
    verifyDeviceIdentifier(r.deviceIdentifier, r.signature, parseUserPublicKey(user.publicPem)!),
    true
  )
})

test('every notification recorded from the real server verifies with the user key', () => {
  const key = parseUserPublicKey(reg.publicKey)!
  let count = 0
  for (const request of recording.requests) {
    for (const [, json] of new URLSearchParams(request.body)) {
      const n = JSON.parse(json)
      const subject = Buffer.from(n.subject, 'base64')
      const signature = Buffer.from(n.signature, 'base64')
      assert.equal(verifyNotification(subject, signature, key), true)
      subject[0] = subject[0]! ^ 1
      assert.equal(verifyNotification(subject, signature, key), false)
      count++
    }
  }
  assert.ok(count >= 9)
})

test('notifications from our stand-in verify; from another user key they do not', () => {
  const user = rsaKeyPair()
  const device = rsaKeyPair()
  const n = serverNotification(
    user,
    device.publicPem,
    { deviceIdentifier: 'x', pushTokenHash: 'y' },
    { nid: 1 }
  )
  const subject = Buffer.from(n.subject, 'base64')
  const sig = Buffer.from(n.signature, 'base64')
  assert.equal(verifyNotification(subject, sig, parseUserPublicKey(user.publicPem)!), true)
  assert.equal(verifyNotification(subject, sig, parseUserPublicKey(rsaKeyPair().publicPem)!), false)
})

test('only RSA public keys from 2048 to 4096 bits are accepted', () => {
  assert.ok(parseUserPublicKey(reg.publicKey))
  assert.ok(parseUserPublicKey(reg.publicKey.replace(/\n/g, '\r\n')))
  const small = generateKeyPairSync('rsa', { modulusLength: 1024 }).publicKey.export({
    type: 'spki',
    format: 'pem'
  })
  assert.equal(parseUserPublicKey(small as string), null)
  const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({
    type: 'spki',
    format: 'pem'
  })
  assert.equal(parseUserPublicKey(ec as string), null)
  assert.equal(parseUserPublicKey('-----BEGIN PUBLIC KEY-----\nnot a key\n-----END PUBLIC KEY-----'), null)
  assert.equal(parseUserPublicKey('hello'), null)
})

test('key fingerprints are stable and differ between keys', () => {
  const a = parseUserPublicKey(reg.publicKey)!
  assert.equal(keyFingerprint(a), keyFingerprint(parseUserPublicKey(reg.publicKey)!))
  assert.notEqual(keyFingerprint(a), keyFingerprint(parseUserPublicKey(rsaKeyPair().publicPem)!))
  assert.match(keyFingerprint(a), /^[0-9a-f]{32}$/)
})
