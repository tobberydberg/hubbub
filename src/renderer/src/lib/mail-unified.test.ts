import { describe, expect, it } from 'vitest'
import type { MailFolder, MailSummary } from '@shared/mail'
import {
  feedsToRead,
  firstPages,
  hasMore,
  nextPages,
  unifiedFolders,
  unifiedRoles,
  unifiedTotal,
  type FeedResult
} from './mail-unified'

const msg = (account: string, id: string, date: number): MailSummary => ({
  id,
  folder: `${account}-in`,
  account,
  subject: `Message ${id}`,
  from: [],
  to: [],
  cc: [],
  date,
  seen: true,
  flagged: false,
  answered: false,
  forwarded: false,
  draft: false,
  hasAttachments: false,
  labels: [],
  messageId: `<${id}@example.test>`
})

const folder = (account: string, role?: MailFolder['role'], id = `${account}-in`): MailFolder => ({
  id,
  account,
  path: id,
  delimiter: '/',
  ...(role ? { role } : {}),
  unread: 0,
  selectable: true
})

const A = folder('a', 'inbox')
const B = folder('b', 'inbox')
const page = (messages: MailSummary[], next?: string, total?: number): FeedResult => ({
  page: { messages, ...(next ? { next } : {}), ...(total !== undefined ? { total } : {}) }
})
const ids = (ms: MailSummary[]): string[] => ms.map((m) => m.id)

describe('the folders of All accounts', () => {
  it('are each account’s folder of the role, in the accounts’ order, leaving out accounts without one', () => {
    const folders = {
      a: [folder('a', 'inbox'), folder('a', 'sent', 'a-sent')],
      b: [folder('b', 'sent', 'b-sent')],
      c: [folder('c', 'sent', 'c-sent')]
    }
    const accounts = [{ id: 'c' }, { id: 'a' }, { id: 'b' }]
    expect(unifiedFolders(accounts, folders, 'sent').map((f) => f.id)).toEqual(['c-sent', 'a-sent', 'b-sent'])
    expect(unifiedFolders(accounts, folders, 'inbox').map((f) => f.id)).toEqual(['a-in'])
    expect(unifiedFolders(accounts, folders, 'trash')).toEqual([])
  })

  it('reads the roles kept in the settings, leaving out what isn’t one, in the sidebar’s order', () => {
    expect(unifiedRoles(['trash', 'inbox', 'snoozed', 7, 'nonsense'])).toEqual(['inbox', 'trash'])
    expect(unifiedRoles('inbox')).toEqual([])
    expect(unifiedRoles(undefined)).toEqual([])
  })
})

describe('merging the folders, page by page', () => {
  it('shows the first pages newest first, holding back what a folder with more pages could still beat', () => {
    // a's first page reaches back to 50; b's to 10, but a may have more between 50 and 10
    const r = firstPages(
      [A, B],
      [
        page([msg('a', 'a1', 90), msg('a', 'a2', 50)], 'a-p2'),
        page([msg('b', 'b1', 70), msg('b', 'b2', 10)])
      ],
      null
    )
    expect(ids(r.shown)).toEqual(['a1', 'b1', 'a2'])
    expect(ids(r.feeds[1].held)).toEqual(['b2'])
    expect(hasMore(r.feeds)).toBe(true)
    // Only a holds the others back
    expect(feedsToRead(r.feeds)).toEqual([0])

    const more = nextPages(r.feeds, r.shown, [
      { index: 0, cursor: 'a-p2', result: page([msg('a', 'a3', 30), msg('a', 'a4', 5)]) }
    ])
    expect(ids(more.shown)).toEqual(['a1', 'b1', 'a2', 'a3', 'b2', 'a4'])
    expect(hasMore(more.feeds)).toBe(false)
  })

  it('never shows a message older than the oldest read of a folder that has more', () => {
    const r = firstPages(
      [A, B],
      [
        page([msg('a', 'a1', 100), msg('a', 'a2', 80)], 'a2'),
        page([msg('b', 'b1', 95), msg('b', 'b2', 60)], 'b2')
      ],
      null
    )
    expect(ids(r.shown)).toEqual(['a1', 'b1', 'a2'])
    expect(feedsToRead(r.feeds)).toEqual([0])
    const more = nextPages(r.feeds, r.shown, [
      { index: 0, cursor: 'a2', result: page([msg('a', 'a3', 20)], 'a3') }
    ])
    // b may still have something between 60 and 20
    expect(ids(more.shown)).toEqual(['a1', 'b1', 'a2', 'b2'])
    expect(feedsToRead(more.feeds)).toEqual([1])
  })

  it('skips an account that couldn’t be read, with why, and shows the others', () => {
    const r = firstPages([A, B], [{ error: 'Connection refused' }, page([msg('b', 'b1', 70)], 'b-p2')], null)
    expect(ids(r.shown)).toEqual(['b1'])
    expect(r.feeds[0]).toMatchObject({ error: 'Connection refused', held: [] })
    expect(feedsToRead(r.feeds)).toEqual([1])
  })

  it('ends a folder whose next page fails, so the others aren’t held back by it', () => {
    const r = firstPages(
      [A, B],
      [page([msg('a', 'a1', 90)], 'a-p2'), page([msg('b', 'b1', 70), msg('b', 'b2', 10)])],
      null
    )
    expect(ids(r.shown)).toEqual(['a1'])
    const more = nextPages(r.feeds, r.shown, [{ index: 0, cursor: 'a-p2', result: { error: 'Timed out' } }])
    expect(ids(more.shown)).toEqual(['a1', 'b1', 'b2'])
    expect(more.feeds[0]).toMatchObject({ error: 'Timed out' })
    expect(hasMore(more.feeds)).toBe(false)
  })

  it('leaves out a page read from where a folder no longer is (it was read again meanwhile)', () => {
    const r = firstPages([A], [page([msg('a', 'a1', 90)], 'fresh')], null)
    const more = nextPages(r.feeds, r.shown, [
      { index: 0, cursor: 'stale', result: page([msg('a', 'old', 80)]) }
    ])
    expect(ids(more.shown)).toEqual(['a1'])
    expect(more.feeds[0].next).toBe('fresh')
  })

  it('doesn’t show a message twice when a page repeats one', () => {
    const r = firstPages([A], [page([msg('a', 'a1', 90), msg('a', 'a2', 80)], 'p2')], null)
    const more = nextPages(r.feeds, r.shown, [
      { index: 0, cursor: 'p2', result: page([msg('a', 'a2', 80), msg('a', 'a3', 70)]) }
    ])
    expect(ids(more.shown)).toEqual(['a1', 'a2', 'a3'])
  })

  it('ends a folder at an empty page, even when it says there’s more', () => {
    const r = firstPages([A, B], [page([], 'p2'), page([msg('b', 'b1', 70)])], null)
    expect(ids(r.shown)).toEqual(['b1'])
    expect(hasMore(r.feeds)).toBe(false)
  })

  it('counts the messages when every folder says how many', () => {
    const r = firstPages(
      [A, B],
      [page([msg('a', 'a1', 9)], undefined, 4), page([msg('b', 'b1', 8)], undefined, 3)],
      null
    )
    expect(unifiedTotal(r.feeds)).toBe(7)
    const partly = firstPages(
      [A, B],
      [page([msg('a', 'a1', 9)], undefined, 4), page([msg('b', 'b1', 8)])],
      null
    )
    expect(unifiedTotal(partly.feeds)).toBeUndefined()
  })
})

describe('looking again', () => {
  const start = (): ReturnType<typeof firstPages> => {
    const r = firstPages(
      [A, B],
      [
        page([msg('a', 'a1', 90), msg('a', 'a2', 80)], 'a-p2'),
        page([msg('b', 'b1', 85), msg('b', 'b2', 40)], 'b-p2')
      ],
      null
    )
    return nextPages(r.feeds, r.shown, [
      { index: 0, cursor: 'a-p2', result: page([msg('a', 'a3', 60), msg('a', 'a4', 30)], 'a-p3') }
    ])
  }

  it('quietly keeps the later pages read, with what’s new on top', () => {
    const before = start()
    expect(ids(before.shown)).toEqual(['a1', 'b1', 'a2', 'a3', 'b2'])
    const again = firstPages(
      [A, B],
      [
        page([msg('a', 'a0', 99), msg('a', 'a1', 90)], 'a-new'),
        page([msg('b', 'b1', 85), msg('b', 'b2', 40)], 'b-p2')
      ],
      before
    )
    expect(ids(again.shown)).toEqual(['a0', 'a1', 'b1', 'a2', 'a3', 'b2'])
    // Where a goes on from is still after the later pages
    expect(again.feeds[0].next).toBe('a-p3')
    expect(ids(again.feeds[0].held)).toEqual(['a4'])
  })

  it('starts over when not quiet', () => {
    const r = firstPages([A, B], [page([msg('a', 'a1', 90)], 'a-new'), page([msg('b', 'b2', 40)])], null)
    expect(ids(r.shown)).toEqual(['a1'])
    expect(r.feeds[0].next).toBe('a-new')
  })

  it('keeps what a folder had when it can’t be read again quietly', () => {
    const before = start()
    const again = firstPages(
      [A, B],
      [page([msg('a', 'a1', 90), msg('a', 'a2', 80)], 'a-p2'), { error: 'Offline' }],
      before
    )
    expect(ids(again.shown)).toEqual(['a1', 'b1', 'a2', 'a3', 'b2'])
    expect(again.feeds[1]).toMatchObject({ error: 'Offline', next: 'b-p2', held: [] })
    expect(ids(again.feeds[0].held)).toEqual(['a4'])
  })

  it('keeps the messages as changed meanwhile (read, starred)', () => {
    const before = start()
    const starred = { ...before.shown[0], flagged: true }
    const again = firstPages([A, B], [{ error: 'Offline' }, page([msg('b', 'b1', 85)])], {
      feeds: before.feeds,
      shown: [starred, ...before.shown.slice(1)]
    })
    expect(again.shown.find((m) => m.id === 'a1')?.flagged).toBe(true)
  })
})

describe('All accounts, oldest on top', () => {
  it('shows a message only once no folder can still have an older one', () => {
    const a = folder('a')
    const b = folder('b')
    // Each folder's first page, oldest first: a has 1 and 5 (and more), b has 2, 3 and 4 (and no more)
    const first = firstPages(
      [a, b],
      [
        { page: { messages: [msg('a', 'a1', 1), msg('a', 'a5', 5)], next: 'a-2' } },
        { page: { messages: [msg('b', 'b2', 2), msg('b', 'b3', 3), msg('b', 'b4', 4)] } }
      ],
      null,
      'oldest'
    )
    // a may still have something between 5 and later, but nothing older than 5: up to 5 shows
    expect(first.shown.map((m) => m.id)).toEqual(['a1', 'b2', 'b3', 'b4', 'a5'])
    const next = nextPages(
      first.feeds,
      first.shown,
      [{ index: 0, cursor: 'a-2', result: { page: { messages: [msg('a', 'a6', 6), msg('a', 'a9', 9)] } } }],
      'oldest'
    )
    expect(next.shown.map((m) => m.id)).toEqual(['a1', 'b2', 'b3', 'b4', 'a5', 'a6', 'a9'])
    expect(hasMore(next.feeds)).toBe(false)
  })

  it('holds back what a folder with more to read could still come before', () => {
    const first = firstPages(
      [folder('a'), folder('b')],
      [
        { page: { messages: [msg('a', 'a1', 1), msg('a', 'a2', 2)], next: 'a-2' } },
        { page: { messages: [msg('b', 'b3', 3), msg('b', 'b8', 8)] } }
      ],
      null,
      'oldest'
    )
    expect(first.shown.map((m) => m.id)).toEqual(['a1', 'a2'])
    expect(first.feeds[1].held.map((m) => m.id)).toEqual(['b3', 'b8'])
  })
})
