// Runs the APNs and FCM mocks as a standalone process, for trying a relay container or deployment with
// APNS_MODE=live / FCM_MODE=live without Apple or Google accounts.
//
//   node test/mocks/run-mocks.ts <dir> [apnsPort] [fcmPort] [host]
//
// Writes into <dir>: AuthKey.p8 (the APNs key the mock trusts), fcm-service-account.json, env (the
// relay's settings) and pushes.jsonl (every push the mocks received, as JSON lines).

import { generateKeyPairSync } from 'node:crypto'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { startApnsMock } from './apns-mock.ts'
import { startFcmMock } from './fcm-mock.ts'

const [dir, apnsPort = '18443', fcmPort = '18444', host = '127.0.0.1'] = process.argv.slice(2)
if (!dir) {
  console.error('usage: run-mocks.ts <dir> [apnsPort] [fcmPort] [host]')
  process.exit(2)
}
mkdirSync(dir, { recursive: true })
const topic = process.env.APNS_TOPIC ?? 'io.github.tobberydberg.hubbub'
const key = generateKeyPairSync('ec', { namedCurve: 'P-256' })
writeFileSync(join(dir, 'AuthKey.p8'), key.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string, {
  mode: 0o644
})

const apns = await startApnsMock({
  publicKey: key.publicKey,
  keyId: 'MOCKKEY001',
  teamId: 'MOCKTEAM01',
  topic,
  port: Number(apnsPort),
  host
})
const fcm = await startFcmMock({ port: Number(fcmPort), host })
writeFileSync(join(dir, 'fcm-service-account.json'), fcm.serviceAccountJson, { mode: 0o644 })
writeFileSync(
  join(dir, 'env'),
  [
    'APNS_MODE=live',
    'APNS_KEY_ID=MOCKKEY001',
    'APNS_TEAM_ID=MOCKTEAM01',
    `APNS_TOPIC=${topic}`,
    'APNS_ENVIRONMENTS=production,sandbox',
    `APNS_PRODUCTION_URL=${apns.url}`,
    `APNS_SANDBOX_URL=${apns.url}`,
    'FCM_MODE=live',
    `FCM_API_URL=${fcm.url}`,
    `FCM_TOKEN_URL=${fcm.tokenUrl}`
  ].join('\n') + '\n'
)

// Record what arrives (the arrays are appended to by the mocks)
let seenApns = 0
let seenFcm = 0
setInterval(() => {
  for (; seenApns < apns.requests.length; seenApns++) {
    appendFileSync(
      join(dir, 'pushes.jsonl'),
      JSON.stringify({ service: 'apns', ...apns.requests[seenApns] }) + '\n'
    )
  }
  for (; seenFcm < fcm.messages.length; seenFcm++) {
    appendFileSync(
      join(dir, 'pushes.jsonl'),
      JSON.stringify({ service: 'fcm', ...fcm.messages[seenFcm] }) + '\n'
    )
  }
}, 200)
console.log(`APNs mock on ${apns.url}, FCM mock on ${fcm.url}; files in ${dir}`)
