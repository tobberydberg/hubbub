import { decode, element, text } from './calendars'

// Why Nextcloud's calendar refused a change, in its own words, and its calendar trash bin (Nextcloud 22
// and later). A deleted event isn't removed: Nextcloud renames it "<name>-deleted.ics" and keeps it in the
// trash bin (CalDavBackend::deleteCalendarObject). When an event of that name is in the trash bin already
// (an invitation added from a mail, deleted, added again under the same name, deleted again), the delete
// is refused: 403 "A calendar object with URI <name>-deleted.ics already exists in calendar <id>, therefore
// this object can't be moved into the trashbin", in Hubbub and Nextcloud's own Calendar alike.

/** The message in a WebDAV error answer (Sabre's <s:message>), if it has one */
export function davReason(body: string): string | undefined {
  if (!body) return undefined
  const message = decode(text('message', body).replace(/&apos;/g, "'"))
    .replace(/\s+/g, ' ')
    .trim()
  return message || undefined
}

/** A refused request in words: its status and the server's reason */
export function davFailure(status: number, body: string): string {
  const reason = davReason(body)
  return reason ? `HTTP ${status}: ${reason}` : `HTTP ${status}`
}

/** Whether a delete was refused because the trash bin holds a deleted event of the same name */
export function isTrashConflict(status: number, body: string): boolean {
  return status === 403 && /can'?t be moved into the trash ?bin/i.test(davReason(body) ?? '')
}

/** A deleted event in the trash bin: its path there, and the calendar it was deleted from */
export interface TrashedEvent {
  href: string
  calendarUri: string
  /** Its iCalendar text, as it was when deleted */
  ics: string
}

/** The UIDs in an event's iCalendar text (the series and its changed occurrences share one) */
function uidsIn(ics: string): string[] {
  const unfolded = ics.replace(/\r?\n[ \t]/g, '')
  return [...unfolded.matchAll(/^UID(?:;[^:\r\n]*)?:(.*?)\r?$/gm)].map((m) => m[1].trim())
}

/**
 * The deleted events with this UID in the trash bin (a REPORT on trashbin/objects), deleted from the
 * calendar named `calendarUri` (the last part of its path)
 */
export function trashedWithUid(xml: string, uid: string, calendarUri: string): TrashedEvent[] {
  const out: TrashedEvent[] = []
  for (const response of element('response', xml)) {
    const href = decode(text('href', response))
    const from = decode(text('calendar-uri', response))
    const data = decode(text('calendar-data', response).replace(/^<!\[CDATA\[|\]\]>$/g, ''))
    if (!href || from !== calendarUri || !uidsIn(data).includes(uid)) continue
    out.push({ href, calendarUri: from, ics: data })
  }
  return out
}

/** A calendar's name in its path, as the trash bin names the calendar an event was deleted from */
export const calendarUriOf = (calendarHref: string): string => {
  const last = calendarHref.replace(/\/+$/, '').split('/').pop() ?? ''
  try {
    return decodeURIComponent(last)
  } catch {
    return last
  }
}
