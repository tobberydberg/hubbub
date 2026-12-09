import ICAL from 'ical.js'
import { timeOf, zoneNameOf } from './ics-expand'
import { repairIcs } from './ics-repair'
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

/** Before this, a start is a placeholder (Outlook writes 1601-01-01 into some replies), not a date */
const EARLIEST = Date.UTC(1900, 0, 1)

/** A repeating series is looked through this far at most for its next time */
const MAX_OCCURRENCES = 20_000

/** When an event of a mail's calendar file is */
export interface EventWhen {
  /** ms; for a repeating series, its next (or current) occurrence, or its last once it's over */
  start: number
  end: number
  allDay: boolean
  /** A repeating series (added as the whole series) */
  repeats: boolean
}

/**
 * When an event in a calendar file is, as the calendar it's added to will have it: read from the event
 * itself (never from a time zone's definition, whose rules start in 1601 or 1970), in the zone it names
 * (also as Outlook names them), all day by date, and for a repeating series its next time rather than its
 * first, years back. Null when it has no start, or a placeholder.
 */
export function eventWhen(ics: string, now = Date.now()): EventWhen | null {
  let events: ICAL.Component[]
  try {
    events = new ICAL.Component(ICAL.parse(repairIcs(ics))).getAllSubcomponents('vevent')
  } catch {
    return null
  }
  const master = events.find((v) => !v.hasProperty('recurrence-id')) ?? events[0]
  if (!master) return null
  try {
    const event = new ICAL.Event(master)
    if (!event.startDate) return null
    // Outlook's all-day events are midnight to midnight in its zone, marked so
    const allDayMark = /^true$/i.test(
      String(
        master.getFirstPropertyValue('x-microsoft-cdo-alldayevent') ??
          master.getFirstPropertyValue('x-microsoft-msncalendar-alldayevent') ??
          ''
      )
    )
    // A zone the file names without defining it: ical.js forgets it on the times it works out
    const named = zoneNameOf(event)
    const span = (s: ICAL.Time, e: ICAL.Time | null): EventWhen => {
      const allDay = s.isDate || (allDayMark && s.hour === 0 && s.minute === 0)
      const start = timeOf(s, named)
      const end = e ? timeOf(e, named) : start + (s.isDate ? 86_400_000 : 0)
      return { start, end: Math.max(start, end), allDay, repeats: false }
    }
    const first = span(event.startDate, event.endDate)
    if (!(first.start >= EARLIEST)) return null
    if (!event.isRecurring()) return first
    // The series' changed occurrences sent along, in their place
    for (const changed of events) {
      if (changed === master || !changed.hasProperty('recurrence-id')) continue
      try {
        event.relateException(new ICAL.Event(changed))
      } catch {
        // Another event's
      }
    }
    let last: EventWhen | null = null
    const it = event.iterator()
    for (let i = 0, next = it.next(); next && i < MAX_OCCURRENCES; i++, next = it.next()) {
      const d = event.getOccurrenceDetails(next)
      if (String(d.item.component.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED')
        continue
      last = span(d.startDate, d.endDate)
      if (last.end > now || (last.end === last.start && last.start >= now)) break
    }
    return { ...(last ?? first), repeats: true }
  } catch {
    return null
  }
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
