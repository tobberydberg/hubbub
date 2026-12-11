import { useApp } from '@renderer/store/app'
import { eventsOf, useCalendar } from '@renderer/store/calendar'
import { setCalendarDate, showCalendar } from './calendar'
import { openCalendar } from './deep-link'
import { findStored } from './mail-invitations'

// "Open the calendar" on a calendar file in a mail: the event itself is opened in the calendar when the
// user's calendars have it (by its UID), at the occurrence the card shows; otherwise the calendar opens
// on its day, as before.

/** The stored event with this UID: from what the calendar has loaded, else asked of the server */
async function storedHref(accountId: string, uid: string): Promise<string | undefined> {
  const a = useCalendar.getState().accounts[accountId]
  const loaded = [a?.invitations, a?.upcoming, a?.view]
    .flatMap((set) => eventsOf(set ?? null))
    .find((e) => e.uid === uid && e.href)
  if (loaded?.href) return loaded.href
  return (await findStored(accountId, uid).catch(() => null))?.href
}

/** Opens the event of a mail's calendar file in the calendar; `start` is the time the card shows */
export async function openMailEvent(
  accountId: string,
  uid: string | undefined,
  start: number | null
): Promise<void> {
  const href = uid ? await storedHref(accountId, uid) : undefined
  if (start) setCalendarDate(accountId, start)
  if (!href) {
    showCalendar(accountId, true)
    return
  }
  const server = useApp.getState().accounts[accountId]?.info.serverUrl ?? ''
  await openCalendar(
    accountId,
    { kind: 'calendar', href, ...(start ? { occurrence: start } : {}) },
    `${server.replace(/\/+$/, '')}/apps/calendar`
  )
}
