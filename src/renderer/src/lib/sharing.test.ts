import { describe, expect, it } from 'vitest'
import { accessChoices, accessOf, expiryDate, mayReshare, permissionsFor } from './sharing'

describe('sharing access', () => {
  it('names what a share allows', () => {
    expect(accessOf(1, false)).toBe('view')
    expect(accessOf(17, true)).toBe('view')
    expect(accessOf(3, false)).toBe('edit')
    expect(accessOf(19, false)).toBe('edit')
    expect(accessOf(15, true)).toBe('edit')
    expect(accessOf(31, true)).toBe('edit')
    expect(accessOf(4, true)).toBe('drop')
    // A folder that can be changed but not added to
    expect(accessOf(3, true)).toBe('custom')
  })

  it('keeps resharing as it was, never for a file drop', () => {
    expect(permissionsFor('edit', true, true)).toBe(31)
    expect(permissionsFor('edit', false, false)).toBe(3)
    expect(permissionsFor('view', false, true)).toBe(17)
    expect(permissionsFor('drop', true, true)).toBe(4)
    expect(mayReshare(31)).toBe(true)
    expect(mayReshare(15)).toBe(false)
  })

  it('offers file drop only for a folder shared by link or email', () => {
    expect(accessChoices(3, true).map((c) => c.value)).toEqual(['view', 'edit', 'drop'])
    expect(accessChoices(0, true).map((c) => c.value)).toEqual(['view', 'edit'])
    expect(accessChoices(3, false).map((c) => c.value)).toEqual(['view', 'edit'])
  })

  it('reads an expiry date', () => {
    expect(expiryDate('2026-12-24 00:00:00')).toBe('2026-12-24')
    expect(expiryDate(null)).toBe('')
  })
})
