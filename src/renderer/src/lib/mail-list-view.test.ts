import { describe, expect, it } from 'vitest'
import type { MailSummary } from '@shared/mail'
import {
  cleanFilters,
  inOrder,
  oldestFirst,
  readUntil,
  viewKey,
  withFilters,
  type ReadThrough
} from './mail-list-view'

const msg = (id: number, extra: Partial<MailSummary> = {}): MailSummary => ({
  id: String(id),
  folder: 'f',
  account: 'a',
  subject: `m${id}`,
  from: [],
  to: [],
  cc: [],
  date: id * 1000,
  seen: true,
  flagged: false,
  answered: false,
  forwarded: false,
  draft: false,
  hasAttachments: false,
  labels: [],
  ...extra
})

describe('filters', () => {
  it('keeps the menu’s order and nothing unknown', () => {
    expect(cleanFilters(['files', 'unread', 'nope', 'unread'])).toEqual(['unread', 'files'])
    expect(cleanFilters(undefined)).toEqual([])
  })

  it('adds the filters to a search, all at once', () => {
    expect(withFilters(null, [])).toBeNull()
    expect(withFilters(null, ['unread', 'starred', 'toMe', 'files', 'invitations'])).toEqual({
      text: [],
      unread: true,
      starred: true,
      toMe: true,
      hasAttachment: true,
      invitation: true
    })
    expect(withFilters({ text: ['budget'], from: 'ann' }, ['unread'])).toEqual({
      text: ['budget'],
      from: 'ann',
      unread: true
    })
  })

  it('tells lists apart by their filters and order', () => {
    expect(viewKey([], 'newest')).not.toBe(viewKey(['unread'], 'newest'))
    expect(viewKey([], 'newest')).not.toBe(viewKey([], 'oldest'))
  })
})

describe('inOrder', () => {
  it('puts the newest or the oldest on top', () => {
    const ms = [msg(2), msg(3), msg(1)]
    expect(inOrder(ms, 'newest').map((m) => m.id)).toEqual(['3', '2', '1'])
    expect(inOrder(ms, 'oldest').map((m) => m.id)).toEqual(['1', '2', '3'])
  })
})

describe('readUntil', () => {
  const pages: Record<string, { messages: MailSummary[]; next?: string }> = {
    start: { messages: [msg(9), msg(8, { invitation: true })], next: 'p2' },
    p2: { messages: [msg(7), msg(6)], next: 'p3' },
    p3: { messages: [msg(5, { invitation: true })], next: 'p4' },
    p4: { messages: [msg(4, { invitation: true })] }
  }
  const read = async (c: string | undefined) => pages[c ?? 'start']
  const keep = (m: MailSummary): boolean => !!m.invitation

  it('reads on until enough are found', async () => {
    const r = await readUntil(read, undefined, keep, { enough: 2, pages: 8 })
    expect(r.messages.map((m) => m.id)).toEqual(['8', '5'])
    expect(r.next).toBe('p4')
  })

  it('stops after so many pages, or at the end', async () => {
    expect((await readUntil(read, undefined, keep, { enough: 5, pages: 2 })).next).toBe('p3')
    const all = await readUntil(read, undefined, keep, { enough: 5, pages: 8 })
    expect(all.messages.map((m) => m.id)).toEqual(['8', '5', '4'])
    expect(all.next).toBeUndefined()
  })
})

describe('oldestFirst', () => {
  // A server that lists newest first, three at a time: 10 … 1
  const reads: (string | undefined)[] = []
  const read = async (c: string | undefined) => {
    reads.push(c)
    const from = Number(c ?? 10)
    const ids = [from, from - 1, from - 2].filter((n) => n > 0)
    return { messages: ids.map((n) => msg(n)), ...(from - 3 > 0 ? { next: String(from - 3) } : {}) }
  }

  it('reads the folder through once and pages from its end', async () => {
    const kept = new Map<string, ReadThrough>()
    reads.length = 0
    const first = await oldestFirst(kept, 'k', undefined, read, { page: 4, cap: 100, now: 1 })
    expect(first.messages.map((m) => m.id)).toEqual(['1', '2', '3', '4'])
    expect(first.total).toBe(10)
    expect(reads).toEqual([undefined, '7', '4', '1'])
    const second = await oldestFirst(kept, 'k', first.next, read, { page: 4, cap: 100, now: 2 })
    expect(second.messages.map((m) => m.id)).toEqual(['5', '6', '7', '8'])
    const third = await oldestFirst(kept, 'k', second.next, read, { page: 4, cap: 100, now: 3 })
    expect(third.messages.map((m) => m.id)).toEqual(['9', '10'])
    expect(third.next).toBeUndefined()
    // Paging didn't ask the server again
    expect(reads).toHaveLength(4)
  })

  it('reads again after a while, and says when it stopped short', async () => {
    const kept = new Map<string, ReadThrough>()
    const capped = await oldestFirst(kept, 'k', undefined, read, { page: 2, cap: 5, now: 1 })
    expect(capped.total).toBeUndefined()
    expect(capped.messages.map((m) => m.id)).toEqual(['5', '6'])
    reads.length = 0
    await oldestFirst(kept, 'k', capped.next, read, { page: 2, cap: 5, now: 10 * 60_000 })
    expect(reads[0]).toBeUndefined()
  })
})
