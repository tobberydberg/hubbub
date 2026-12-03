import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import type { CalendarEvent, CalendarInfo } from '@renderer/lib/caldav'
import { startOfDay } from '@renderer/lib/calendar-time'

// Calendars and events per server, as last fetched. The view (which date) is shared by all servers.

export interface EventSet {
  start: number
  end: number
  /** Events by calendar href */
  byCalendar: Record<string, CalendarEvent[]>
  /** Each calendar's change tag when its events were fetched */
  ctags: Record<string, string>
}

export interface AccountCalendars {
  calendars: CalendarInfo[] | null
  /** Calendars from elsewhere that Hubbub reads itself (a link, iCloud), shown with these */
  external: CalendarInfo[]
  /** The calendars of Microsoft accounts read with this server */
  microsoft?: CalendarInfo[]
  error?: string
  /** The range on screen */
  view: EventSet | null
  /** From now until tomorrow, for the next-meeting strip and reminders */
  upcoming: EventSet | null
  /** The coming 90 days' events with someone who hasn't answered, for the open invitations */
  invitations: EventSet | null
  loading: boolean
  /** The meeting hub shows instead of the calendar: for this event (as it was when opened) */
  hub?: CalendarEvent | null
}

/** An event copied or cut from the calendar's menu, to paste at another time */
export interface EventClipboard {
  accountId: string
  event: CalendarEvent
  /** Cut: pasting moves the event instead of adding a copy */
  cut: boolean
}

interface CalendarStore {
  accounts: Record<string, AccountCalendars>
  /** The date the calendar shows */
  date: number
  clipboard: EventClipboard | null
}

export const useCalendar = create<CalendarStore>()(
  immer(() => ({ accounts: {}, date: startOfDay(Date.now()), clipboard: null }) as CalendarStore)
)

export const emptyCalendars = (): AccountCalendars => ({
  calendars: null,
  external: [],
  view: null,
  upcoming: null,
  invitations: null,
  loading: false
})

export function updateCalendars(accountId: string, fn: (a: AccountCalendars) => void): void {
  useCalendar.setState((s) => {
    fn((s.accounts[accountId] ??= emptyCalendars()))
  })
}

/** A server's calendars and the ones from elsewhere shown with them */
export function allCalendars(a: AccountCalendars | undefined): CalendarInfo[] {
  return [...(a?.calendars ?? []), ...(a?.external ?? []), ...(a?.microsoft ?? [])]
}

/** All events of a set, in shown calendars only */
export function eventsOf(set: EventSet | null, hidden: string[] = []): CalendarEvent[] {
  if (!set) return []
  return Object.entries(set.byCalendar)
    .filter(([href]) => !hidden.includes(href))
    .flatMap(([, events]) => events)
}
