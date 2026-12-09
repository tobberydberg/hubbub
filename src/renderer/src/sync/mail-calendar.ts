import type { CalendarInfo } from '@renderer/lib/caldav'
import { invitationFileName, sequenceOf, updatedInvitation } from '@renderer/lib/invitations'
import { sameEvent, type MailCalendarItem } from '@renderer/lib/mail-calendar'
import { useCalendar } from '@renderer/store/calendar'
import { usePrefs } from '@renderer/store/prefs'
import { myAddresses, refreshCalendars } from './calendar'
import { findStored, saveQuietly } from './mail-invitations'

// "Add to calendar" on a calendar file in a mail: the event goes into the calendar the user picks, as it
// is (also one the user isn't invited to: adding it is what they asked for). Nothing is sent to anyone:
// saved like invitations from mail (saveQuietly), so Nextcloud doesn't answer the organizer. An event the
// calendars already have (by its UID) is updated where it is, never added twice.

/** What came of adding, and in which calendar */
export interface AddOutcome {
  result: 'added' | 'updated' | 'same' | 'newer'
  calendar: string
}

/** The user's calendars, read once if they weren't yet */
async function calendarsOf(accountId: string): Promise<CalendarInfo[]> {
  if (!useCalendar.getState().accounts[accountId]?.calendars) await refreshCalendars(accountId)
  return useCalendar.getState().accounts[accountId]?.calendars ?? []
}

/** The calendars events from mail can go into, and the one chosen first: the default for new events */
export function addTargets(accountId: string): { calendars: CalendarInfo[]; preferred?: string } {
  const writable = (useCalendar.getState().accounts[accountId]?.calendars ?? []).filter((c) => c.writable)
  const chosen = usePrefs.getState().defaultCalendars[accountId]
  const preferred = (
    writable.find((c) => c.href === chosen) ??
    writable.find((c) => !c.sharedBy) ??
    writable[0]
  )?.href
  return { calendars: writable, preferred }
}

const slash = (href: string): string => href.replace(/\/?$/, '/')

/** A calendar's name, by its href or the href of an event in it */
function nameIn(calendars: CalendarInfo[], href: string): string {
  const folder = href.endsWith('/') ? href : href.replace(/[^/]*$/, '')
  return (
    calendars.find((c) => slash(c.href) === slash(folder))?.name ??
    decodeURIComponent(folder.replace(/\/+$/, '').split('/').pop() ?? '')
  )
}

async function updateAt(
  accountId: string,
  calendars: CalendarInfo[],
  href: string,
  item: MailCalendarItem
): Promise<AddOutcome> {
  const calendar = nameIn(calendars, href)
  const res = await window.hubbub.calendarObject(accountId, { method: 'GET', href })
  if (res.status !== 200) throw new Error(`HTTP ${res.status}`)
  if (sequenceOf(item.ics) < sequenceOf(res.body)) return { result: 'newer', calendar }
  if (sameEvent(res.body, item.ics)) return { result: 'same', calendar }
  // The mail's version, with your own answer kept
  const next = updatedInvitation(res.body, item.ics, myAddresses(accountId))
  const status = await saveQuietly(accountId, href, next, res.etag)
  if (status < 200 || status >= 300) throw new Error(`HTTP ${status}`)
  return { result: 'updated', calendar }
}

/** Adds a mail's event to a calendar (or updates it where the calendars already have it) */
export async function addMailEvent(
  accountId: string,
  calendarHref: string,
  item: MailCalendarItem
): Promise<AddOutcome> {
  const calendars = await calendarsOf(accountId)
  try {
    const stored = item.uid ? await findStored(accountId, item.uid) : null
    if (stored) return await updateAt(accountId, calendars, stored.href, item)
    const folder = slash(calendarHref)
    const href = `${folder}${invitationFileName(item.uid)}`
    let status = await saveQuietly(accountId, href, item.ics, null)
    if (status === 409 || status === 400 || status === 412) {
      // Kept already under a name the search didn't find: updated there
      const there = await window.hubbub.calendarObject(accountId, { method: 'GET', href })
      if (there.status === 200 && there.body.includes(item.uid))
        return await updateAt(accountId, calendars, href, item)
      if (status === 412)
        status = await saveQuietly(accountId, `${folder}hubbub-${crypto.randomUUID()}.ics`, item.ics, null)
    }
    if (status < 200 || status >= 300) throw new Error(`HTTP ${status}`)
    return { result: 'added', calendar: nameIn(calendars, folder) }
  } finally {
    void refreshCalendars(accountId, true)
  }
}
