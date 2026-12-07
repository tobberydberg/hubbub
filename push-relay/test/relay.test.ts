// The relay over HTTP, in-process with the fake provider: the contract's endpoints, their errors, the
// protections (signatures, rate limits, allow-list) and the admin endpoints.

import { test, describe, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { FakeProvider } from '../src/providers/fake.ts'
import { silentLogger } from '../src/log.ts'
import {
  form,
  hexToken,
  notificationsForm,
  phoneDecrypt,
  rsaKeyPair,
  serverNotification,
  serverRegistration,
  sha512Hex,
  startRelay
} from './helpers.ts'
import type { KeyPair } from './helpers.ts'

const user = rsaKeyPair()
const deviceKey = rsaKeyPair()

/** A phone registered with "the server": what it would send to the relay. */
function phone(
  u: KeyPair = user,
  tokenId = Math.floor(Math.random() * 1e6),
  pushToken = `apns:sandbox:${hexToken()}:${hexToken()}`
) {
  const reg = serverRegistration(u, 'alice@cloud.example.com', tokenId)
  return {
    reg,
    pushToken,
    fields: {
      pushToken,
      deviceIdentifier: reg.deviceIdentifier,
      deviceIdentifierSignature: reg.signature,
      userPublicKey: reg.publicKey
    },
    device: { deviceIdentifier: reg.deviceIdentifier, pushTokenHash: sha512Hex(pushToken) }
  }
}

async function call(url: string, init: RequestInit & { method?: string }) {
  const res = await fetch(url, init)
  const text = await res.text()
  let body: Record<string, unknown> = {}
  try {
    body = JSON.parse(text)
  } catch {
    body = { text }
  }
  return { status: res.status, body, headers: res.headers }
}

const fake = new FakeProvider(silentLogger)
const relay = await startRelay({ APNS_MODE: 'fake', FCM_MODE: 'fake' }, { apns: fake, fcm: fake })
after(() => relay.app.shutdown())

const register = (fields: Record<string, string>, url = relay.url) =>
  call(`${url}/devices`, { method: 'POST', ...form(fields) })
const notify = (items: unknown[], url = relay.url, headers: Record<string, string> = {}) => {
  const init = notificationsForm(items)
  return call(`${url}/notifications`, {
    ...init,
    headers: { ...(init.headers as Record<string, string>), ...headers }
  })
}

describe('POST /devices', () => {
  test('registers a device, and again (update)', async () => {
    const p = phone()
    assert.deepEqual(await register(p.fields), {
      status: 200,
      body: { success: true },
      headers: (await register(p.fields)).headers
    })
    const metrics = await (await fetch(`${relay.adminUrl}/metrics`)).text()
    assert.match(metrics, /push_relay_device_registrations_total\{result="created"\} \d+/)
    assert.match(metrics, /push_relay_device_registrations_total\{result="updated"\} \d+/)
  })

  test('refuses a bad signature, a bad key, a bad token, missing fields', async () => {
    const p = phone()
    const other = phone()
    const check = async (fields: Record<string, string>, status: number, message: string) => {
      const r = await register(fields)
      assert.equal(r.status, status, message)
      assert.equal(r.body.message, message)
    }
    await check({ ...p.fields, deviceIdentifierSignature: other.reg.signature }, 400, 'INVALID_SIGNATURE')
    await check({ ...p.fields, userPublicKey: rsaKeyPair().publicPem }, 400, 'INVALID_SIGNATURE')
    await check({ ...p.fields, userPublicKey: 'junk' }, 400, 'INVALID_USER_PUBLIC_KEY')
    await check({ ...p.fields, pushToken: 'hello' }, 400, 'INVALID_PUSH_TOKEN')
    await check({ ...p.fields, pushToken: hexToken() }, 400, 'INVALID_PUSH_TOKEN')
    await check({ ...p.fields, deviceIdentifier: 'abc' }, 400, 'INVALID_DEVICE_IDENTIFIER')
    const { pushToken: _, ...noToken } = p.fields
    await check(noToken, 400, 'MISSING_FIELD')
  })

  test('accepts a JSON body', async () => {
    const p = phone()
    const r = await call(`${relay.url}/devices`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(p.fields)
    })
    assert.equal(r.status, 200)
  })

  test('refuses other media types and oversized bodies', async () => {
    const r = await call(`${relay.url}/devices`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: 'x=1'
    })
    assert.equal(r.status, 415)
    const big = await call(`${relay.url}/devices`, {
      method: 'POST',
      ...form({ pushToken: 'x'.repeat(20_000) })
    })
    assert.equal(big.status, 413)
  })
})

describe('DELETE /devices', () => {
  test('removes a device with the form body or the query string (Talk for Android)', async () => {
    const a = phone()
    await register(a.fields)
    const { pushToken: _a, ...removeA } = a.fields
    assert.equal((await call(`${relay.url}/devices`, { method: 'DELETE', ...form(removeA) })).status, 200)
    assert.equal((await call(`${relay.url}/devices`, { method: 'DELETE', ...form(removeA) })).status, 403)

    const b = phone()
    await register(b.fields)
    const { pushToken: _b, ...removeB } = b.fields
    const r = await call(`${relay.url}/devices?${new URLSearchParams(removeB)}`, { method: 'DELETE' })
    assert.equal(r.status, 200)
  })

  test('needs the server signature', async () => {
    const a = phone()
    await register(a.fields)
    const { pushToken: _, ...remove } = a.fields
    const r = await call(`${relay.url}/devices`, {
      method: 'DELETE',
      ...form({ ...remove, deviceIdentifierSignature: phone().reg.signature })
    })
    assert.equal(r.status, 403)
    assert.equal(r.body.message, 'INVALID_SIGNATURE')
  })
})

describe('POST /notifications', () => {
  test('delivers verified notifications and answers like a push proxy', async () => {
    const p = phone()
    await register(p.fields)
    const before = fake.deliveries.length
    const items = [
      serverNotification(user, deviceKey.publicPem, p.device, { nid: 1, app: 'spreed', subject: 'hi' }),
      serverNotification(
        user,
        deviceKey.publicPem,
        p.device,
        { nid: 1, delete: true },
        'normal',
        'background'
      ),
      serverNotification(
        user,
        deviceKey.publicPem,
        p.device,
        { nid: 2, app: 'spreed', type: 'call' },
        'high',
        'voip'
      )
    ]
    const r = await notify(items)
    assert.equal(r.status, 200)
    assert.deepEqual(r.body, { failed: 0, unknown: [] })
    // In the server's order for one device
    assert.deepEqual(
      fake.deliveries.slice(before).map((d) => [d.type, d.voip]),
      [
        ['alert', false],
        ['background', false],
        ['voip', true]
      ]
    )
    // What the phone gets still decrypts on the phone
    assert.deepEqual(
      phoneDecrypt(user.publicPem, deviceKey.privatePem, items[0]!.subject, items[0]!.signature),
      {
        nid: 1,
        app: 'spreed',
        subject: 'hi'
      }
    )
  })

  test('unknown devices are listed so the server forgets them; nothing else is', async () => {
    const known = phone()
    await register(known.fields)
    const stranger = phone()
    const r = await notify([
      serverNotification(user, deviceKey.publicPem, stranger.device, { nid: 1 }),
      serverNotification(user, deviceKey.publicPem, stranger.device, { nid: 2 }),
      serverNotification(user, deviceKey.publicPem, known.device, { nid: 3 })
    ])
    assert.deepEqual(r.body, { failed: 0, unknown: [stranger.reg.deviceIdentifier] })
  })

  test('a token the push service calls gone is forgotten and reported unknown', async () => {
    const p = phone(user, 7, `apns:production:deadbeef${'00'.repeat(28)}`)
    await register(p.fields)
    const first = await notify([serverNotification(user, deviceKey.publicPem, p.device, { nid: 1 })])
    assert.deepEqual(first.body, { failed: 0, unknown: [p.reg.deviceIdentifier] })
    assert.deepEqual((await relay.app.store.get(p.reg.deviceIdentifier)).length, 0)
  })

  test('wrong signatures, other push tokens and garbage count as failed, not unknown', async () => {
    const p = phone()
    await register(p.fields)
    const stranger = rsaKeyPair()
    const r = await notify([
      serverNotification(stranger, deviceKey.publicPem, p.device, { nid: 1 }),
      serverNotification(
        user,
        deviceKey.publicPem,
        { ...p.device, pushTokenHash: sha512Hex('other') },
        { nid: 2 }
      ),
      { deviceIdentifier: 'nope' },
      'not json'
    ])
    assert.deepEqual(r.body, { failed: 4, unknown: [] })
  })

  test('someone registering a known device identifier with their own key changes nothing', async () => {
    const real = phone(user, 4242)
    await register(real.fields)
    // The squatter computes the same identifier (cloud ID and token number are guessable) and signs it
    const squatter = rsaKeyPair()
    const fake2 = phone(squatter, 4242, `apns:sandbox:${hexToken()}`)
    assert.equal(fake2.reg.deviceIdentifier, real.reg.deviceIdentifier)
    assert.equal((await register(fake2.fields)).status, 200)
    const before = fake.deliveries.length
    const r = await notify([serverNotification(user, deviceKey.publicPem, real.device, { nid: 1 })])
    assert.deepEqual(r.body, { failed: 0, unknown: [] })
    assert.equal(fake.deliveries.length, before + 1)
    // Their pushes don't go anywhere: they can't sign as the server
    const theirs = await notify([serverNotification(squatter, deviceKey.publicPem, fake2.device, { nid: 2 })])
    assert.deepEqual(theirs.body, { failed: 0, unknown: [] })
    assert.equal(
      fake.deliveries.length,
      before + 2,
      'their own record is theirs to push to, with their own key'
    )
    const cross = await notify([serverNotification(squatter, deviceKey.publicPem, real.device, { nid: 3 })])
    assert.deepEqual(cross.body, { failed: 1, unknown: [] })
  })

  test('a JSON body works; an empty one is fine; too many is 413', async (t) => {
    const p = phone()
    await register(p.fields)
    const n = serverNotification(user, deviceKey.publicPem, p.device, { nid: 1 })
    const r = await call(`${relay.url}/notifications`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ notifications: [JSON.stringify(n), n] })
    })
    assert.deepEqual(r.body, { failed: 0, unknown: [] })
    assert.deepEqual((await notify([])).body, { failed: 0, unknown: [] })

    const few = await startRelay({ MAX_NOTIFICATIONS_PER_REQUEST: '2' }, { apns: fake })
    t.after(() => few.app.shutdown())
    const many = await notify([n, n, n], few.url)
    assert.equal(many.status, 413)
    assert.equal(many.body.message, 'TOO_MANY_NOTIFICATIONS')
    const small = await startRelay({ MAX_BODY_BYTES: '2048' }, { apns: fake })
    t.after(() => small.app.shutdown())
    const big = await notify([n, n], small.url)
    assert.equal(big.status, 413)
    assert.equal(big.body.message, 'BODY_TOO_LARGE')
  })

  test('a request with an h2c Upgrade header (curl asking for HTTP/2) is answered normally', async () => {
    const status = await new Promise<number>((resolve, reject) => {
      const url = new URL(`${relay.url}/notifications`)
      const req = http.request(
        {
          host: url.hostname,
          port: url.port,
          path: url.pathname,
          method: 'POST',
          headers: {
            connection: 'Upgrade, HTTP2-Settings',
            upgrade: 'h2c',
            'http2-settings': 'AAMAAABkAAQCAAAAAAIAAAAA',
            'content-type': 'application/x-www-form-urlencoded'
          }
        },
        (res) => {
          res.resume()
          resolve(res.statusCode ?? 0)
        }
      )
      req.on('error', reject)
      req.end('')
    })
    assert.equal(status, 200)
  })
})

describe('protections', () => {
  test('an allow-list of servers, and subscription keys', async () => {
    const restricted = await startRelay({ ALLOWED_SERVERS: '10.0.0.0/8' }, { apns: fake })
    const r = await notify([], restricted.url)
    assert.equal(r.status, 403)
    assert.equal(r.body.message, 'SERVER_NOT_ALLOWED')
    await restricted.app.shutdown()

    const local = await startRelay({ ALLOWED_SERVERS: '127.0.0.1, ::1' }, { apns: fake })
    assert.equal((await notify([], local.url)).status, 200)
    await local.app.shutdown()

    const byName = await startRelay({ ALLOWED_SERVERS: 'localhost' }, { apns: fake })
    assert.equal((await notify([], byName.url)).status, 200)
    await byName.app.shutdown()
  })

  test('subscription keys let a server in', async (t) => {
    const { writeFileSync, mkdtempSync } = await import('node:fs')
    const { join } = await import('node:path')
    const { tmpdir } = await import('node:os')
    const dir = mkdtempSync(join(tmpdir(), 'relay-'))
    writeFileSync(join(dir, 'keys'), '# comment\nAAAAA-BBBBB-CCCCC-DDDDD-EEEEE\n')
    const keyed = await startRelay({ SUBSCRIPTION_KEYS_FILE: join(dir, 'keys') }, { apns: fake })
    t.after(() => keyed.app.shutdown())
    assert.equal((await notify([], keyed.url)).status, 403)
    assert.equal((await notify([], keyed.url, { 'x-nextcloud-subscription-key': 'nope' })).status, 403)
    assert.equal(
      (await notify([], keyed.url, { 'x-nextcloud-subscription-key': 'AAAAA-BBBBB-CCCCC-DDDDD-EEEEE' }))
        .status,
      200
    )
  })

  test('rate limits per source, per device identifier and per device', async () => {
    const limited = await startRelay(
      {
        RATE_REGISTRATIONS_PER_SOURCE_PER_MINUTE: '1',
        RATE_REGISTRATIONS_PER_SOURCE_BURST: '3',
        RATE_REGISTRATIONS_PER_DEVICE_PER_MINUTE: '1',
        RATE_REGISTRATIONS_PER_DEVICE_BURST: '1',
        RATE_PUSHES_PER_DEVICE_PER_MINUTE: '1',
        RATE_PUSHES_PER_DEVICE_BURST: '2',
        RATE_NOTIFICATIONS_PER_SOURCE_PER_MINUTE: '1',
        RATE_NOTIFICATIONS_PER_SOURCE_BURST: '5'
      },
      { apns: fake }
    )
    const p = phone()
    assert.equal((await register(p.fields, limited.url)).status, 200)
    assert.equal((await register(p.fields, limited.url)).status, 429, 'same device again')
    assert.equal((await register(phone().fields, limited.url)).status, 200)
    assert.equal((await register(phone().fields, limited.url)).status, 429, 'source limit')

    const n = () => serverNotification(user, deviceKey.publicPem, p.device, { nid: 1 })
    assert.deepEqual((await notify([n(), n(), n()], limited.url)).body, { failed: 1, unknown: [] })
    assert.equal((await notify([n(), n(), n()], limited.url)).status, 429, 'source notification limit')
    const metrics = await (await fetch(`${limited.adminUrl}/metrics`)).text()
    assert.match(metrics, /push_relay_rate_limited_total\{scope="device"\} 1/)
    assert.match(metrics, /push_relay_rate_limited_total\{scope="source_notifications"\} 1/)
    await limited.app.shutdown()
  })

  test('X-Forwarded-For is only believed from trusted proxies', async () => {
    const behind = await startRelay(
      { TRUSTED_PROXIES: '127.0.0.1/32', ALLOWED_SERVERS: '203.0.113.7' },
      { apns: fake }
    )
    assert.equal(
      (await notify([], behind.url, { 'x-forwarded-for': '198.51.100.1, 203.0.113.7' })).status,
      200
    )
    assert.equal(
      (await notify([], behind.url, { 'x-forwarded-for': '203.0.113.7, 198.51.100.1' })).status,
      403
    )
    await behind.app.shutdown()
    const direct = await startRelay({ ALLOWED_SERVERS: '203.0.113.7' }, { apns: fake })
    assert.equal((await notify([], direct.url, { 'x-forwarded-for': '203.0.113.7' })).status, 403)
    await direct.app.shutdown()
  })
})

describe('routing and admin endpoints', () => {
  test('base path, unknown routes and methods', async () => {
    const prefixed = await startRelay({ BASE_PATH: '/hubbub/' }, { apns: fake })
    assert.equal((await notify([], prefixed.url + '/hubbub')).status, 200)
    assert.equal((await notify([], prefixed.url)).status, 404)
    assert.equal((await call(`${prefixed.url}/hubbub/`, { method: 'GET' })).status, 200)
    await prefixed.app.shutdown()
    const r = await call(`${relay.url}/notifications`, { method: 'GET' })
    assert.equal(r.status, 405)
    assert.equal(r.headers.get('allow'), 'POST')
    assert.equal(
      (await call(`${relay.url}/metrics`, { method: 'GET' })).status,
      404,
      'metrics are not public'
    )
  })

  test('health, readiness and metrics on the admin port', async () => {
    assert.equal((await fetch(`${relay.adminUrl}/healthz`)).status, 200)
    assert.equal((await fetch(`${relay.adminUrl}/readyz`)).status, 200)
    const res = await fetch(`${relay.adminUrl}/metrics`)
    assert.match(res.headers.get('content-type') ?? '', /text\/plain; version=0.0.4/)
    const text = await res.text()
    for (const name of [
      'push_relay_http_requests_total',
      'push_relay_notifications_total',
      'push_relay_pushes_total',
      'push_relay_uptime_seconds'
    ]) {
      assert.ok(text.includes(`# TYPE ${name}`), name)
    }
  })

  test('readiness fails when the store is down, and during shutdown', async () => {
    const down = await startRelay({ STORE: 'redis', REDIS_URL: 'redis://127.0.0.1:1' }, { apns: fake })
    assert.equal((await fetch(`${down.adminUrl}/readyz`)).status, 503)
    const p = phone()
    const r = await register(p.fields, down.url)
    assert.equal(r.status, 503)
    assert.equal(r.headers.get('retry-after'), '30')
    assert.equal(
      (await notify([serverNotification(user, deviceKey.publicPem, p.device, { nid: 1 })], down.url)).status,
      503
    )
    await down.app.shutdown()

    const stopping = await startRelay({ SHUTDOWN_DELAY_SECONDS: '1' }, { apns: fake })
    const done = stopping.app.shutdown()
    await new Promise((r2) => setTimeout(r2, 100))
    assert.equal((await fetch(`${stopping.adminUrl}/readyz`)).status, 503)
    await done
  })
})
