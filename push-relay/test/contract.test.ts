import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  ContractError,
  notificationEntries,
  parseDeviceRegistration,
  parseDeviceRemoval,
  parseNotification
} from '../src/contract.ts'
import type { Fields } from '../src/contract.ts'
import { parsePushToken } from '../src/pushtoken.ts'
import { parseFields } from '../src/server.ts'

const recording = JSON.parse(
  readFileSync(new URL('./fixtures/nextcloud-35-recording.json', import.meta.url), 'utf8')
)
const reg = recording.device.registration

const fields = (o: Record<string, string | string[]>): Fields =>
  new Map(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? v : [v]]))

const code = (fn: () => unknown): string => {
  try {
    fn()
  } catch (err) {
    assert.ok(err instanceof ContractError)
    return err.code
  }
  assert.fail('expected a ContractError')
}

test('the server sends PHP form arrays; entries come out in index order', () => {
  const body = recording.requests.find((r: { expect: unknown[] }) => r.expect.length === 2).body
  const f = parseFields('application/x-www-form-urlencoded', Buffer.from(body), new URLSearchParams())
  const entries = notificationEntries(f)
  assert.equal(entries.length, 2)
  assert.equal(JSON.parse(entries[0]!).type, 'voip')
  assert.equal(JSON.parse(entries[1]!).type, 'background')

  const mixed = fields({
    'notifications[10]': 'c',
    'notifications[2]': 'b',
    'notifications[]': ['d', 'e'],
    other: 'x'
  })
  mixed.set('notifications[0]', ['a'])
  assert.deepEqual(notificationEntries(mixed), ['a', 'b', 'c', 'd', 'e'])
})

test('a JSON body with a notifications array works too', () => {
  const item = { deviceIdentifier: reg.deviceIdentifier }
  const f = parseFields(
    'application/json',
    Buffer.from(JSON.stringify({ notifications: [item, 'raw'] })),
    new URLSearchParams()
  )
  assert.deepEqual(notificationEntries(f), [JSON.stringify(item), 'raw'])
})

test('every recorded notification parses, with the escaped slashes PHP writes', () => {
  for (const r of recording.requests) {
    for (const [, json] of new URLSearchParams(r.body)) {
      assert.ok(json.includes('\\/'), 'PHP escapes slashes in base64')
      const n = parseNotification(json)
      assert.equal(n.subject.length, 256)
      assert.equal(n.signature.length, 256)
      assert.equal(n.deviceIdentifier, reg.deviceIdentifier)
    }
  }
})

test('notifications are checked strictly', () => {
  const good = JSON.parse(new URLSearchParams(recording.requests[0].body).get('notifications[0]')!)
  assert.equal(parseNotification(good).type, 'alert')
  assert.equal(parseNotification({ ...good, priority: undefined, type: undefined }).priority, 'normal')
  assert.equal(
    code(() => parseNotification('{')),
    'INVALID_JSON'
  )
  assert.equal(
    code(() => parseNotification('[]')),
    'INVALID_NOTIFICATION'
  )
  assert.equal(
    code(() => parseNotification('x'.repeat(5000))),
    'NOTIFICATION_TOO_LARGE'
  )
  assert.equal(
    code(() => parseNotification({ ...good, deviceIdentifier: 'abc' })),
    'INVALID_DEVICE_IDENTIFIER'
  )
  assert.equal(
    code(() => parseNotification({ ...good, pushTokenHash: 'ABC' })),
    'INVALID_PUSHTOKEN_HASH'
  )
  assert.equal(
    code(() => parseNotification({ ...good, pushTokenHash: good.pushTokenHash.toUpperCase() })),
    'INVALID_PUSHTOKEN_HASH'
  )
  assert.equal(
    code(() => parseNotification({ ...good, subject: 'not base64!' })),
    'INVALID_SUBJECT'
  )
  assert.equal(
    code(() => parseNotification({ ...good, subject: 'AAAA' })),
    'INVALID_SUBJECT'
  )
  assert.equal(
    code(() => parseNotification({ ...good, signature: 123 })),
    'INVALID_SIGNATURE'
  )
  assert.equal(
    code(() => parseNotification({ ...good, type: 'critical' })),
    'INVALID_TYPE'
  )
  assert.equal(
    code(() => parseNotification({ ...good, priority: 'urgent' })),
    'INVALID_PRIORITY'
  )
})

test('device registration fields are validated', () => {
  const ok = {
    pushToken: recording.device.pushToken,
    deviceIdentifier: reg.deviceIdentifier,
    deviceIdentifierSignature: reg.signature,
    userPublicKey: reg.publicKey
  }
  assert.equal(parseDeviceRegistration(fields(ok)).pushToken, ok.pushToken)
  assert.equal(parseDeviceRemoval(fields(ok)).deviceIdentifier, reg.deviceIdentifier)
  assert.equal(
    code(() => parseDeviceRegistration(fields({ ...ok, pushToken: '' }))),
    'MISSING_FIELD'
  )
  assert.equal(
    code(() => parseDeviceRegistration(fields({ ...ok, pushToken: 'x'.repeat(5000) }))),
    'FIELD_TOO_LONG'
  )
  assert.equal(
    code(() => parseDeviceRegistration(fields({ ...ok, deviceIdentifier: 'abc' }))),
    'INVALID_DEVICE_IDENTIFIER'
  )
  assert.equal(
    code(() => parseDeviceRegistration(fields({ ...ok, deviceIdentifierSignature: '###' }))),
    'INVALID_DEVICEIDENTIFIERSIGNATURE'
  )
  assert.equal(
    code(() => parseDeviceRegistration(fields({ ...ok, pushToken: ['a', 'b'] }))),
    'MISSING_FIELD'
  )
  const { pushToken: _, ...removal } = ok
  assert.equal(
    code(() => parseDeviceRegistration(fields(removal))),
    'MISSING_FIELD'
  )
})

test('Hubbub push tokens and the Talk apps’ tokens', () => {
  const a = 'ab'.repeat(32)
  const v = 'cd'.repeat(32)
  const strict = { legacy: false as const }
  assert.deepEqual(parsePushToken(`apns:production:${a}`, strict), {
    platform: 'apns',
    environment: 'production',
    token: a
  })
  assert.deepEqual(parsePushToken(`apns:sandbox:${a.toUpperCase()}:${v}`, strict), {
    platform: 'apns',
    environment: 'sandbox',
    token: a,
    voipToken: v
  })
  assert.deepEqual(parsePushToken('fcm:' + 'f'.repeat(40) + ':APA91b-x_y', strict), {
    platform: 'fcm',
    token: 'f'.repeat(40) + ':APA91b-x_y'
  })
  for (const bad of [
    `apns:staging:${a}`,
    `apns:production:${a.slice(1)}`,
    `apns:production:${'zz'.repeat(32)}`,
    `apns:production:${a}:${v}:${v}`,
    `apns:production:${a}:`,
    'fcm:short',
    'fcm:' + 'a'.repeat(30) + ' spaced',
    `${a} ${v}`,
    ''
  ]) {
    assert.equal(parsePushToken(bad, strict), null, bad)
  }
  const legacy = { legacy: 'production' as const }
  assert.deepEqual(parsePushToken(`${a.toUpperCase()} ${v.toUpperCase()}`, legacy), {
    platform: 'apns',
    environment: 'production',
    token: a,
    voipToken: v
  })
  assert.deepEqual(parsePushToken(a, legacy), { platform: 'apns', environment: 'production', token: a })
  assert.equal(parsePushToken('dGVzdA' + 'x'.repeat(140) + ':APA91', legacy)?.platform, 'fcm')
})
