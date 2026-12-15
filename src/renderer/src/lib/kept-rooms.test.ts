import { describe, expect, it } from 'vitest'
import type { ChatMessage, Room } from '@shared/talk-types'
import { KEPT_ROOMS_VERSION, keptRooms, readKeptRooms } from './kept-rooms'

const room = (token: string, extra: Partial<Room> = {}): Room =>
  ({
    id: 1,
    token,
    type: 2,
    name: token,
    displayName: `Room ${token}`,
    description: '',
    isFavorite: false,
    readOnly: 0,
    unreadMessages: 3,
    unreadMention: true,
    unreadMentionDirect: false,
    lastActivity: 100,
    lastReadMessage: 7,
    notificationLevel: 2,
    participantType: 3,
    permissions: 0,
    ...extra
  }) as Room

describe('the conversation list kept on this computer', () => {
  it('keeps what the sidebar needs, in a versioned form, and nothing that was said', () => {
    const kept = keptRooms([
      room('a', {
        isFavorite: true,
        avatarVersion: 'v2',
        lastMessage: { id: 9, message: 'Secret plans' } as ChatMessage,
        hasCall: true,
        callFlag: 7,
        callStartTime: 5,
        attendeePin: '1234',
        callRecording: 1
      }),
      room('b')
    ])
    expect(kept.v).toBe(KEPT_ROOMS_VERSION)
    expect(kept.rooms.map((r) => r.token)).toEqual(['a', 'b'])
    expect(kept.rooms[0]).toMatchObject({
      displayName: 'Room a',
      type: 2,
      isFavorite: true,
      avatarVersion: 'v2',
      unreadMessages: 3,
      unreadMention: true,
      lastActivity: 100
    })
    for (const gone of [
      'lastMessage',
      'hasCall',
      'callFlag',
      'callStartTime',
      'attendeePin',
      'callRecording'
    ])
      expect(kept.rooms[0]).not.toHaveProperty(gone)
    expect(JSON.stringify(kept)).not.toContain('Secret plans')
  })

  it('reads it back by token', () => {
    const rooms = readKeptRooms(JSON.parse(JSON.stringify(keptRooms([room('a'), room('b')]))))
    expect(Object.keys(rooms)).toEqual(['a', 'b'])
    expect(rooms.a.displayName).toBe('Room a')
  })

  it('reads a later version’s list as far as it can, leaving out what it can’t make sense of', () => {
    const rooms = readKeptRooms({
      v: 2,
      rooms: [
        room('a', { future: 'x' } as never),
        { token: 'b' },
        { token: '', type: 1, displayName: 'x' },
        null
      ]
    })
    expect(Object.keys(rooms)).toEqual(['a'])
  })

  it('reads nothing from nothing, or from something else', () => {
    expect(readKeptRooms(null)).toEqual({})
    expect(readKeptRooms(undefined)).toEqual({})
    expect(readKeptRooms([room('a')])).toEqual({})
    expect(readKeptRooms({ rooms: [room('a')] })).toEqual({})
    expect(readKeptRooms({ v: 1, rooms: 'a' })).toEqual({})
  })
})
