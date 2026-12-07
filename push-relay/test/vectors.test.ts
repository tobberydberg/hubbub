// Keeps test/fixtures/client-vectors.json (the hand-off to the phone apps) honest: every vector must
// verify and decrypt the way CLIENT.md tells the apps to do it.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { parseUserPublicKey, verifyDeviceIdentifier } from '../src/crypto.ts'
import { phoneDecrypt } from './helpers.ts'

const v = JSON.parse(readFileSync(new URL('./fixtures/client-vectors.json', import.meta.url), 'utf8'))

test('registration vector: hash, key format and server signature', () => {
  const r = v.registration
  assert.equal(createHash('sha512').update(r.pushToken).digest('hex'), r.pushTokenHash)
  assert.equal(r.devicePublicKey.length, 451)
  assert.ok(r.devicePublicKey.startsWith('-----BEGIN PUBLIC KEY-----\n'))
  const key = parseUserPublicKey(r.serverAnswer.publicKey)!
  assert.equal(verifyDeviceIdentifier(r.serverAnswer.deviceIdentifier, r.serverAnswer.signature, key), true)
})

test('every push vector verifies and decrypts on the phone', () => {
  const r = v.registration
  assert.ok(v.pushes.length >= 9)
  for (const p of v.pushes) {
    assert.equal(p.apns.payload.subject, p.fromServer.subject)
    assert.deepEqual(
      phoneDecrypt(
        r.serverAnswer.publicKey,
        r.devicePrivateKey,
        p.apns.payload.subject,
        p.apns.payload.signature
      ),
      p.decrypted
    )
    assert.deepEqual(
      phoneDecrypt(
        r.serverAnswer.publicKey,
        r.devicePrivateKey,
        p.fcm.message.data.subject,
        p.fcm.message.data.signature
      ),
      p.decrypted
    )
  }
  const da = v.deleteAll
  assert.deepEqual(
    phoneDecrypt(da.userPublicKey, da.devicePrivateKey, da.apns.payload.subject, da.apns.payload.signature),
    da.decrypted
  )
  // With the wrong user key the phone must refuse
  assert.equal(
    phoneDecrypt(
      da.userPublicKey,
      r.devicePrivateKey,
      v.pushes[0].apns.payload.subject,
      v.pushes[0].apns.payload.signature
    ),
    null
  )
})
