import { describe, expect, it } from 'vitest'
import { NotificationLevel, RoomType, type Room } from '@shared/talk-types'
import { draftsOf, stampDrafts, unreadCount, unreadRooms } from './chat-lists'

const room = (token: string, partial: Partial<Room> = {}): Room =>
  ({
    token,
    type: RoomType.Group,
    displayName: token,
    unreadMessages: 0,
    lastActivity: 0,
    notificationLevel: NotificationLevel.Always,
    ...partial
  }) as Room

describe('unreadRooms', () => {
  const rooms = [
    room('a', { unreadMessages: 2, lastActivity: 10 }),
    room('read', { lastActivity: 50 }),
    room('b', { unreadMessages: 5, lastActivity: 30 }),
    room('archived', { unreadMessages: 1, lastActivity: 40, isArchived: true }),
    room('breakout', { unreadMessages: 1, lastActivity: 60, objectType: 'room' }),
    room('muted', { unreadMessages: 9, lastActivity: 20, notificationLevel: NotificationLevel.Never })
  ]

  it('lists the conversations with unread messages, newest first', () => {
    expect(unreadRooms(rooms, false).map((r) => r.token)).toEqual(['b', 'muted', 'a'])
  })
  it('includes archived ones only while they are shown', () => {
    expect(unreadRooms(rooms, true).map((r) => r.token)).toEqual(['archived', 'b', 'muted', 'a'])
  })
  it('counts the unread messages of those not muted', () => {
    expect(unreadCount(unreadRooms(rooms, false))).toBe(7)
  })
})

describe('draftsOf', () => {
  const drafts = {
    'acc/room1': 'Half a thought',
    'acc/room2#42': 'In a thread',
    'acc/room3': '   ',
    'other/room1': 'Another server',
    'acc/old': 'From before'
  }
  const times = { 'acc/room1': 1000, 'acc/room2#42': 2000 }

  it('lists a server’s drafts newest first, those without a time last', () => {
    expect(draftsOf('acc', drafts, times)).toEqual([
      { key: 'acc/room2#42', token: 'room2', rootId: 42, text: 'In a thread', at: 2000 },
      { key: 'acc/room1', token: 'room1', rootId: null, text: 'Half a thought', at: 1000 },
      { key: 'acc/old', token: 'old', rootId: null, text: 'From before', at: null }
    ])
  })
})

describe('stampDrafts', () => {
  it('times the drafts that changed, and forgets those gone', () => {
    const times = { a: 1, b: 2, gone: 3 }
    expect(stampDrafts({ a: 'x', b: 'y', gone: 'z' }, { a: 'x', b: 'y!', c: 'new' }, times, 9)).toEqual({
      a: 1,
      b: 9,
      c: 9
    })
  })
  it('forgets a draft emptied, and changes nothing when nothing changed', () => {
    expect(stampDrafts({ a: 'x' }, { a: '' }, { a: 1 }, 9)).toEqual({})
    const times = { a: 1 }
    expect(stampDrafts({ a: 'x' }, { a: 'x' }, times, 9)).toBe(times)
  })
})
