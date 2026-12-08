// Load sanity: a few thousand pushes for a few hundred devices, in server-sized batches, through the real
// APNs provider to the mock. Not a benchmark; it shows nothing is lost, nothing piles up, and the
// time stays reasonable. LOAD_DEVICES / LOAD_ROUNDS make it bigger.

import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startApnsMock } from './mocks/apns-mock.ts'
import {
  form,
  hexToken,
  notificationsForm,
  rsaKeyPair,
  serverNotification,
  serverRegistration,
  sha512Hex,
  startRelay
} from './helpers.ts'

const DEVICES = Number(process.env.LOAD_DEVICES ?? 250)
const ROUNDS = Number(process.env.LOAD_ROUNDS ?? 20)
const BATCH = 100

const topic = 'io.github.tobberydberg.hubbub'
const key = generateKeyPairSync('ec', { namedCurve: 'P-256' })
const dir = mkdtempSync(join(tmpdir(), 'relay-load-'))
writeFileSync(join(dir, 'AuthKey.p8'), key.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string)
const apple = await startApnsMock({
  publicKey: key.publicKey,
  keyId: 'KEY0123456',
  teamId: 'TEAM012345',
  topic,
  maxConcurrentStreams: Number(process.env.LOAD_APNS_STREAMS ?? 0) || undefined
})
const relay = await startRelay({
  APNS_MODE: 'live',
  APNS_KEY_FILE: join(dir, 'AuthKey.p8'),
  APNS_KEY_ID: 'KEY0123456',
  APNS_TEAM_ID: 'TEAM012345',
  APNS_TOPIC: topic,
  APNS_SANDBOX_URL: apple.url,
  APNS_ENVIRONMENTS: 'sandbox',
  RATE_REGISTRATIONS_PER_SOURCE_PER_MINUTE: '0',
  RATE_NOTIFICATIONS_PER_SOURCE_PER_MINUTE: '0',
  RATE_PUSHES_PER_DEVICE_PER_MINUTE: '0'
})
after(async () => {
  await relay.app.shutdown()
  await apple.close()
})

test(`${DEVICES * ROUNDS} pushes for ${DEVICES} devices`, { timeout: 300_000 }, async () => {
  const user = rsaKeyPair()
  const deviceKey = rsaKeyPair()
  const devices = []
  for (let i = 0; i < DEVICES; i++) {
    const reg = serverRegistration(user, `user${i}@cloud.example.com`, i)
    const pushToken = `apns:sandbox:${hexToken()}`
    const res = await fetch(`${relay.url}/devices`, {
      method: 'POST',
      ...form({
        pushToken,
        deviceIdentifier: reg.deviceIdentifier,
        deviceIdentifierSignature: reg.signature,
        userPublicKey: reg.publicKey
      })
    })
    assert.equal(res.status, 200)
    devices.push({ deviceIdentifier: reg.deviceIdentifier, pushTokenHash: sha512Hex(pushToken) })
  }
  // The server encrypts per device; one encrypted notification per device is reused across rounds
  const items = devices.map((d, i) =>
    serverNotification(user, deviceKey.publicPem, d, { nid: i, app: 'spreed', subject: 'x' })
  )

  const started = performance.now()
  const all = Array.from({ length: ROUNDS }, () => items).flat()
  const batches: (typeof all)[] = []
  for (let i = 0; i < all.length; i += BATCH) batches.push(all.slice(i, i + BATCH))
  // A few servers at once
  let failed = 0
  let next = 0
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (next < batches.length) {
        const batch = batches[next++]!
        const res = await fetch(`${relay.url}/notifications`, notificationsForm(batch))
        const body = (await res.json()) as { failed: number; unknown: string[] }
        failed += body.failed + body.unknown.length
      }
    })
  )
  const seconds = (performance.now() - started) / 1000
  assert.equal(failed, 0)
  assert.equal(apple.requests.length, DEVICES * ROUNDS)
  assert.ok(apple.requests.every((r) => r.status === 200))
  const rate = Math.round((DEVICES * ROUNDS) / seconds)
  console.log(
    `# load: ${DEVICES * ROUNDS} pushes in ${seconds.toFixed(1)} s (${rate}/s), rss ${Math.round(process.memoryUsage().rss / 1e6)} MB`
  )
  assert.ok(seconds < 120, 'took too long')
})
