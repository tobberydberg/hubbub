import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CalendarEvent, CalendarInfo } from '@renderer/lib/caldav'
import { msCalendarHref } from '@renderer/lib/graph-map'

// What may be done with an event: every event of a calendar you can change can go (someone else's meeting
// is removed from it), while only your own can be edited; and whether removing someone else's meeting
// tells its organizer that you declined.

const h = vi.hoisted(() => ({ access: 'full', addresses: ['alice@example.test'], msDeclines: true }))
vi.mock('@renderer/i18n', () => ({ t: (k: string) => k }))
vi.mock('./calendar-access', () => ({
  allowed: () => true,
  calendarAccess: () => h.access,
  mayAnswer: (a: string) => a === 'answer' || a === 'full',
  mayChange: (a: string) => a === 'full'
}))
vi.mock('./calendar', () => ({
  calendarAddresses: () => h.addresses,
  myAddresses: () => h.addresses,
  nextcloudCalendarUrl: () => '',
  refreshCalendars: async () => undefined,
  showCalendar: () => undefined
}))
vi.mock('./ms-calendar', () => ({
  retimeMsEvent: async () => true,
  msRemovalDeclines: () => h.msDeclines
}))
vi.mock('./calendar-edit', () => ({ saveEvent: async () => undefined }))
vi.mock('./actions', () => ({ openConversationWith: async () => undefined }))
vi.mock('./people', () => ({ loadDirectory: async () => ({ people: [] }) }))

const { eventRights, removalTells } = await import('./event-actions')
const { useCalendar } = await import('@renderer/store/calendar')

const CAL = '/remote.php/dav/calendars/alice/personal/'
const SHARED = '/remote.php/dav/calendars/alice/team_shared_by_bob/'
const READ_ONLY = '/remote.php/dav/calendars/alice/holidays/'
const MS = msCalendarHref('ms1', 'cal1')
const calendar = (href: string, more: Partial<CalendarInfo> = {}): CalendarInfo => ({
  href,
  name: href,
  color: '#0082c9',
  order: 0,
  writable: true,
  ctag: '1',
  ...more
})

const bob = { name: 'Bob Test', email: 'bob@example.test', isMe: false }
const me = { name: 'Alice Test', email: 'alice@example.test', isMe: true }
const event = (over: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: `${CAL}a.ics#`,
  href: `${CAL}a.ics`,
  calendarHref: CAL,
  uid: 'a',
  title: 'Design review',
  start: 0,
  end: 3_600_000,
  allDay: false,
  attendees: [],
  reminders: [],
  ...over
})
const invitation = (over: Partial<CalendarEvent> = {}): CalendarEvent =>
  event({
    organizer: bob,
    attendees: [{ ...me, answer: 'ACCEPTED' }],
    myAnswer: 'ACCEPTED',
    ...over
  })

beforeEach(() => {
  h.access = 'full'
  h.addresses = ['alice@example.test']
  h.msDeclines = true
  useCalendar.setState((s) => {
    s.accounts.acc = {
      calendars: [
        calendar(CAL),
        calendar(SHARED, { sharedBy: 'Bob Test', sharedById: 'bob' }),
        calendar(READ_ONLY, { writable: false })
      ],
      microsoft: [calendar(MS, { source: { id: 'ms1', name: 'Work' } })]
    } as never
  })
})

describe('what may be done with an event', () => {
  it('your own event (manually added, no one invited): edit and delete', () => {
    expect(eventRights('acc', event())).toMatchObject({ edit: true, remove: true, others: false })
    // Organized by you, people invited
    expect(eventRights('acc', event({ organizer: me, attendees: [bob] }))).toMatchObject({
      edit: true,
      remove: true,
      others: false
    })
  })

  it('someone else’s meeting: removed from the calendar, not edited', () => {
    expect(eventRights('acc', invitation())).toMatchObject({ edit: false, remove: true, others: true })
    // Also one added from a mail that doesn't list you
    expect(eventRights('acc', invitation({ attendees: [], myAnswer: undefined }))).toMatchObject({
      edit: false,
      remove: true
    })
    // And in a Microsoft calendar
    expect(eventRights('acc', invitation({ calendarHref: MS, href: `${MS}|e1` }))).toMatchObject({
      remove: true,
      others: true
    })
  })

  it('nothing goes from a read-only calendar, or while Hubbub may not change calendars', () => {
    expect(eventRights('acc', event({ calendarHref: READ_ONLY }))).toMatchObject({
      edit: false,
      remove: false
    })
    h.access = 'answer'
    expect(eventRights('acc', event())).toMatchObject({ edit: false, remove: false })
    expect(eventRights('acc', invitation()).answer).toBe(true)
  })
})

describe('removing someone else’s meeting', () => {
  it('tells the organizer you declined when Nextcloud will', () => {
    expect(removalTells('acc', invitation())).toBe(true)
    // Not yet answered too
    expect(
      removalTells(
        'acc',
        invitation({ attendees: [{ ...me, answer: 'NEEDS-ACTION' }], myAnswer: 'NEEDS-ACTION' })
      )
    ).toBe(true)
  })

  it('tells nobody when Nextcloud won’t', () => {
    // Invited at an address your calendar doesn't know (a Microsoft 365 mailbox's, say)
    h.addresses = ['alice@other.test']
    expect(removalTells('acc', invitation())).toBe(false)
    h.addresses = ['alice@example.test']
    expect(removalTells('acc', invitation({ attendees: [], myAnswer: undefined }))).toBe(false)
    expect(removalTells('acc', invitation({ myAnswer: 'DECLINED' }))).toBe(false)
    expect(removalTells('acc', invitation({ status: 'CANCELLED' }))).toBe(false)
    expect(removalTells('acc', invitation({ noReplies: true }))).toBe(false)
    expect(removalTells('acc', invitation({ calendarHref: SHARED }))).toBe(false)
    // Your own event isn't "removed"
    expect(removalTells('acc', event({ organizer: me, attendees: [bob] }))).toBe(false)
  })

  it('in a Microsoft calendar, as Hubbub declines it there', () => {
    const ms = invitation({ calendarHref: MS, href: `${MS}|e1` })
    expect(removalTells('acc', ms)).toBe(true)
    h.msDeclines = false
    expect(removalTells('acc', ms)).toBe(false)
  })
})
