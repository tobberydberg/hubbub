import type { CalendarInfo } from '@renderer/lib/caldav'
import {
  countsForFocus,
  focusKindOf,
  withoutGone,
  type FocusCalendarKind
} from '@renderer/lib/focus-calendars'
import { useCalendar, type AccountCalendars } from '@renderer/store/calendar'
import { usePrefs } from '@renderer/store/prefs'

// Which of a server's calendars turn on focus time during their meetings: the user's choice per calendar
// (in the calendar's settings, and in Settings → Notifications → Focus time), else its kind's default
// (lib/focus-calendars.ts). Choices of calendars that are gone are forgotten.

/** A server's calendar by its path: a Nextcloud one, one from elsewhere or a Microsoft one */
const calendarIn = (a: AccountCalendars | undefined, href: string): CalendarInfo | undefined =>
  [...(a?.calendars ?? []), ...(a?.external ?? []), ...(a?.microsoft ?? [])].find((c) => c.href === href)

/** A calendar's kind, for focus time; by its path alone while its calendar list isn't read */
const kindIn = (a: AccountCalendars | undefined, href: string): FocusCalendarKind =>
  focusKindOf(calendarIn(a, href) ?? { href })

export const focusKind = (accountId: string, href: string): FocusCalendarKind =>
  kindIn(useCalendar.getState().accounts[accountId], href)

/** Whether a calendar's meetings turn on focus time (with "In meetings" on) */
export function focusCounts(accountId: string, href: string): boolean {
  const p = usePrefs.getState()
  return countsForFocus(
    focusKind(accountId, href),
    p.focusCalendars[accountId]?.[href],
    p.sharedCalendarAlerts
  )
}

/** Whether a calendar's meetings turn on focus time, for the settings showing it */
export function useFocusCounts(accountId: string, href: string): boolean {
  const kind = useCalendar((s) => kindIn(s.accounts[accountId], href))
  const choice = usePrefs((s) => s.focusCalendars[accountId]?.[href])
  const sharedAlerts = usePrefs((s) => s.sharedCalendarAlerts)
  return countsForFocus(kind, choice, sharedAlerts)
}

/** Keeps the user's choice for a calendar */
export function setFocusCounts(accountId: string, href: string, on: boolean): void {
  const all = usePrefs.getState().focusCalendars
  usePrefs.getState().set({ focusCalendars: { ...all, [accountId]: { ...all[accountId], [href]: on } } })
}

/** Forgets the choices of a server's calendars that are gone */
export function forgetFocusChoices(accountId: string, gone: (href: string) => boolean): void {
  const all = usePrefs.getState().focusCalendars
  const kept = withoutGone(all[accountId], gone)
  if (!kept) return
  const next = { ...all }
  if (Object.keys(kept).length) next[accountId] = kept
  else delete next[accountId]
  usePrefs.getState().set({ focusCalendars: next })
}
