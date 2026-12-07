// The device stores. The Redis tests run when REDIS_TEST_URL points at a Redis or Valkey that may be
// written to (e.g. redis://:pass@127.0.0.1:6379/15); CI starts one.

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import { MemoryStore } from '../src/store/memory.ts'
import { RedisStore } from '../src/store/redis.ts'
import { encodeCommand, parseResp, RespClient, RespError } from '../src/store/resp.ts'
import { pruneRecords } from '../src/store/types.ts'
import type { DeviceRecord, DeviceStore } from '../src/store/types.ts'

const record = (id: string, keyId: string, over: Partial<DeviceRecord> = {}): DeviceRecord => ({
  deviceIdentifier: id,
  keyId,
  userPublicKey: 'pem',
  pushToken: 'apns:sandbox:' + 'ab'.repeat(32),
  pushTokenHash: 'h',
  createdAt: 1000,
  updatedAt: 1000,
  lastPushAt: 0,
  ...over
})

test('pruning keeps verified records first, then the newest', () => {
  const kept = pruneRecords(
    [
      record('d', 'verified-old', { updatedAt: 1, lastPushAt: 5 }),
      record('d', 'new', { updatedAt: 10 }),
      record('d', 'newer', { updatedAt: 20 }),
      record('d', 'oldest', { updatedAt: 0 })
    ],
    2
  )
  assert.deepEqual(
    kept.map((r) => r.keyId),
    ['verified-old', 'newer']
  )
})

function storeContract(name: string, make: (now: () => number) => DeviceStore | null) {
  describe(name, () => {
    let clock = 1_000_000
    const store = make(() => clock)
    const skip = store === null ? 'REDIS_TEST_URL is not set' : false
    const id = 'test-' + Math.random().toString(36).slice(2) + '=='

    test('put, get, update and delete', { skip }, async () => {
      const s = store!
      assert.deepEqual(await s.get(id), [])
      await s.put(record(id, 'k1', { updatedAt: clock }), 4)
      await s.put(record(id, 'k2', { updatedAt: clock }), 4)
      assert.deepEqual((await s.get(id)).map((r) => r.keyId).sort(), ['k1', 'k2'])
      await s.put(record(id, 'k1', { pushToken: 'changed', updatedAt: clock }), 4)
      assert.equal((await s.get(id)).find((r) => r.keyId === 'k1')?.pushToken, 'changed')
      const many = await s.getMany([id, id, 'nobody'])
      assert.equal(many.get(id)?.length, 2)
      assert.deepEqual(many.get('nobody'), [])
      assert.equal(await s.delete(id, 'k1'), true)
      assert.equal(await s.delete(id, 'k1'), false)
      assert.deepEqual(
        (await s.get(id)).map((r) => r.keyId),
        ['k2']
      )
      await s.touch(id, 'k2', 42)
      assert.equal((await s.get(id))[0]?.lastPushAt, 42)
      assert.equal(await s.delete(id, 'k2'), true)
      assert.deepEqual(await s.get(id), [])
    })

    test('at most N records per device; a verified one survives a flood', { skip }, async () => {
      const s = store!
      const flood = id + 'f'
      await s.put(record(flood, 'real', { updatedAt: clock, lastPushAt: clock }), 3)
      for (let i = 0; i < 10; i++) await s.put(record(flood, `squatter${i}`, { updatedAt: clock + i }), 3)
      const keys = (await s.get(flood)).map((r) => r.keyId).sort()
      assert.deepEqual(keys, ['real', 'squatter8', 'squatter9'])
      for (const k of keys) await s.delete(flood, k)
    })

    test('ping and close', { skip }, async () => {
      await store!.ping()
    })

    if (name === 'MemoryStore') {
      test('records expire after the TTL unless used', async () => {
        const s = store!
        await s.put(record('ttl', 'a', { updatedAt: clock }), 4)
        await s.put(record('ttl', 'b', { updatedAt: clock }), 4)
        clock += 50_000
        await s.touch('ttl', 'b', clock)
        clock += 60_000
        assert.deepEqual(
          (await s.get('ttl')).map((r) => r.keyId),
          ['b']
        )
        await s.close()
      })
    } else {
      test('the hash gets an expiry', { skip }, async () => {
        const s = store!
        await s.put(record(id + 't', 'a', { updatedAt: clock }), 4)
        const client = new RespClient({ url: process.env.REDIS_TEST_URL! })
        const ttl = (await client.command('PTTL', `relaytest:dev:${id}t`)) as number
        assert.ok(ttl > 0 && ttl <= 100_000, `ttl ${ttl}`)
        await client.close()
        await s.delete(id + 't', 'a')
        await s.close()
      })
    }
  })
}

storeContract('MemoryStore', (now) => new MemoryStore(100_000, now))
storeContract('RedisStore', () =>
  process.env.REDIS_TEST_URL
    ? new RedisStore({ url: process.env.REDIS_TEST_URL }, 100_000, 'relaytest:')
    : null
)

test('RESP: replies are parsed incrementally', () => {
  const buf = Buffer.from('+OK\r\n:12\r\n$5\r\nhello\r\n$-1\r\n*2\r\n$1\r\na\r\n:3\r\n-ERR nope\r\n')
  const out: unknown[] = []
  let pos = 0
  for (;;) {
    const r = parseResp(buf, pos)
    if (!r) break
    out.push(r.value instanceof RespError ? `error:${r.value.message}` : r.value)
    pos = r.next
  }
  assert.deepEqual(out, ['OK', 12, 'hello', null, ['a', 3], 'error:ERR nope'])
  assert.equal(parseResp(Buffer.from('$5\r\nhel'), 0), null)
  assert.equal(parseResp(Buffer.from('*2\r\n:1\r\n'), 0), null)
  assert.equal(encodeCommand(['SET', 'k', 'vé']).toString(), '*3\r\n$3\r\nSET\r\n$1\r\nk\r\n$3\r\nvé\r\n')
})

test('RESP: a store that is down fails fast instead of hanging', async () => {
  const server = net.createServer((s) => s.destroy())
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as net.AddressInfo).port
  const store = new RedisStore(
    { url: `redis://127.0.0.1:${port}`, connectTimeoutMs: 500, commandTimeoutMs: 500 },
    1000
  )
  await assert.rejects(store.ping())
  await assert.rejects(store.get('x'))
  await store.close()
  server.close()
})

test('RESP: a command without an answer times out', async () => {
  const server = net.createServer(() => {})
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as net.AddressInfo).port
  const client = new RespClient({ url: `redis://127.0.0.1:${port}`, commandTimeoutMs: 200 })
  await assert.rejects(client.command('PING'), /timed out|closed/)
  await client.close()
  server.close()
})
