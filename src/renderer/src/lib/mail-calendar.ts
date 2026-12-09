import ICAL from 'ical.js'
import { splitIcs } from './ics-import'
import { sequenceOf } from './invitations'

// The calendar parts of a mail (.ics attachments, text/calendar parts, those in forwarded messages), as
// the events they hold: one card each in the reader, each to add to a calendar.

/** One event of a mail's calendar parts, with the part's method (REQUEST, CANCEL, PUBLISH, …) */
export interface MailCalendarItem {
  method: string
  /** The event (with its changed occurrences and time zones) as a calendar keeps it, without METHOD */
  ics: string
  /** Empty for a part that couldn't be read as a calendar (shown as it is, not added) */
  uid: string
}

/**
 * The events in a mail's calendar parts, in the order they come: a part with several events gives
 * several; the same event twice (Outlook sends an invitation as text and as an attachment) once, as its
 * newest version (by SEQUENCE)
 */
export function calendarItems(parts: { method: string; ics: string }[]): MailCalendarItem[] {
  const out: MailCalendarItem[] = []
  for (const part of parts) {
    let events: { uid: string; ics: string }[]
    try {
      events = splitIcs(part.ics)
    } catch {
      out.push({ method: part.method, ics: part.ics, uid: '' })
      continue
    }
    for (const e of events) {
      const item = { method: part.method, ics: e.ics, uid: e.uid }
      const at = out.findIndex((x) => x.uid === e.uid)
      if (at < 0) out.push(item)
      else if (sequenceOf(e.ics) > sequenceOf(out[at].ics)) out[at] = item
    }
  }
  return out
}

/** What an event is, for telling whether a calendar's copy already says the same */
const WHAT = [
  'summary',
  'dtstart',
  'dtend',
  'duration',
  'location',
  'description',
  'rrule',
  'status',
  'sequence'
]

function eventFacts(ics: string): string | null {
  try {
    const root = new ICAL.Component(ICAL.parse(ics))
    const events = root.getAllSubcomponents('vevent')
    return JSON.stringify(
      events
        .map((v) =>
          [String(v.getFirstPropertyValue('recurrence-id') ?? '')].concat(
            WHAT.map((p) =>
              // No SEQUENCE is 0
              p === 'sequence'
                ? String(Number(v.getFirstPropertyValue(p) ?? 0))
                : String(v.getFirstPropertyValue(p) ?? '')
            )
          )
        )
        .sort()
    )
  } catch {
    return null
  }
}

/** Whether a calendar's copy of an event says the same as the mail's (time, place, title, text, repeats) */
export function sameEvent(stored: string, incoming: string): boolean {
  const a = eventFacts(stored)
  return a !== null && a === eventFacts(incoming)
}
