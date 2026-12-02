import { describe, expect, it } from 'vitest'
import type { FileShare } from '@renderer/api/nextcloud'
import type { CalendarEvent } from './caldav'
import { meetingsWith, sharedBetween } from './person'

const ev = (id: string, start: number, emails: string[], extra: Partial<CalendarEvent> = {}): CalendarEvent =>
  ({
    id,
    start,
    end: start + 3600_000,
    attendees: emails.map((email) => ({ name: email, email, isMe: false })),
    ...extra
  }) as CalendarEvent

describe('meetingsWith', () => {
  it('finds meetings with someone by address, the next and the recent', () => {
    const now = 1_000_000_000
    const r = meetingsWith(
      [
        ev('a', now + 7200_000, ['Bob@x.se']),
        ev('b', now - 7200_000, ['bob@x.se', 'cy@x.se']),
        ev('c', now + 3600_000, ['cy@x.se']),
        ev('d', now + 3600_000, [], { organizer: { name: 'Bob', email: 'bob@x.se', isMe: false } })
      ],
      ['bob@x.se'],
      now
    )
    expect(r.next.map((e) => e.id)).toEqual(['d', 'a'])
    expect(r.recent.map((e) => e.id)).toEqual(['b'])
  })
})

describe('sharedBetween', () => {
  const s = (id: string, extra: Partial<FileShare>): FileShare =>
    ({ id, stime: Number(id), share_type: 0, ...extra }) as FileShare
  it('takes what they shared with you and what you shared with them, newest first', () => {
    const r = sharedBetween(
      [s('1', { uid_owner: 'bob' }), s('2', { uid_owner: 'cy' })],
      [s('3', { share_with: 'bob' }), s('4', { share_with: 'bob', share_type: 3 })],
      'bob'
    )
    expect(r.map((x) => [x.share.id, x.byThem])).toEqual([
      ['3', false],
      ['1', true]
    ])
  })
})
