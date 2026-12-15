import { describe, expect, it } from 'vitest'
import type { CalendarEvent } from './caldav'
import { busyEventIn, countsForFocus, focusDefault, focusKindOf, withoutGone } from './focus-calendars'

// Which calendars' meetings start focus time: by kind unless the user chose, and the meeting that does.

const own = { href: '/remote.php/dav/calendars/alice/personal/' }
const shared = { href: '/remote.php/dav/calendars/alice/team_shared_by_bob/', sharedBy: 'Bob Test' }
const subscription = { href: '/remote.php/dav/calendars/alice/holidays/', subscription: true }
const link = { href: 'ext:src1:feed' }
const caldav = { href: 'ext:src2:https://caldav.example.com/cal/home/' }
const microsoft = { href: 'ms:acc1|AAMk1' }
const msShared = { href: 'ms:acc1|AAMk2', sharedBy: 'Bob Test' }

describe('the kind of a calendar', () => {
  it('tells own, shared, subscriptions, from elsewhere and Microsoft apart', () => {
    expect(focusKindOf(own)).toBe('own')
    expect(focusKindOf(shared)).toBe('shared')
    expect(focusKindOf(subscription)).toBe('subscription')
    expect(focusKindOf(link)).toBe('outside')
    expect(focusKindOf(caldav)).toBe('outside')
    expect(focusKindOf(microsoft)).toBe('microsoft')
    // Another owner's Microsoft calendar is shared with the user
    expect(focusKindOf(msShared)).toBe('shared')
  })
})

describe('whether a calendar starts focus time', () => {
  it('by default: own and Microsoft ones do, shared ones with their reminders, others don’t', () => {
    for (const alerts of [false, true]) {
      expect(focusDefault('own', alerts)).toBe(true)
      expect(focusDefault('microsoft', alerts)).toBe(true)
      expect(focusDefault('outside', alerts)).toBe(false)
      expect(focusDefault('subscription', alerts)).toBe(false)
      expect(focusDefault('shared', alerts)).toBe(alerts)
    }
  })

  it('as the user chose, either way', () => {
    expect(countsForFocus('outside', true, false)).toBe(true)
    expect(countsForFocus('subscription', true, false)).toBe(true)
    expect(countsForFocus('shared', true, false)).toBe(true)
    expect(countsForFocus('own', false, true)).toBe(false)
    expect(countsForFocus('microsoft', false, true)).toBe(false)
    expect(countsForFocus('shared', false, true)).toBe(false)
    // Not chosen: by its kind
    expect(countsForFocus('shared', undefined, true)).toBe(true)
    expect(countsForFocus('outside', undefined, true)).toBe(false)
  })
})

const NOW = Date.UTC(2026, 11, 15, 10, 0)
const MIN = 60_000

const event = (calendarHref: string, over: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: `${calendarHref}#a`,
  href: `${calendarHref}a.ics`,
  calendarHref,
  uid: `uid-${calendarHref}`,
  title: 'Design review',
  start: NOW - 10 * MIN,
  end: NOW + 20 * MIN,
  allDay: false,
  attendees: [],
  reminders: [],
  ...over
})

describe('the meeting that starts focus time', () => {
  it('is one going on now in a calendar that counts', () => {
    const byCalendar = {
      [link.href]: [event(link.href, { title: 'Dentist' })],
      [own.href]: [event(own.href)]
    }
    expect(busyEventIn(byCalendar, NOW, (h) => h !== link.href)?.title).toBe('Design review')
    expect(busyEventIn(byCalendar, NOW, (h) => h === link.href)?.title).toBe('Dentist')
    expect(busyEventIn(byCalendar, NOW, () => false)).toBeUndefined()
  })

  it('is the one that began first, whichever calendar it is in', () => {
    const byCalendar = {
      [own.href]: [event(own.href, { title: 'Later', start: NOW - 5 * MIN })],
      [microsoft.href]: [event(microsoft.href, { title: 'Earlier', start: NOW - 30 * MIN })]
    }
    expect(busyEventIn(byCalendar, NOW, () => true)?.title).toBe('Earlier')
  })

  it('is never all-day, free, cancelled, declined, over or still to come', () => {
    const not = [
      { allDay: true },
      { free: true },
      { status: 'CANCELLED' },
      { myAnswer: 'DECLINED' as const },
      { start: NOW - 60 * MIN, end: NOW },
      { start: NOW + MIN }
    ]
    for (const over of not)
      expect(
        busyEventIn({ [own.href]: [event(own.href, over)] }, NOW, () => true),
        JSON.stringify(over)
      ).toBe(undefined)
  })
})

describe('forgetting the choices of calendars that are gone', () => {
  it('keeps the others, and says when nothing is gone', () => {
    const choices = { [link.href]: true, [own.href]: false }
    expect(withoutGone(choices, (h) => h === link.href)).toEqual({ [own.href]: false })
    expect(withoutGone(choices, () => false)).toBeNull()
    expect(withoutGone(undefined, () => true)).toBeNull()
  })
})
