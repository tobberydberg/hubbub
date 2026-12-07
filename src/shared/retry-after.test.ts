import { describe, expect, it } from 'vitest'
import { retryAfterSeconds } from './retry-after'

describe('retryAfterSeconds', () => {
  const now = Date.parse('2026-12-07T10:00:00Z')
  it('reads seconds', () => {
    expect(retryAfterSeconds('120')).toBe(120)
    expect(retryAfterSeconds(' 0 ')).toBe(0)
  })
  it('reads a date as the seconds until then, never less than none', () => {
    expect(retryAfterSeconds('Mon, 07 Dec 2026 10:00:30 GMT', now)).toBe(30)
    expect(retryAfterSeconds('Mon, 07 Dec 2026 09:00:00 GMT', now)).toBe(0)
  })
  it('never waits longer than an hour', () => {
    expect(retryAfterSeconds('86400')).toBe(3600)
    expect(retryAfterSeconds('Tue, 08 Dec 2026 10:00:00 GMT', now)).toBe(3600)
  })
  it('is undefined when the server didn’t say, or said nonsense', () => {
    for (const v of [null, undefined, '', 'soon', '-5', '1.5'])
      expect(retryAfterSeconds(v, now)).toBeUndefined()
  })
})
