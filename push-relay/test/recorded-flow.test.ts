// Integration: replays what a real Nextcloud 35 sent (test/fixtures/nextcloud-35-recording.json, see its
// _comment) through the relay with the real APNs provider, pointed at the APNs mock. Checks that every
// push reaches "Apple" with the right token, topic and type, and that what arrives still verifies and
// decrypts on the phone to what the server encrypted.

import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startApnsMock } from './mocks/apns-mock.ts'
import { form, phoneDecrypt, startRelay } from './helpers.ts'

const recording = JSON.parse(
  readFileSync(new URL('./fixtures/nextcloud-35-recording.json', import.meta.url), 'utf8')
)
const device = recording.device
const [, , alertToken, voipToken] = (device.pushToken as string).split(':')

const topic = 'io.github.tobberydberg.hubbub'
const key = generateKeyPairSync('ec', { namedCurve: 'P-256' })
const dir = mkdtempSync(join(tmpdir(), 'relay-apns-'))
writeFileSync(join(dir, 'AuthKey.p8'), key.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string)
const apple = await startApnsMock({
  publicKey: key.publicKey,
  keyId: 'KEY0123456',
  teamId: 'TEAM012345',
  topic
})
const relay = await startRelay({
  APNS_MODE: 'live',
  APNS_KEY_FILE: join(dir, 'AuthKey.p8'),
  APNS_KEY_ID: 'KEY0123456',
  APNS_TEAM_ID: 'TEAM012345',
  APNS_TOPIC: topic,
  APNS_ENVIRONMENTS: 'sandbox',
  APNS_SANDBOX_URL: apple.url
})
after(async () => {
  await relay.app.shutdown()
  await apple.close()
})

test('the phone registers with what the real server answered', async () => {
  const res = await fetch(`${relay.url}/devices`, {
    method: 'POST',
    ...form({
      pushToken: device.pushToken,
      deviceIdentifier: device.registration.deviceIdentifier,
      deviceIdentifierSignature: device.registration.signature,
      userPublicKey: device.registration.publicKey
    })
  })
  assert.equal(res.status, 200)
})

for (const request of recording.requests) {
  test(`replay: ${request.scenario}`, async () => {
    const before = apple.requests.length
    const res = await fetch(`${relay.url}${request.path}`, {
      method: request.method,
      headers: request.headers,
      body: request.body
    })
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { failed: 0, unknown: [] })

    const pushes = apple.requests.slice(before)
    assert.equal(pushes.length, request.expect.length)
    request.expect.forEach((expected: { type: string; priority: string; decrypted: unknown }, i: number) => {
      const push = pushes[i]!
      assert.equal(push.status, 200)
      assert.equal(push.headers['apns-push-type'], expected.type)
      if (expected.type === 'voip') {
        assert.equal(push.token, voipToken)
        assert.equal(push.headers['apns-topic'], `${topic}.voip`)
        assert.equal(push.headers['apns-priority'], '10')
      } else {
        assert.equal(push.token, alertToken)
        assert.equal(push.headers['apns-topic'], topic)
        assert.equal(
          push.headers['apns-priority'],
          expected.type === 'background' ? '5' : expected.priority === 'high' ? '10' : '5'
        )
      }
      if (expected.type === 'alert')
        assert.equal((push.payload.aps as Record<string, unknown>)['mutable-content'], 1)
      if (expected.type === 'background') assert.deepEqual(push.payload.aps, { 'content-available': 1 })
      const decrypted = phoneDecrypt(
        device.registration.publicKey,
        device.devicePrivateKey,
        push.payload.subject as string,
        push.payload.signature as string
      )
      assert.deepEqual(decrypted, expected.decrypted)
    })
  })
}

test('after the phone unregisters, the server is told to forget the device', async () => {
  const fields = {
    deviceIdentifier: device.registration.deviceIdentifier,
    deviceIdentifierSignature: device.registration.signature,
    userPublicKey: device.registration.publicKey
  }
  assert.equal((await fetch(`${relay.url}/devices`, { method: 'DELETE', ...form(fields) })).status, 200)
  const request = recording.requests[0]
  const res = await fetch(`${relay.url}/notifications`, {
    method: 'POST',
    headers: request.headers,
    body: request.body
  })
  assert.deepEqual(await res.json(), { failed: 0, unknown: [device.registration.deviceIdentifier] })
})
