import type { CalendarEvent, CalendarInfo } from './caldav'
import { isMsHref } from './graph-map'

// Which calendars turn on focus time during their meetings ("In meetings", Settings → Notifications →
// Focus time). Only what the user chose is kept, by calendar path (as hiddenCalendars keeps it); a
// calendar they didn't choose for counts by its kind: their own Nextcloud calendars and Microsoft
// calendars do, calendars shared with them do when their reminders are on (sharedCalendarAlerts), and
// calendars added from elsewhere (a link, iCloud, another CalDAV server) and Nextcloud subscriptions
// don't. Pure: the stores are read in sync/focus-calendars.ts.

export type FocusCalendarKind = 'own' | 'shared' | 'subscription' | 'outside' | 'microsoft'

/** The user's choices of one server's calendars: on or off, by calendar path */
export type FocusChoices = Record<string, boolean>

/** What kind of calendar it is, for focus time */
export function focusKindOf(c: Pick<CalendarInfo, 'href' | 'sharedBy' | 'subscription'>): FocusCalendarKind {
  // Read by Hubbub itself, from elsewhere (paths "ext:…", see sync/external.ts)
  if (c.href.startsWith('ext:')) return 'outside'
  // A Microsoft calendar of another owner is shared with the user, as a Nextcloud one is
  if (isMsHref(c.href)) return c.sharedBy ? 'shared' : 'microsoft'
  if (c.subscription) return 'subscription'
  if (c.sharedBy) return 'shared'
  return 'own'
}

/** Whether a kind of calendar turns on focus time when the user hasn't chosen */
export function focusDefault(kind: FocusCalendarKind, sharedAlerts: boolean): boolean {
  switch (kind) {
    case 'own':
    case 'microsoft':
      return true
    case 'shared':
      return sharedAlerts
    default:
      return false
  }
}

/** Whether a calendar's meetings turn on focus time: as the user chose, else by its kind */
export function countsForFocus(
  kind: FocusCalendarKind,
  choice: boolean | undefined,
  sharedAlerts: boolean
): boolean {
  return choice ?? focusDefault(kind, sharedAlerts)
}

/**
 * The meeting going on now that blocks the time (the one that began first), in a calendar that `counts`:
 * not all-day, free, cancelled or declined ones
 */
export function busyEventIn(
  byCalendar: Record<string, CalendarEvent[]>,
  now: number,
  counts: (href: string) => boolean
): CalendarEvent | undefined {
  let found: CalendarEvent | undefined
  for (const [href, events] of Object.entries(byCalendar)) {
    if (!counts(href)) continue
    for (const x of events)
      if (
        x.start <= now &&
        now < x.end &&
        !x.allDay &&
        !x.free &&
        x.status !== 'CANCELLED' &&
        x.myAnswer !== 'DECLINED' &&
        (!found || x.start < found.start)
      )
        found = x
  }
  return found
}

/** The choices without those of calendars that are gone; null when none is */
export function withoutGone(
  choices: FocusChoices | undefined,
  gone: (href: string) => boolean
): FocusChoices | null {
  const hrefs = Object.keys(choices ?? {})
  if (!hrefs.some(gone)) return null
  return Object.fromEntries(Object.entries(choices!).filter(([href]) => !gone(href)))
}
