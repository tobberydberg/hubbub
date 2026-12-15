import { describe, expect, it } from 'vitest'
import { fullestQuota, quotaLevel, quotaPercent, quotaShare } from './mail-quota'

const gb = 1024 ** 3

describe('quotaShare and quotaLevel', () => {
  it('is how much of the quota is used', () => {
    expect(quotaShare({ used: 2 * gb, limit: 4 * gb })).toBe(0.5)
    expect(quotaShare({ used: 1, limit: 0 })).toBe(0)
  })

  it('is high from 80% and full from 90%', () => {
    expect(quotaLevel({ used: 79, limit: 100 })).toBe('ok')
    expect(quotaLevel({ used: 80, limit: 100 })).toBe('high')
    expect(quotaLevel({ used: 89, limit: 100 })).toBe('high')
    expect(quotaLevel({ used: 90, limit: 100 })).toBe('full')
    expect(quotaLevel({ used: 120, limit: 100 })).toBe('full')
  })
})

describe('fullestQuota', () => {
  it('is the fullest mailbox of 80% or more', () => {
    expect(
      fullestQuota({
        a: { used: 85, limit: 100 },
        b: { used: 95, limit: 100 },
        c: { used: 10, limit: 100 },
        d: null
      })
    ).toEqual({ account: 'b', quota: { used: 95, limit: 100 } })
  })

  it('is none when every mailbox has room', () => {
    expect(fullestQuota({ a: { used: 1, limit: 100 }, b: null })).toBeNull()
    expect(fullestQuota(undefined)).toBeNull()
  })
})

describe('quotaPercent', () => {
  it('rounds, but never to 100% before it is', () => {
    expect(quotaPercent({ used: 864, limit: 1000 })).toBe(86)
    expect(quotaPercent({ used: 998, limit: 1000 })).toBe(99)
    expect(quotaPercent({ used: 1000, limit: 1000 })).toBe(100)
  })
})
