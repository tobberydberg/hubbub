// Where the relay keeps device registrations. The contract needs this state: the server only ever names a
// device by its deviceIdentifier and the hash of its push token, so the relay must remember which push
// token and which user public key belong to a deviceIdentifier.
//
// A deviceIdentifier is derived from the user's cloud ID and an auth token number, so others can compute
// it. Records are therefore kept per (deviceIdentifier, user key): somebody who registers a known
// deviceIdentifier with their own key adds a record next to the real one instead of replacing it, and
// their record never matches the server's signatures.

export interface DeviceRecord {
  deviceIdentifier: string
  /** keyFingerprint() of userPublicKey */
  keyId: string
  userPublicKey: string
  /** The push token exactly as registered (see pushtoken.ts) */
  pushToken: string
  /** sha512Hex(pushToken), compared with what the server sends */
  pushTokenHash: string
  /** Epoch milliseconds */
  createdAt: number
  updatedAt: number
  /** Last time a notification for this record verified; 0 if never */
  lastPushAt: number
}

export interface DeviceStore {
  /** All records for a deviceIdentifier (normally one). */
  get(deviceIdentifier: string): Promise<DeviceRecord[]>
  /** Several identifiers in one round trip, for a batch of notifications. */
  getMany(deviceIdentifiers: string[]): Promise<Map<string, DeviceRecord[]>>
  /**
   * Adds or replaces the record for (deviceIdentifier, keyId). If that makes more than `maxPerDevice`
   * records, the ones that never verified a push are dropped first, oldest first.
   */
  put(record: DeviceRecord, maxPerDevice: number): Promise<void>
  /** Removes one record; true if it existed. */
  delete(deviceIdentifier: string, keyId: string): Promise<boolean>
  /** Marks a record as used now, which also extends its lifetime. */
  touch(deviceIdentifier: string, keyId: string, at: number): Promise<void>
  /** Number of devices, if the store can tell cheaply (for metrics). */
  size(): Promise<number | null>
  /** Throws if the store can't be used right now (readiness). */
  ping(): Promise<void>
  close(): Promise<void>
}

/** Which records to keep when a deviceIdentifier has too many: verified ones first, then the newest. */
export function pruneRecords(records: DeviceRecord[], max: number): DeviceRecord[] {
  if (records.length <= max) return records
  const sorted = [...records].sort(
    (a, b) => Number(b.lastPushAt > 0) - Number(a.lastPushAt > 0) || b.updatedAt - a.updatedAt
  )
  return sorted.slice(0, max)
}
