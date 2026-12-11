import { describe, expect, it } from 'vitest'
import type { CalendarEvent } from './caldav'
import { meetingOver, movedOccurrences, seenMeetings, unanswered } from './moved-meetings'

const H = 3_600_000
const event = (over: Partial<CalendarEvent>): CalendarEvent => ({
  id: 'x',
  href: '/c/a.ics',
  calendarHref: '/c/',
  uid: 'a',
  title: 'Weekly sync',
  start: 10 * H,
  end: 11 * H,
  allDay: false,
  attendees: [],
  reminders: [],
  myAnswer: 'ACCEPTED',
  ...over
})
const seen = (events: CalendarEvent[], from = 0, to = 1000 * H) =>
  seenMeetings(events, from, to).get('/c/a.ics')!

describe('meetings someone else moved', () => {
  it('notices an answered meeting at another time', () => {
    const before = seen([event({})])
    expect(movedOccurrences(before, seen([event({ start: 14 * H, end: 15 * H })]))).toEqual([''])
    expect(movedOccurrences(before, seen([event({ title: 'Renamed' })]))).toEqual([])
  })

  it('leaves meetings not answered, answered anew, or seen for the first time', () => {
    const before = seen([event({})])
    expect(movedOccurrences(before, seen([event({ start: 14 * H, myAnswer: 'NEEDS-ACTION' })]))).toEqual([])
    expect(movedOccurrences(before, seen([event({ start: 14 * H, myAnswer: 'DECLINED' })]))).toEqual([])
    expect(movedOccurrences(undefined, seen([event({})]))).toEqual([])
    // Your own meetings have no answer of yours
    expect(seenMeetings([event({ myAnswer: undefined })], 0, 1).size).toBe(0)
  })

  it('notices a moved series by its new occurrences, within the range both reads had', () => {
    const before = seen(
      [event({ recurrenceId: 'r1', start: 10 * H }), event({ recurrenceId: 'r2', start: 178 * H })],
      0,
      200 * H
    )
    const now = seen(
      [event({ recurrenceId: 'n1', start: 34 * H }), event({ recurrenceId: 'n2', start: 202 * H })],
      24 * H,
      224 * H
    )
    expect(movedOccurrences(before, now)).toEqual(['n1'])
  })

  it('remembers the moved ones as unanswered, and forgets meetings that are over', () => {
    const now = seen([event({ start: 14 * H, end: 15 * H })])
    expect(unanswered(now, ['']).occurrences['']).toEqual([14 * H, 15 * H, 'NEEDS-ACTION'])
    expect(meetingOver(now, 16 * H)).toBe(true)
    expect(meetingOver(now, 12 * H)).toBe(false)
  })
})
