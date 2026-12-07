// Black-box test of a running relay (the built container image, or a deployment in a cluster), started
// with APNS_MODE=fake. Skipped unless RELAY_URL is set; RELAY_ADMIN_URL adds the admin checks.
//
//   RELAY_URL=http://127.0.0.1:8080 RELAY_ADMIN_URL=http://127.0.0.1:9090 npm run test:blackbox

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  form,
  hexToken,
  notificationsForm,
  rsaKeyPair,
  serverNotification,
  serverRegistration,
  sha512Hex
} from './helpers.ts'

const url = process.env.RELAY_URL?.replace(/\/+$/, '')
const admin = process.env.RELAY_ADMIN_URL?.replace(/\/+$/, '')
const skip = url ? false : 'RELAY_URL is not set'

const recording = JSON.parse(
  readFileSync(new URL('./fixtures/nextcloud-35-recording.json', import.meta.url), 'utf8')
)

test('the relay answers the contract end to end', { skip }, async () => {
  const user = rsaKeyPair()
  const deviceKey = rsaKeyPair()
  const reg = serverRegistration(user, 'blackbox@cloud.example.com', Date.now())
  const pushToken = `apns:sandbox:${hexToken()}:${hexToken()}`
  const fields = {
    pushToken,
    deviceIdentifier: reg.deviceIdentifier,
    deviceIdentifierSignature: reg.signature,
    userPublicKey: reg.publicKey
  }
  assert.equal((await fetch(`${url}/devices`, { method: 'POST', ...form(fields) })).status, 200)

  const device = { deviceIdentifier: reg.deviceIdentifier, pushTokenHash: sha512Hex(pushToken) }
  const res = await fetch(
    `${url}/notifications`,
    notificationsForm([
      serverNotification(user, deviceKey.publicPem, device, { nid: 1, app: 'spreed' }),
      serverNotification(user, deviceKey.publicPem, device, { nid: 2, type: 'call' }, 'high', 'voip'),
      serverNotification(user, deviceKey.publicPem, device, { nid: 1, delete: true }, 'normal', 'background')
    ])
  )
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), { failed: 0, unknown: [] })

  const { pushToken: _, ...removal } = fields
  assert.equal((await fetch(`${url}/devices`, { method: 'DELETE', ...form(removal) })).status, 200)
  const after = await fetch(
    `${url}/notifications`,
    notificationsForm([serverNotification(user, deviceKey.publicPem, device, { nid: 3 })])
  )
  assert.deepEqual(await after.json(), { failed: 0, unknown: [reg.deviceIdentifier] })
})

test('the recorded Nextcloud registration and its pushes go through', { skip }, async () => {
  const d = recording.device
  const fields = {
    pushToken: d.pushToken,
    deviceIdentifier: d.registration.deviceIdentifier,
    deviceIdentifierSignature: d.registration.signature,
    userPublicKey: d.registration.publicKey
  }
  assert.equal((await fetch(`${url}/devices`, { method: 'POST', ...form(fields) })).status, 200)
  for (const r of recording.requests) {
    const res = await fetch(`${url}${r.path}`, { method: r.method, headers: r.headers, body: r.body })
    assert.deepEqual(await res.json(), { failed: 0, unknown: [] }, r.scenario)
  }
  const { pushToken: _, ...removal } = fields
  await fetch(`${url}/devices`, { method: 'DELETE', ...form(removal) })
})

test('a gone token is reported unknown (fake provider: deadbeef…)', { skip }, async () => {
  const user = rsaKeyPair()
  const reg = serverRegistration(user, 'gone@cloud.example.com', Date.now())
  const pushToken = `apns:production:deadbeef${'00'.repeat(28)}`
  await fetch(`${url}/devices`, {
    method: 'POST',
    ...form({
      pushToken,
      deviceIdentifier: reg.deviceIdentifier,
      deviceIdentifierSignature: reg.signature,
      userPublicKey: reg.publicKey
    })
  })
  const n = serverNotification(
    user,
    rsaKeyPair().publicPem,
    { deviceIdentifier: reg.deviceIdentifier, pushTokenHash: sha512Hex(pushToken) },
    { nid: 1 }
  )
  const res = await fetch(`${url}/notifications`, notificationsForm([n]))
  assert.deepEqual(await res.json(), { failed: 0, unknown: [reg.deviceIdentifier] })
})

test('health, readiness and metrics', { skip: admin ? skip : 'RELAY_ADMIN_URL is not set' }, async () => {
  assert.equal((await fetch(`${admin}/healthz`)).status, 200)
  assert.equal((await fetch(`${admin}/readyz`)).status, 200)
  const metrics = await (await fetch(`${admin}/metrics`)).text()
  // Behind a Service with several replicas this is one pod's view, so only the families are checked
  assert.match(metrics, /# TYPE push_relay_pushes_total counter/)
  assert.match(metrics, /push_relay_uptime_seconds \d+/)
})
