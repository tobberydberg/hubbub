import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { ApnsProvider, buildApnsRequest, classifyApnsResponse } from '../src/providers/apns.ts'
import type { ApnsConfig } from '../src/providers/apns.ts'
import {
  FcmProvider,
  buildFcmMessage,
  classifyFcmResponse,
  parseServiceAccount
} from '../src/providers/fcm.ts'
import { FakeProvider } from '../src/providers/fake.ts'
import { silentLogger } from '../src/log.ts'
import type { PushMessage } from '../src/providers/types.ts'
import { startApnsMock } from './mocks/apns-mock.ts'
import { startFcmMock } from './mocks/fcm-mock.ts'
import { hexToken } from './helpers.ts'

const message = (type: PushMessage['type'], priority: PushMessage['priority'] = 'high'): PushMessage => ({
  type,
  priority,
  subject: 'c3ViamVjdA==',
  signature: 'c2lnbmF0dXJl'
})

const timing = { alertExpirationSeconds: 86400, voipExpirationSeconds: 30, backgroundExpirationSeconds: 3600 }
const base = { topic: 'io.github.tobberydberg.hubbub', alertBody: 'New notification', ...timing }

test('APNs: an alert is a mutable placeholder the app replaces, carrying subject and signature', () => {
  const r = buildApnsRequest(
    { platform: 'apns', environment: 'production', token: 'aa' },
    message('alert'),
    base,
    1000
  )
  assert.equal(r.token, 'aa')
  assert.deepEqual(r.headers, {
    'apns-topic': 'io.github.tobberydberg.hubbub',
    'apns-push-type': 'alert',
    'apns-priority': '10',
    'apns-expiration': String(1000 + 86400)
  })
  assert.deepEqual(r.payload, {
    aps: { alert: { body: 'New notification' }, sound: 'default', 'mutable-content': 1 },
    subject: 'c3ViamVjdA==',
    signature: 'c2lnbmF0dXJl'
  })
  const normal = buildApnsRequest(
    { platform: 'apns', environment: 'production', token: 'aa' },
    message('alert', 'normal'),
    base,
    0
  )
  assert.equal(normal.headers['apns-priority'], '5')
})

test('APNs: deletes are silent background pushes with priority 5', () => {
  const r = buildApnsRequest(
    { platform: 'apns', environment: 'sandbox', token: 'aa', voipToken: 'bb' },
    message('background', 'normal'),
    base,
    1000
  )
  assert.equal(r.token, 'aa')
  assert.equal(r.headers['apns-push-type'], 'background')
  assert.equal(r.headers['apns-priority'], '5')
  assert.deepEqual(r.payload.aps, { 'content-available': 1 })
})

test('APNs: calls go to the PushKit token and the .voip topic, or as an alert without one', () => {
  const voip = buildApnsRequest(
    { platform: 'apns', environment: 'production', token: 'aa', voipToken: 'bb' },
    message('voip'),
    base,
    1000
  )
  assert.equal(voip.token, 'bb')
  assert.equal(voip.headers['apns-topic'], 'io.github.tobberydberg.hubbub.voip')
  assert.equal(voip.headers['apns-push-type'], 'voip')
  assert.equal(voip.headers['apns-priority'], '10')
  assert.equal(voip.headers['apns-expiration'], '1030')
  assert.deepEqual(voip.payload, { aps: {}, subject: 'c3ViamVjdA==', signature: 'c2lnbmF0dXJl' })

  const fallback = buildApnsRequest(
    { platform: 'apns', environment: 'production', token: 'aa' },
    message('voip', 'normal'),
    base,
    1000
  )
  assert.equal(fallback.token, 'aa')
  assert.equal(fallback.headers['apns-push-type'], 'alert')
  assert.equal(fallback.headers['apns-priority'], '10')
})

test('APNs: answers map to outcomes', () => {
  assert.deepEqual(classifyApnsResponse(200, undefined), { ok: true })
  const reason = (s: number, r?: string) => {
    const x = classifyApnsResponse(s, r)
    return x.ok ? 'ok' : x.reason
  }
  assert.equal(reason(410, 'Unregistered'), 'unregistered')
  assert.equal(reason(400, 'BadDeviceToken'), 'unregistered')
  assert.equal(reason(400, 'DeviceTokenNotForTopic'), 'rejected')
  assert.equal(reason(403, 'InvalidProviderToken'), 'rejected')
  assert.equal(reason(429, 'TooManyRequests'), 'rate-limited')
  assert.equal(reason(503, 'ServiceUnavailable'), 'unavailable')
})

const apnsKey = generateKeyPairSync('ec', { namedCurve: 'P-256' })
const apnsMock = await startApnsMock({
  publicKey: apnsKey.publicKey,
  keyId: 'ABC123DEFG',
  teamId: 'TEAM123456',
  topic: 'io.github.tobberydberg.hubbub'
})
const apnsConfig: ApnsConfig = {
  ...base,
  keyPem: apnsKey.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
  keyId: 'ABC123DEFG',
  teamId: 'TEAM123456',
  environments: ['production', 'sandbox'],
  urls: { production: apnsMock.url, sandbox: apnsMock.url },
  requestTimeoutMs: 5000
}
const apns = new ApnsProvider(apnsConfig)
after(async () => {
  await apns.close()
  await apnsMock.close()
})

test('APNs provider: alert, background and VoIP pushes reach the mock as Apple wants them', async () => {
  const token = hexToken('a1')
  const voipToken = hexToken('b2')
  const target = { platform: 'apns' as const, environment: 'production' as const, token, voipToken }
  for (const type of ['alert', 'background', 'voip'] as const) {
    assert.deepEqual(await apns.send(target, message(type, type === 'background' ? 'normal' : 'high')), {
      ok: true
    })
  }
  const got = apnsMock.requests.slice(-3)
  assert.deepEqual(
    got.map((r) => [r.status, r.headers['apns-push-type'], r.token === voipToken ? 'voip-token' : 'token']),
    [
      [200, 'alert', 'token'],
      [200, 'background', 'token'],
      [200, 'voip', 'voip-token']
    ]
  )
  // One provider token, reused
  assert.equal(new Set(got.map((r) => r.headers.authorization)).size, 1)
})

test('APNs provider: gone tokens are reported as unregistered, wrong ones too', async () => {
  const send = (token: string) =>
    apns.send({ platform: 'apns', environment: 'sandbox', token }, message('alert'))
  assert.deepEqual(await send(hexToken('dead')), {
    ok: false,
    reason: 'unregistered',
    detail: '410 Unregistered'
  })
  assert.deepEqual(await send(hexToken('bad')), {
    ok: false,
    reason: 'unregistered',
    detail: '400 BadDeviceToken'
  })
  assert.deepEqual(await send(hexToken('5103')), {
    ok: false,
    reason: 'rate-limited',
    detail: '429 TooManyRequests'
  })
})

test('APNs provider: an expired provider token is replaced and the push retried once', async () => {
  apnsMock.expireTokens(1)
  const before = apnsMock.requests.length
  const r = await apns.send(
    { platform: 'apns', environment: 'production', token: hexToken() },
    message('alert')
  )
  assert.deepEqual(r, { ok: true })
  const two = apnsMock.requests.slice(before)
  assert.deepEqual(
    two.map((x) => x.status),
    [403, 200]
  )
  assert.notEqual(two[0]!.headers.authorization, two[1]!.headers.authorization)
})

test('APNs provider: keeps to the number of requests at once APNs allows, and loses none', async () => {
  // APNs announces how many streams it takes at once; going over gets the extra ones refused
  const strict = await startApnsMock({
    publicKey: apnsKey.publicKey,
    keyId: 'ABC123DEFG',
    teamId: 'TEAM123456',
    topic: 'io.github.tobberydberg.hubbub',
    maxConcurrentStreams: 5
  })
  const provider = new ApnsProvider({ ...apnsConfig, urls: { production: strict.url, sandbox: strict.url } })
  try {
    const results = await Promise.all(
      Array.from({ length: 200 }, (_, i) =>
        provider.send(
          { platform: 'apns', environment: 'production', token: hexToken(`c${i}`) },
          message('alert')
        )
      )
    )
    assert.equal(results.filter((r) => !r.ok).length, 0)
    assert.equal(strict.requests.length, 200)
    assert.ok(strict.peakStreams() <= 5, `peak ${strict.peakStreams()}`)
  } finally {
    await provider.close()
    await strict.close()
  }
})

test('APNs provider: a disabled environment, a wrong key and an unreachable server', async () => {
  const prodOnly = new ApnsProvider({ ...apnsConfig, environments: ['production'] })
  const r = await prodOnly.send(
    { platform: 'apns', environment: 'sandbox', token: hexToken() },
    message('alert')
  )
  assert.equal(r.ok, false)
  assert.equal(!r.ok && r.reason, 'not-configured')
  await prodOnly.close()

  const other = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({
    type: 'pkcs8',
    format: 'pem'
  }) as string
  const wrongKey = new ApnsProvider({ ...apnsConfig, keyPem: other })
  const w = await wrongKey.send(
    { platform: 'apns', environment: 'production', token: hexToken() },
    message('alert')
  )
  assert.deepEqual(w, { ok: false, reason: 'rejected', detail: '403 InvalidProviderToken' })
  await wrongKey.close()

  const down = new ApnsProvider({
    ...apnsConfig,
    urls: { production: 'http://127.0.0.1:1', sandbox: 'http://127.0.0.1:1' }
  })
  const d = await down.send(
    { platform: 'apns', environment: 'production', token: hexToken() },
    message('alert')
  )
  assert.equal(!d.ok && d.reason, 'unavailable')
  await down.close()

  assert.throws(
    () =>
      new ApnsProvider({
        ...apnsConfig,
        keyPem: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
          type: 'pkcs8',
          format: 'pem'
        }) as string
      })
  )
})

test('FCM: data messages with Android priority and TTL by push type', () => {
  const target = { platform: 'fcm' as const, token: 'tok' }
  const cfg = { alertTtlSeconds: 86400, voipTtlSeconds: 30, backgroundTtlSeconds: 3600 }
  assert.deepEqual(buildFcmMessage(target, message('alert'), cfg), {
    message: {
      token: 'tok',
      data: { subject: 'c3ViamVjdA==', signature: 'c2lnbmF0dXJl' },
      android: { priority: 'high', ttl: '86400s' }
    }
  })
  assert.equal(
    (buildFcmMessage(target, message('alert', 'normal'), cfg).message as { android: { priority: string } })
      .android.priority,
    'normal'
  )
  assert.deepEqual(
    (buildFcmMessage(target, message('voip', 'normal'), cfg).message as { android: unknown }).android,
    { priority: 'high', ttl: '30s' }
  )
  assert.deepEqual(
    (buildFcmMessage(target, message('background', 'normal'), cfg).message as { android: unknown }).android,
    { priority: 'normal', ttl: '3600s' }
  )
})

test('FCM: answers map to outcomes', () => {
  const err = (status: number, code: string, message = '') =>
    JSON.stringify({ error: { status: code, message, details: [{ errorCode: code }] } })
  const reason = (s: number, b: string) => {
    const x = classifyFcmResponse(s, b)
    return x.ok ? 'ok' : x.reason
  }
  assert.equal(reason(200, ''), 'ok')
  assert.equal(reason(404, err(404, 'UNREGISTERED')), 'unregistered')
  assert.equal(
    reason(400, err(400, 'INVALID_ARGUMENT', 'The registration token is not a valid FCM registration token')),
    'unregistered'
  )
  assert.equal(reason(400, err(400, 'INVALID_ARGUMENT', 'Invalid value at message.android.ttl')), 'rejected')
  assert.equal(reason(403, err(403, 'SENDER_ID_MISMATCH')), 'rejected')
  assert.equal(reason(429, err(429, 'QUOTA_EXCEEDED')), 'rate-limited')
  assert.equal(reason(503, 'oops'), 'unavailable')
  assert.throws(() => parseServiceAccount('{"type":"authorized_user"}'))
})

const fcmMock = await startFcmMock()
const sa = parseServiceAccount(fcmMock.serviceAccountJson)
const fcm = new FcmProvider({
  serviceAccount: sa,
  projectId: fcmMock.projectId,
  apiUrl: fcmMock.url,
  tokenUrl: fcmMock.tokenUrl,
  alertTtlSeconds: 86400,
  voipTtlSeconds: 30,
  backgroundTtlSeconds: 3600,
  requestTimeoutMs: 5000
})
after(() => fcmMock.close())

test('FCM provider: gets one access token and sends data messages', async () => {
  const token = 'dGVzdC10b2tlbg:' + 'A'.repeat(140)
  assert.deepEqual(await fcm.send({ platform: 'fcm', token }, message('alert')), { ok: true })
  assert.deepEqual(await fcm.send({ platform: 'fcm', token }, message('background', 'normal')), { ok: true })
  assert.equal(fcmMock.tokensIssued, 1)
  const last = fcmMock.messages.at(-1)!
  assert.equal(last.message.token, token)
  assert.deepEqual(last.message.data, { subject: 'c3ViamVjdA==', signature: 'c2lnbmF0dXJl' })
})

test('FCM provider: a revoked access token is replaced and the push retried', async () => {
  fcmMock.revokeAccessTokens()
  const before = fcmMock.tokensIssued
  assert.deepEqual(await fcm.send({ platform: 'fcm', token: 'x'.repeat(40) }, message('alert')), { ok: true })
  assert.equal(fcmMock.tokensIssued, before + 1)
})

test('FCM provider: gone, invalid and throttled tokens', async () => {
  const reason = async (token: string) => {
    const r = await fcm.send({ platform: 'fcm', token }, message('alert'))
    return r.ok ? 'ok' : r.reason
  }
  assert.equal(await reason('fcm-gone' + 'x'.repeat(40)), 'unregistered')
  assert.equal(await reason('fcm-invalid' + 'x'.repeat(40)), 'unregistered')
  assert.equal(await reason('fcm-busy' + 'x'.repeat(40)), 'rate-limited')
})

test('the fake provider accepts pushes, records no tokens, and knows dead ones', async () => {
  const fake = new FakeProvider(silentLogger)
  assert.deepEqual(
    await fake.send({ platform: 'apns', environment: 'sandbox', token: 'ab'.repeat(32) }, message('alert')),
    { ok: true }
  )
  const dead = await fake.send(
    { platform: 'apns', environment: 'sandbox', token: 'deadbeef' + 'ab'.repeat(28) },
    message('alert')
  )
  assert.equal(!dead.ok && dead.reason, 'unregistered')
  assert.ok(!JSON.stringify(fake.deliveries).includes('abab'))
})
