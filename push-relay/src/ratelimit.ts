// Token buckets per key (a source address, a device), kept in a bounded map. Limits are per relay
// process: with N replicas a source can get up to N times the rate, which is fine for abuse control.

export interface RateLimit {
  /** Sustained rate, per minute */
  perMinute: number
  /** How many can come at once */
  burst: number
}

interface Bucket {
  tokens: number
  at: number
}

export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>()

  private readonly limit: RateLimit
  private readonly maxKeys: number
  private readonly now: () => number

  constructor(limit: RateLimit, maxKeys = 100_000, now: () => number = Date.now) {
    this.limit = limit
    this.maxKeys = maxKeys
    this.now = now
  }

  /** Takes `cost` tokens for `key`; false if there aren't enough (nothing is taken then). */
  take(key: string, cost = 1): boolean {
    if (this.limit.perMinute <= 0) return true
    const now = this.now()
    let bucket = this.buckets.get(key)
    if (bucket) {
      this.buckets.delete(key)
      bucket.tokens = Math.min(
        this.limit.burst,
        bucket.tokens + ((now - bucket.at) * this.limit.perMinute) / 60_000
      )
      bucket.at = now
    } else {
      bucket = { tokens: this.limit.burst, at: now }
    }
    // Re-inserted so the map's order is least recently used first
    this.buckets.set(key, bucket)
    if (this.buckets.size > this.maxKeys) this.buckets.delete(this.buckets.keys().next().value as string)
    if (bucket.tokens < cost) return false
    bucket.tokens -= cost
    return true
  }
}
