import { describe, expect, it } from 'vitest'
import { isNewer, reportsOverReady } from './update-ready'

describe('isNewer', () => {
  it('compares versions part by part, as numbers', () => {
    expect(isNewer('0.18.1', '0.18.0')).toBe(true)
    expect(isNewer('0.19.0', '0.18.9')).toBe(true)
    expect(isNewer('0.10.0', '0.9.0')).toBe(true)
    expect(isNewer('1.0.0', '0.99.99')).toBe(true)
    expect(isNewer('0.18.0', '0.18.0')).toBe(false)
    expect(isNewer('0.17.0', '0.18.0')).toBe(false)
  })
})

describe('an update ready to install', () => {
  it('stays ready while a later check runs, finds nothing newer, or fails', () => {
    for (const kind of ['checking', 'not-available', 'error'] as const) {
      expect(reportsOverReady('0.16.0', { kind })).toBe(false)
    }
    expect(reportsOverReady('0.16.0', { kind: 'available', version: '0.16.0' })).toBe(false)
  })

  it('gives way to a newer version', () => {
    expect(reportsOverReady('0.16.0', { kind: 'available', version: '0.18.0' })).toBe(true)
  })

  it('isn’t there: everything a check finds is shown', () => {
    for (const kind of ['checking', 'not-available', 'error'] as const) {
      expect(reportsOverReady(null, { kind })).toBe(true)
    }
    expect(reportsOverReady(null, { kind: 'available', version: '0.18.0' })).toBe(true)
  })
})
