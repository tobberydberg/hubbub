// Redis / Valkey store: one hash per deviceIdentifier, one field per user key, each holding the record as
// JSON. The hash expires `ttl` after the last registration or verified push, so devices that went away
// without unregistering disappear by themselves.

import { pruneRecords } from './types.ts'
import type { DeviceRecord, DeviceStore } from './types.ts'
import { RespClient } from './resp.ts'
import type { RespOptions, RespValue } from './resp.ts'

function toRecords(reply: RespValue): DeviceRecord[] {
  if (!Array.isArray(reply)) return []
  const records: DeviceRecord[] = []
  for (let i = 1; i < reply.length; i += 2) {
    const value = reply[i]
    if (typeof value !== 'string') continue
    try {
      records.push(JSON.parse(value) as DeviceRecord)
    } catch {
      // A field that isn't ours; ignore it
    }
  }
  return records
}

export class RedisStore implements DeviceStore {
  private readonly client: RespClient
  private readonly ttlMs: number
  private readonly prefix: string

  constructor(options: RespOptions, ttlMs: number, prefix = 'hubbub-relay:') {
    this.ttlMs = ttlMs
    this.prefix = prefix
    this.client = new RespClient(options)
  }

  private key(deviceIdentifier: string): string {
    return `${this.prefix}dev:${deviceIdentifier}`
  }

  async get(deviceIdentifier: string): Promise<DeviceRecord[]> {
    return toRecords(await this.client.command('HGETALL', this.key(deviceIdentifier)))
  }

  async getMany(deviceIdentifiers: string[]): Promise<Map<string, DeviceRecord[]>> {
    const ids = [...new Set(deviceIdentifiers)]
    // Sent back to back on one connection: one round trip for the whole batch
    const replies = await Promise.all(ids.map((id) => this.client.command('HGETALL', this.key(id))))
    return new Map(ids.map((id, i) => [id, toRecords(replies[i] ?? null)]))
  }

  async put(record: DeviceRecord, maxPerDevice: number): Promise<void> {
    const key = this.key(record.deviceIdentifier)
    const existing = toRecords(await this.client.command('HGETALL', key)).filter(
      (r) => r.keyId !== record.keyId
    )
    const keep = new Set(pruneRecords([...existing, record], maxPerDevice).map((r) => r.keyId))
    const drop = existing.filter((r) => !keep.has(r.keyId)).map((r) => r.keyId)
    await Promise.all([
      keep.has(record.keyId)
        ? this.client.command('HSET', key, record.keyId, JSON.stringify(record))
        : Promise.resolve(null),
      drop.length ? this.client.command('HDEL', key, ...drop) : Promise.resolve(null),
      this.client.command('PEXPIRE', key, this.ttlMs)
    ])
  }

  async delete(deviceIdentifier: string, keyId: string): Promise<boolean> {
    return (await this.client.command('HDEL', this.key(deviceIdentifier), keyId)) === 1
  }

  async touch(deviceIdentifier: string, keyId: string, at: number): Promise<void> {
    const key = this.key(deviceIdentifier)
    const raw = await this.client.command('HGET', key, keyId)
    if (typeof raw !== 'string') return
    const record = JSON.parse(raw) as DeviceRecord
    record.lastPushAt = at
    await Promise.all([
      this.client.command('HSET', key, keyId, JSON.stringify(record)),
      this.client.command('PEXPIRE', key, this.ttlMs)
    ])
  }

  async size(): Promise<number | null> {
    return null
  }

  async ping(): Promise<void> {
    const reply = await this.client.command('PING')
    if (reply !== 'PONG') throw new Error('unexpected PING reply')
  }

  close(): Promise<void> {
    return this.client.close()
  }
}
