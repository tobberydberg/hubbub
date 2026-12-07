import { describe, expect, it } from 'vitest'
import { pageOfUids } from './mail-paging'

const range = (from: number, to: number): number[] =>
  Array.from({ length: from - to + 1 }, (_, i) => from - i)

describe('pageOfUids', () => {
  it('pages through a folder, newest first', () => {
    const uids = range(120, 1)
    const first = pageOfUids(uids, { limit: 50 })
    expect(first.page).toEqual(range(120, 71))
    expect(first.next).toBe(71)
    const second = pageOfUids(uids, { before: first.next, limit: 50 })
    expect(second.page).toEqual(range(70, 21))
    const third = pageOfUids(uids, { before: second.next, limit: 50 })
    expect(third.page).toEqual(range(20, 1))
    expect(third.next).toBeUndefined()
  })
  it('skips nothing when messages were deleted or moved away since the last page', () => {
    const uids = range(120, 1)
    const first = pageOfUids(uids, { limit: 50 })
    // Five of the first page are gone: by count, the next page would start five too far down
    const now = uids.filter((u) => ![118, 110, 100, 90, 80].includes(u))
    expect(pageOfUids(now, { offset: 50, limit: 50 }).page[0]).toBe(65)
    const second = pageOfUids(now, { before: first.next, limit: 50 })
    expect(second.page).toEqual(range(70, 21))
  })
  it('shows nothing twice when new mail arrived since the last page', () => {
    const first = pageOfUids(range(120, 1), { limit: 50 })
    const second = pageOfUids(range(125, 1), { before: first.next, limit: 50 })
    expect(second.page[0]).toBe(70)
  })
  it('ends where the folder ends', () => {
    expect(pageOfUids([], { limit: 50 })).toEqual({ page: [] })
    expect(pageOfUids(range(50, 1), { limit: 50 })).toEqual({ page: range(50, 1) })
    expect(pageOfUids(range(50, 1), { before: 1, limit: 50 })).toEqual({ page: [] })
  })
})
