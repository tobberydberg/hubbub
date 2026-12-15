import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CalendarEvent, CalendarInfo } from '@renderer/lib/caldav'

// Focus time during meetings, per calendar: which calendars start it (by kind, or as the user chose in
// a calendar's settings or in Settings), hidden calendars and "In meetings" turned off; and choices of
// calendars that are gone are forgotten.

vi.mock('./desktop-notify', () => ({ desktopNotify: async () => undefined, kindLabel: (k: string) => k }))
vi.mock('./vip', () => ({ isVip: () => false }))

const NOW = Date.UTC(2026, 11, 15, 10, 0)
vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval'] })

const { busyEvent, startFocus, useFocus } = await import('./focus')
const { focusCounts, forgetFocusChoices, setFocusCounts } = await import('./focus-calendars')
const { useApp } = await import('@renderer/store/app')
const { useCalendar, emptyCalendars } = await import('@renderer/store/calendar')
const { usePrefs } = await import('@renderer/store/prefs')

const MIN = 60_000
const cal = (href: string, over: Partial<CalendarInfo> = {}): CalendarInfo => ({
  href,
  name: href,
  color: '#1c58d9',
  order: 0,
  writable: true,
  ctag: '1',
  ...over
})
const OWN = '/remote.php/dav/calendars/alice/personal/'
const SHARED = '/remote.php/dav/calendars/alice/team_shared_by_bob/'
const SUBSCRIPTION = '/remote.php/dav/calendars/alice/holidays/'
const LINK = 'ext:src1:feed'
const MS = 'ms:acc1|AAMk1'

const meeting = (calendarHref: string, title: string): CalendarEvent => ({
  id: `${calendarHref}#${title}`,
  href: `${calendarHref}${title}.ics`,
  calendarHref,
  uid: title,
  title,
  start: NOW - 10 * MIN,
  end: NOW + 50 * MIN,
  allDay: false,
  attendees: [],
  reminders: []
})

/** The server's calendars, with a meeting going on now in the given ones */
function busyIn(...hrefs: string[]): void {
  useCalendar.setState((s) => {
    s.accounts.acc = {
      ...emptyCalendars(),
      calendars: [
        cal(OWN),
        cal(SHARED, { sharedBy: 'Bob Test', writable: false }),
        cal(SUBSCRIPTION, { subscription: true, writable: false })
      ],
      external: [cal(LINK, { source: { id: 'src1', name: 'Private' }, writable: false })],
      microsoft: [cal(MS, { source: { id: 'acc1', name: 'Work' } })],
      upcoming: {
        start: NOW - 60 * MIN,
        end: NOW + 24 * 60 * MIN,
        ctags: {},
        byCalendar: Object.fromEntries(hrefs.map((h) => [h, [meeting(h, `Meeting in ${h}`)]]))
      }
    }
  })
}

beforeEach(() => {
  useApp.setState({ accountOrder: ['acc'] })
  usePrefs.setState({
    focusBusy: true,
    focusCalls: false,
    focusDnd: false,
    focusQuiet: false,
    sharedCalendarAlerts: false,
    focusCalendars: {},
    hiddenCalendars: {},
    calendarAccess: {}
  })
})

afterAll(() => {
  vi.useRealTimers()
})

describe('the calendars whose meetings start focus time', () => {
  it('are your own and Microsoft’s, not those from elsewhere or subscriptions, by default', () => {
    busyIn(OWN)
    expect(busyEvent(NOW)).toBe(`Meeting in ${OWN}`)
    busyIn(MS)
    expect(busyEvent(NOW)).toBe(`Meeting in ${MS}`)
    busyIn(LINK, SUBSCRIPTION)
    expect(busyEvent(NOW)).toBeUndefined()
  })

  it('include those shared with you only with their reminders on', () => {
    busyIn(SHARED)
    expect(focusCounts('acc', SHARED)).toBe(false)
    expect(busyEvent(NOW)).toBeUndefined()
    usePrefs.setState({ sharedCalendarAlerts: true })
    expect(busyEvent(NOW)).toBe(`Meeting in ${SHARED}`)
  })

  it('are as you chose, either way', () => {
    busyIn(LINK)
    setFocusCounts('acc', LINK, true)
    expect(busyEvent(NOW)).toBe(`Meeting in ${LINK}`)
    busyIn(SUBSCRIPTION)
    setFocusCounts('acc', SUBSCRIPTION, true)
    expect(busyEvent(NOW)).toBe(`Meeting in ${SUBSCRIPTION}`)
    busyIn(SHARED)
    setFocusCounts('acc', SHARED, true)
    expect(busyEvent(NOW)).toBe(`Meeting in ${SHARED}`)
    busyIn(OWN, MS)
    setFocusCounts('acc', OWN, false)
    setFocusCounts('acc', MS, false)
    expect(busyEvent(NOW)).toBeUndefined()
    // Only what was chosen is kept
    expect(usePrefs.getState().focusCalendars).toEqual({
      acc: { [LINK]: true, [SUBSCRIPTION]: true, [SHARED]: true, [OWN]: false, [MS]: false }
    })
  })

  it('leave out calendars hidden in Calendar, and a server whose calendar is off', () => {
    busyIn(OWN)
    usePrefs.setState({ hiddenCalendars: { acc: [OWN] } })
    expect(busyEvent(NOW)).toBeUndefined()
    usePrefs.setState({ hiddenCalendars: {}, calendarAccess: { acc: 'off' } })
    expect(busyEvent(NOW)).toBeUndefined()
  })
})

describe('focus time in meetings', () => {
  it('starts and ends with the calendar’s switch, and never with In meetings off', async () => {
    busyIn(OWN)
    startFocus()
    expect(useFocus.getState().reason).toBe(`In Meeting in ${OWN}`)
    setFocusCounts('acc', OWN, false)
    await vi.advanceTimersByTimeAsync(600)
    expect(useFocus.getState().reason).toBeNull()
    setFocusCounts('acc', OWN, true)
    await vi.advanceTimersByTimeAsync(600)
    expect(useFocus.getState().reason).not.toBeNull()
    usePrefs.setState({ focusBusy: false })
    await vi.advanceTimersByTimeAsync(600)
    expect(useFocus.getState().reason).toBeNull()
  })
})

describe('choices of calendars that are gone', () => {
  it('are forgotten, and the server’s with them when none is left', () => {
    usePrefs.setState({ focusCalendars: { acc: { [LINK]: true, [OWN]: false }, other: { x: true } } })
    forgetFocusChoices('acc', (h) => h === LINK)
    expect(usePrefs.getState().focusCalendars).toEqual({ acc: { [OWN]: false }, other: { x: true } })
    forgetFocusChoices('acc', () => true)
    expect(usePrefs.getState().focusCalendars).toEqual({ other: { x: true } })
  })
})
