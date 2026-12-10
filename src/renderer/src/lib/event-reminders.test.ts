import { describe, expect, it } from 'vitest'
import type { CalendarEvent } from './caldav'
import {
  canSnoozeToStart,
  dueAlarms,
  itemFor,
  LATE_LIMIT,
  matchServerReminder,
  nextAlarm,
  occurrenceOf,
  pruneHandled,
  reminderKey,
  rememberUntil,
  snoozeUntil,
  titleOfServerReminder,
  whenOf
} from './event-reminders'

const MIN = 60_000
const NOW = Date.UTC(2026, 11, 10, 9, 0)

function event(over: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: '/cal/a.ics#',
    href: '/cal/a.ics',
    calendarHref: '/cal/',
    uid: 'uid-a',
    title: 'Sprint review',
    start: NOW + 10 * MIN,
    end: NOW + 40 * MIN,
    allDay: false,
    attendees: [],
    reminders: [10],
    ...over
  }
}

describe('dueAlarms', () => {
  it('is due at the alarm time, not before', () => {
    expect(dueAlarms([event()], NOW - 1)).toEqual([])
    expect(dueAlarms([event()], NOW)).toEqual([{ event: event(), alarmAt: NOW }])
  })

  it('gives the latest alarm due of an occurrence', () => {
    const e = event({ reminders: [5, 10, 30] })
    expect(dueAlarms([e], NOW + 6 * MIN)).toEqual([{ event: e, alarmAt: NOW + 5 * MIN }])
  })

  it('stays due until the event ends, and a missed one up to the late limit', () => {
    expect(dueAlarms([event()], NOW + 39 * MIN)).toHaveLength(1)
    expect(dueAlarms([event()], NOW + 40 * MIN)).toEqual([])
    const long = event({ end: NOW + 2 * LATE_LIMIT })
    expect(dueAlarms([long], NOW + LATE_LIMIT - 1)).toHaveLength(1)
    expect(dueAlarms([long], NOW + LATE_LIMIT)).toEqual([])
  })

  it('leaves out cancelled and declined events, and events without reminders', () => {
    expect(dueAlarms([event({ status: 'CANCELLED' })], NOW)).toEqual([])
    expect(dueAlarms([event({ myAnswer: 'DECLINED' })], NOW)).toEqual([])
    expect(dueAlarms([event({ reminders: [] })], NOW)).toEqual([])
  })
})

describe('nextAlarm', () => {
  it('is the soonest alarm still to come', () => {
    const a = event({ reminders: [10, 30] })
    const b = event({ uid: 'b', start: NOW + 20 * MIN, reminders: [15] })
    expect(nextAlarm([a, b], NOW - 25 * MIN)).toBe(NOW - 20 * MIN)
    expect(nextAlarm([a, b], NOW)).toBe(NOW + 5 * MIN)
    expect(nextAlarm([a, event({ status: 'CANCELLED', reminders: [0] })], NOW)).toBeNull()
  })
})

describe('itemFor and keys', () => {
  it('keeps a reminder by server, event, occurrence and alarm time', () => {
    const item = itemFor('s1', event({ location: 'Room 3' }), NOW, 'Work')
    expect(item).toMatchObject({
      key: reminderKey('s1', 'uid-a', NOW + 10 * MIN, NOW),
      accountId: 's1',
      eventId: '/cal/a.ics#',
      title: 'Sprint review',
      location: 'Room 3',
      calendar: 'Work',
      serverIds: []
    })
    expect(occurrenceOf(item.key)).toBe(`s1|uid-a|${NOW + 10 * MIN}`)
  })

  it('has the Talk call, or else the meeting elsewhere, to join', () => {
    const teams = { url: 'https://teams.microsoft.com/l/x', service: 'Microsoft Teams' }
    expect(itemFor('s', event({ onlineMeeting: teams }), NOW)).toMatchObject({
      meetingUrl: teams.url,
      meetingService: 'Microsoft Teams'
    })
    const both = itemFor('s', event({ onlineMeeting: teams, talkToken: 'abc' }), NOW)
    expect(both.talkToken).toBe('abc')
    expect(both.meetingUrl).toBeUndefined()
  })
})

describe('whenOf', () => {
  const at = (start: number, allDay = false) => whenOf({ start, allDay }, NOW)
  it('says minutes, then hours, before and after the start', () => {
    expect(at(NOW + 5 * MIN)).toEqual({ kind: 'in', minutes: 5 })
    expect(at(NOW - 3 * MIN)).toEqual({ kind: 'ago', minutes: 3 })
    expect(at(NOW + 20_000)).toEqual({ kind: 'now' })
    expect(at(NOW + 90 * MIN)).toEqual({ kind: 'in', hours: 1 })
    expect(at(NOW - 150 * MIN)).toEqual({ kind: 'ago', hours: 2 })
  })
  it('says today or tomorrow for an all-day event, and nothing without a start', () => {
    const midnight = new Date(NOW)
    midnight.setHours(0, 0, 0, 0)
    expect(at(midnight.getTime(), true)).toEqual({ kind: 'today' })
    expect(at(midnight.getTime() + 24 * 60 * MIN, true)).toEqual({ kind: 'tomorrow' })
    expect(whenOf({}, NOW)).toBeNull()
  })
})

describe('snoozing', () => {
  it('snoozes for minutes, or until the event starts', () => {
    expect(snoozeUntil(10, {}, NOW)).toBe(NOW + 10 * MIN)
    expect(snoozeUntil(60, {}, NOW)).toBe(NOW + 60 * MIN)
    expect(snoozeUntil('start', { start: NOW + 7 * MIN }, NOW)).toBe(NOW + 7 * MIN)
    // Started already: a few minutes
    expect(snoozeUntil('start', { start: NOW - MIN }, NOW)).toBe(NOW + 5 * MIN)
  })
  it('offers "until it starts" only from a minute before, and not for all-day events', () => {
    expect(canSnoozeToStart({ start: NOW + 2 * MIN }, NOW)).toBe(true)
    expect(canSnoozeToStart({ start: NOW + 30_000 }, NOW)).toBe(false)
    expect(canSnoozeToStart({ start: NOW + 2 * MIN, allDay: true }, NOW)).toBe(false)
    expect(canSnoozeToStart({}, NOW)).toBe(false)
  })
})

describe("Nextcloud's reminder notifications", () => {
  const hash = (uid: string): string => `hash-of-${uid}`
  const n = (sent: number, object_id = 'hash-of-uid-a') => ({
    object_id,
    datetime: new Date(sent).toISOString()
  })

  it('takes the title from the subject', () => {
    expect(titleOfServerReminder('Sprint review (in 10 minutes)')).toBe('Sprint review')
    expect(titleOfServerReminder('Lunch (5 minutes ago)')).toBe('Lunch')
    expect(titleOfServerReminder('Plain')).toBe('Plain')
  })

  it('finds the event by its UID and the alarm by when it was sent (Nextcloud is up to minutes late)', () => {
    const e = event({ reminders: [5, 10] })
    expect(matchServerReminder(n(NOW + 3 * MIN), [e], hash)).toEqual({ event: e, alarmAt: NOW })
    expect(matchServerReminder(n(NOW + 5 * MIN + 20_000), [e], hash)).toEqual({
      event: e,
      alarmAt: NOW + 5 * MIN
    })
  })

  it('finds the occurrence of a repeating event', () => {
    const first = event()
    const second = event({
      id: '/cal/a.ics#2',
      start: first.start + 24 * 60 * MIN,
      end: first.end + 24 * 60 * MIN
    })
    expect(matchServerReminder(n(NOW + 24 * 60 * MIN + MIN), [first, second], hash)?.event).toBe(second)
  })

  it('takes the next occurrence for a reminder Hubbub does not read, at the minute it was sent', () => {
    const e = event({ reminders: [] })
    expect(matchServerReminder(n(NOW + 30_000), [e], hash)).toEqual({ event: e, alarmAt: NOW })
  })

  it('is nothing for an event not shown in Hubbub, or without a time', () => {
    expect(matchServerReminder(n(NOW, 'hash-of-other'), [event()], hash)).toBeNull()
    expect(matchServerReminder({ object_id: 'hash-of-uid-a' }, [event()], hash)).toBeNull()
  })
})

describe('handled reminders', () => {
  it('are remembered until a day after the event, or a week', () => {
    expect(rememberUntil({ end: NOW, alarmAt: NOW - MIN })).toBe(NOW + 24 * 60 * MIN)
    expect(rememberUntil({ alarmAt: NOW })).toBe(NOW + 7 * 24 * 60 * MIN)
  })
  it('are forgotten after that', () => {
    expect(
      pruneHandled(
        { old: { until: NOW - 1, dismissed: true }, kept: { until: NOW + 1, dismissed: false } },
        NOW
      )
    ).toEqual({ kept: { until: NOW + 1, dismissed: false } })
  })
})
