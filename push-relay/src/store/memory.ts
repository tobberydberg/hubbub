// In-process store: for development, tests and single-replica trials. Registrations are lost when the
// process restarts (phones register again when the app next starts), and replicas don't share them.

import { pruneRecords } from './types.ts'
import type { DeviceRecord, DeviceStore } from './types.ts'

export class MemoryStore implements DeviceStore {
  private readonly devices = new Map<string, DeviceRecord[]>()
  private readonly sweeper: NodeJS.Timeout
  private readonly ttlMs: number

  private readonly now: () => number

  constructor(ttlMs: number, now: () => number = Date.now) {
    this.ttlMs = ttlMs
    this.now = now
    this.sweeper = setInterval(() => this.sweep(), 60 * 60 * 1000)
    this.sweeper.unref()
  }

  private alive(records: DeviceRecord[] | undefined): DeviceRecord[] {
    if (!records) return []
    const cutoff = this.now() - this.ttlMs
    return records.filter((r) => Math.max(r.updatedAt, r.lastPushAt) > cutoff)
  }

  private sweep(): void {
    for (const [id, records] of this.devices) {
      const left = this.alive(records)
      if (left.length === 0) this.devices.delete(id)
      else this.devices.set(id, left)
    }
  }

  async get(deviceIdentifier: string): Promise<DeviceRecord[]> {
    return this.alive(this.devices.get(deviceIdentifier)).map((r) => ({ ...r }))
  }

  async getMany(deviceIdentifiers: string[]): Promise<Map<string, DeviceRecord[]>> {
    const out = new Map<string, DeviceRecord[]>()
    for (const id of new Set(deviceIdentifiers)) out.set(id, await this.get(id))
    return out
  }

  async put(record: DeviceRecord, maxPerDevice: number): Promise<void> {
    const others = this.alive(this.devices.get(record.deviceIdentifier)).filter(
      (r) => r.keyId !== record.keyId
    )
    this.devices.set(record.deviceIdentifier, pruneRecords([...others, { ...record }], maxPerDevice))
  }

  async delete(deviceIdentifier: string, keyId: string): Promise<boolean> {
    const records = this.devices.get(deviceIdentifier)
    if (!records) return false
    const left = records.filter((r) => r.keyId !== keyId)
    if (left.length === 0) this.devices.delete(deviceIdentifier)
    else this.devices.set(deviceIdentifier, left)
    return left.length !== records.length
  }

  async touch(deviceIdentifier: string, keyId: string, at: number): Promise<void> {
    const record = this.devices.get(deviceIdentifier)?.find((r) => r.keyId === keyId)
    if (record) record.lastPushAt = at
  }

  async size(): Promise<number> {
    return this.devices.size
  }

  async ping(): Promise<void> {}

  async close(): Promise<void> {
    clearInterval(this.sweeper)
  }
}
