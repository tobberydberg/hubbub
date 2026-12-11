import type { CalendarEvent } from './caldav'
import { busyPrefix, busySourceOf, msBusySourceId, type BusyBlock, type StoredBlock } from './busy'
import { graphTime, hubbubCopyUid, toGraphTime, type GraphEvent } from './graph-map'

// Busy time from your Nextcloud calendars and calendars from elsewhere, copied into a Microsoft 365
// calendar (sync/ms-busy-into.ts): the other way round from lib/busy.ts, with the same copies. Each is a
// Microsoft event with only its times and a title such as "Busy", shown as busy, private, without a
// reminder and without anyone invited (so Microsoft sends nobody anything), marked as Hubbub's own so it's
// never copied back. Pure: no requests here.

/** The source of the copies made in a Microsoft calendar: "msin_<account>_<calendar>" */
export const msBusyIntoId = (ms: string, calendarId: string): string =>
  msBusySourceId(ms, calendarId).replace(/^ms_/, 'msin_')

/** Nextcloud's calendar of your contacts' birthdays: everyone else's days, not your busy time */
export const isBirthdayCalendar = (href: string): boolean => /\/contact_birthdays\/?$/.test(href)

/**
 * The events that may block time in Microsoft: not Hubbub's own copies (from any calendar, either way),
 * and not the same meeting as one already in the Microsoft calendar (its invitation came there too)
 */
export const eventsToCopy = (events: CalendarEvent[], inMicrosoft: Set<string>): CalendarEvent[] =>
  events.filter((e) => !busySourceOf(e.uid) && !inMicrosoft.has(e.uid))

/** A copy as Graph takes it, to make (with Hubbub's mark) or to change */
export function msCopyBody(
  block: BusyBlock,
  title: string,
  marks?: Pick<GraphEvent, 'transactionId' | 'singleValueExtendedProperties'>
): Record<string, unknown> {
  return {
    subject: title,
    start: toGraphTime(block.start, block.allDay),
    end: toGraphTime(block.end, block.allDay),
    isAllDay: block.allDay,
    showAs: 'busy',
    sensitivity: 'private',
    isReminderOn: false,
    ...(marks ? { body: { contentType: 'text', content: '' }, attendees: [], responseRequested: false } : {}),
    ...marks
  }
}

export interface MsStoredCopies {
  /** This source's copies, one per UID */
  copies: (StoredBlock & { title: string })[]
  /** The same copy more than once (made from two computers at once): removed */
  extra: string[]
  /** The iCalendar UIDs of the calendar's own events */
  uids: Set<string>
}

/** What's in the Microsoft calendar: this source's copies (by their mark), and the rest's UIDs */
export function msStoredCopies(list: GraphEvent[], sourceId: string): MsStoredCopies {
  const prefix = busyPrefix(sourceId)
  const out: MsStoredCopies = { copies: [], extra: [], uids: new Set() }
  const seen = new Set<string>()
  for (const e of list) {
    const uid = hubbubCopyUid(e)
    if (!uid) {
      if (e.iCalUId && !e.isCancelled) out.uids.add(e.iCalUId)
      continue
    }
    if (!uid.startsWith(prefix)) continue
    if (seen.has(uid)) {
      out.extra.push(e.id)
      continue
    }
    seen.add(uid)
    const allDay = !!e.isAllDay
    out.copies.push({
      uid,
      href: e.id,
      start: graphTime(e.start, allDay),
      end: graphTime(e.end, allDay),
      allDay,
      title: e.subject ?? ''
    })
  }
  return out
}
