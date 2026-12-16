import { describe, expect, it } from 'vitest'
import { RoomType, type Room } from '@shared/talk-types'
import {
  buildCategories,
  meetingTimesFrom,
  moveCategory,
  visibleRooms,
  type CategoryInput
} from './categories'

function room(token: string, partial: Partial<Room> = {}): Room {
  return {
    id: 1,
    token,
    type: RoomType.Group,
    name: token,
    displayName: token,
    description: '',
    isFavorite: false,
    readOnly: 0,
    unreadMessages: 0,
    unreadMention: false,
    unreadMentionDirect: false,
    lastActivity: 0,
    lastReadMessage: 0,
    notificationLevel: 0,
    participantType: 3,
    permissions: 0,
    ...partial
  }
}

const base: CategoryInput = {
  rooms: [],
  tags: [],
  useServerTags: false,
  localCategories: [],
  collapsed: {},
  sortModes: {},
  showArchived: false,
  hideMeetingsBefore: null
}

describe('buildCategories', () => {
  it('splits favorites, channels and direct messages', () => {
    const cats = buildCategories({
      ...base,
      rooms: [
        room('b-chan'),
        room('a-chan'),
        room('fav', { isFavorite: true }),
        room('dm-old', { type: RoomType.OneToOne, lastActivity: 1 }),
        room('dm-new', { type: RoomType.OneToOne, lastActivity: 2 }),
        room('archived', { isArchived: true })
      ]
    })
    expect(cats.map((c) => c.id)).toEqual(['favorites', 'channels', 'dms'])
    expect(cats[1].rooms.map((r) => r.token)).toEqual(['a-chan', 'b-chan'])
    // Direct messages default to most recent first
    expect(cats[2].rooms.map((r) => r.token)).toEqual(['dm-new', 'dm-old'])
  })

  it('uses server conversation tags as custom categories', () => {
    const cats = buildCategories({
      ...base,
      useServerTags: true,
      tags: [
        { id: '2', name: 'Second', sortOrder: 1, collapsed: true, type: 'custom' },
        { id: '1', name: 'First', sortOrder: 0, collapsed: false, type: 'custom' },
        { id: 'f', name: 'Favorites', sortOrder: 0, collapsed: false, type: 'favorites' }
      ],
      rooms: [room('x', { tagIds: ['2'] }), room('y')]
    })
    expect(cats.map((c) => c.name)).toEqual(['First', 'Second', 'Channels', 'Direct Messages'])
    expect(cats[1].rooms.map((r) => r.token)).toEqual(['x'])
    expect(cats[1].collapsed).toBe(true)
  })

  it('uses local categories when the server has no tags', () => {
    const cats = buildCategories({
      ...base,
      localCategories: [{ id: 'local:1', name: 'Customers', tokens: ['c'] }],
      rooms: [room('c'), room('d')]
    })
    expect(cats[0]).toMatchObject({ name: 'Customers', kind: 'custom' })
    expect(cats[0].rooms.map((r) => r.token)).toEqual(['c'])
  })

  it('shows archived conversations only when enabled', () => {
    const cats = buildCategories({ ...base, showArchived: true, rooms: [room('old', { isArchived: true })] })
    expect(cats.at(-1)).toMatchObject({ id: 'archived', collapsed: true })
  })
})

describe('visibleRooms', () => {
  it('keeps unread and active rooms visible in collapsed categories', () => {
    const [channels] = buildCategories({
      ...base,
      collapsed: { channels: true },
      rooms: [room('read'), room('unread', { unreadMessages: 2 }), room('active')]
    })
    expect(visibleRooms(channels, 'active').map((r) => r.token)).toEqual(['active', 'unread'])
  })
})

describe('meetings', () => {
  const now = 1_800_000_000
  const event = (token: string, start: number, end: number, partial: Partial<Room> = {}): Room =>
    room(token, { objectType: 'event', objectId: `${start}#${end}`, ...partial })
  const upcoming = event('tomorrow', now + 86_400, now + 90_000)
  const running = event('running', now - 600, now + 600)
  const soon = event('soon', now + 600, now + 4200)
  const recent = event('yesterday', now - 86_400, now - 82_800)
  const old = event('old', now - 30 * 86_400, now - 30 * 86_400 + 3600)

  it('groups event conversations in a Meetings category, upcoming first', () => {
    const cats = buildCategories({
      ...base,
      now,
      rooms: [room('general'), old, recent, upcoming, running, soon],
      hideMeetingsBefore: null
    })
    const meetings = cats.find((c) => c.kind === 'meetings')
    expect(meetings?.collapsed).toBe(false)
    expect(meetings?.rooms.map((r) => r.token)).toEqual(['running', 'soon', 'tomorrow', 'yesterday', 'old'])
    expect(cats.find((c) => c.kind === 'channels')?.rooms.map((r) => r.token)).toEqual(['general'])
  })

  it('hides past meetings unless unread or open', () => {
    const unreadOld = event('unread-old', now - 40 * 86_400, now - 40 * 86_400 + 60, { unreadMessages: 2 })
    const openOld = event('open-old', now - 50 * 86_400, now - 50 * 86_400 + 60)
    const cats = buildCategories({
      ...base,
      now,
      rooms: [old, recent, unreadOld, openOld],
      hideMeetingsBefore: now - 3 * 86_400,
      activeToken: 'open-old'
    })
    const tokens = cats.find((c) => c.kind === 'meetings')?.rooms.map((r) => r.token)
    expect(tokens).toEqual(['yesterday', 'unread-old', 'open-old'])
  })

  it('keeps past meetings with recent activity', () => {
    // A recurring event's conversation has the first occurrence's time; the call was just now
    const recurring = event('weekly', now - 90 * 86_400, now - 90 * 86_400 + 3600, { lastActivity: now - 60 })
    const cats = buildCategories({
      ...base,
      now,
      rooms: [old, recurring],
      hideMeetingsBefore: now - 30 * 86_400 + 7200
    })
    expect(cats.find((c) => c.kind === 'meetings')?.rooms.map((r) => r.token)).toEqual(['weekly'])
  })

  it('keeps today’s meeting of a recurring series, by the calendar’s time, also when not open', () => {
    // Created months ago and quiet since: only the calendar knows it's on now
    const weekly = event('weekly', now - 90 * 86_400, now - 90 * 86_400 + 3600)
    const second = event('second', now - 60 * 86_400, now - 60 * 86_400 + 3600)
    const input = {
      ...base,
      now,
      rooms: [old, weekly, second],
      hideMeetingsBefore: now - 30 * 86_400 + 7200,
      meetingTimes: meetingTimesFrom(
        [
          { talkToken: 'weekly', start: (now - 600) * 1000, end: (now + 1800) * 1000 },
          { talkToken: 'second', start: (now - 300) * 1000, end: (now + 3300) * 1000 }
        ],
        now * 1000
      )
    }
    const meetings = buildCategories(input).find((c) => c.kind === 'meetings')!
    expect(meetings.rooms.map((r) => r.token)).toEqual(['weekly', 'second'])
    // Collapsed, both still show: they're running now
    expect(visibleRooms({ ...meetings, collapsed: true }, null, now).map((r) => r.token)).toEqual([
      'weekly',
      'second'
    ])
    // Without the calendar they'd be gone
    expect(buildCategories({ ...input, meetingTimes: {} }).find((c) => c.kind === 'meetings')).toBeUndefined()
  })

  it('takes each meeting’s next occurrence from the calendar, never a declined or all-day one', () => {
    const at = now * 1000
    expect(
      meetingTimesFrom(
        [
          { talkToken: 'a', start: at + 7_200_000, end: at + 9_000_000 },
          { talkToken: 'a', start: at - 600_000, end: at + 1_200_000 },
          { talkToken: 'b', start: at - 7_200_000, end: at - 3_600_000 },
          { talkToken: 'c', start: at, end: at + 1000, myAnswer: 'DECLINED' },
          { talkToken: 'd', start: at, end: at + 86_400_000, allDay: true },
          { start: at, end: at + 1000 }
        ],
        at
      )
    ).toEqual({ a: { start: now - 600, end: now + 1200 } })
  })

  it('keeps favorites and custom categories over Meetings', () => {
    const fav = event('fav', now + 100, now + 200, { isFavorite: true })
    const cats = buildCategories({ ...base, now, rooms: [fav] })
    expect(cats.find((c) => c.kind === 'meetings')).toBeUndefined()
    expect(cats[0].rooms.map((r) => r.token)).toEqual(['fav'])
  })

  it('shows running, soon-starting and just-over meetings when collapsed', () => {
    const justOver = event('just-over', now - 7200, now - 3600)
    const calledToday = event('called', now - 90 * 86_400, now - 90 * 86_400 + 3600, {
      lastActivity: now - 600
    })
    const [meetings] = buildCategories({
      ...base,
      now,
      rooms: [upcoming, running, soon, justOver, calledToday, old],
      collapsed: { meetings: true }
    }).filter((c) => c.kind === 'meetings')
    expect(visibleRooms(meetings, null, now).map((r) => r.token)).toEqual([
      'running',
      'soon',
      'just-over',
      'called'
    ])
  })

  it("follows the user's own meeting choices over Talk's", () => {
    const sync = room('roadmap-sync', { lastActivity: now - 60 * 86_400 })
    const cats = buildCategories({
      ...base,
      now,
      rooms: [sync, upcoming, room('general')],
      meetingOverrides: { 'roadmap-sync': true, tomorrow: false },
      // Marked by the user, so not hidden even though its last activity is long ago
      hideMeetingsBefore: now
    })
    expect(cats.find((c) => c.kind === 'meetings')?.rooms.map((r) => r.token)).toEqual(['roadmap-sync'])
    expect(cats.find((c) => c.kind === 'channels')?.rooms.map((r) => r.token)).toEqual([
      'general',
      'tomorrow'
    ])
  })
})

describe('category order', () => {
  const ids = (input: Partial<CategoryInput>): string[] =>
    buildCategories({ ...base, ...input }).map((c) => c.id)
  const rooms = [room('fav', { isFavorite: true }), room('chan'), room('dm', { type: RoomType.OneToOne })]

  it('follows the saved order', () => {
    expect(ids({ rooms })).toEqual(['favorites', 'channels', 'dms'])
    expect(ids({ rooms, order: ['dms', 'favorites', 'channels'] })).toEqual(['dms', 'favorites', 'channels'])
  })

  it('places categories the order does not know after their usual neighbour', () => {
    const localCategories = [{ id: 'local-1', name: 'Projects', tokens: [] }]
    expect(ids({ rooms, localCategories, order: ['dms', 'channels', 'favorites'] })).toEqual([
      'dms',
      'channels',
      'favorites',
      'local-1'
    ])
    // Not even the first one known
    expect(ids({ rooms, order: ['gone'] })).toEqual(['favorites', 'channels', 'dms'])
  })

  it('moves a category', () => {
    const cats = buildCategories({ ...base, rooms })
    expect(moveCategory(cats, 'dms', 0)).toEqual(['dms', 'favorites', 'channels'])
    expect(moveCategory(cats, 'favorites', 1)).toEqual(['channels', 'favorites', 'dms'])
    expect(moveCategory(cats, 'favorites', 9)).toEqual(['channels', 'dms', 'favorites'])
  })
})

describe('unread at the top', () => {
  const rooms = [
    room('fav', { isFavorite: true, unreadMessages: 2, lastActivity: 10 }),
    room('chan', { unreadMessages: 4, lastActivity: 30 }),
    room('quiet'),
    room('dm', { type: RoomType.OneToOne, unreadMessages: 1, lastActivity: 20 }),
    room('old', { isArchived: true, unreadMessages: 3, lastActivity: 40 })
  ]

  it('gathers the unread in a group at the top, newest first, out of their categories', () => {
    const cats = buildCategories({ ...base, rooms, unreadFirst: true })
    expect(cats[0]).toMatchObject({ id: 'unread', kind: 'unread' })
    expect(cats[0].rooms.map((r) => r.token)).toEqual(['chan', 'dm', 'fav'])
    expect(cats.slice(1).flatMap((c) => c.rooms.map((r) => r.token))).toEqual(['quiet'])
  })

  it('keeps the one opened from there while it is open, and stays first in any order', () => {
    const read = rooms.map((r) => (r.token === 'chan' ? { ...r, unreadMessages: 0 } : r))
    const cats = buildCategories({
      ...base,
      rooms: read,
      unreadFirst: true,
      keepUnread: 'chan',
      order: ['dms', 'channels', 'unread']
    })
    // Favorites has none left
    expect(cats.map((c) => c.id)).toEqual(['unread', 'dms', 'channels'])
    expect(cats[0].rooms.map((r) => r.token)).toEqual(['chan', 'dm', 'fav'])
  })

  it('has no group without the choice, or with nothing unread', () => {
    expect(buildCategories({ ...base, rooms }).some((c) => c.kind === 'unread')).toBe(false)
    expect(
      buildCategories({ ...base, rooms: [room('quiet')], unreadFirst: true }).some((c) => c.kind === 'unread')
    ).toBe(false)
  })

  it('folded, shows only the conversation open', () => {
    const [unread] = buildCategories({ ...base, rooms, unreadFirst: true, collapsed: { unread: true } })
    expect(visibleRooms(unread, 'dm').map((r) => r.token)).toEqual(['dm'])
    expect(visibleRooms(unread, null)).toEqual([])
  })
})
