import ICAL from 'ical.js'
import { parseContacts, type Contact } from './contacts'
import { timeOf } from './ics-expand'
import { repairIcs } from './ics-repair'

// Invitations (.ics) and contact cards (.vcf) in the file viewer: what's in them, for a card with
// "Add to calendar" or "Add to contacts".

export interface IcsEvent {
  title: string
  /** ms; 0 when it has none */
  start: number
  end: number
  allDay: boolean
  location?: string
  organizer?: string
  /** How many people are invited */
  attendees: number
  /** It repeats */
  repeats: boolean
}

/** The events of a calendar file (each series once), in the order written; throws when it isn't one */
export function icsEvents(text: string): { method?: string; events: IcsEvent[] } {
  const root = new ICAL.Component(ICAL.parse(repairIcs(text)))
  if (root.name !== 'vcalendar') throw new Error('Not a calendar file')
  const events: IcsEvent[] = []
  for (const v of root.getAllSubcomponents('vevent')) {
    if (v.hasProperty('recurrence-id')) continue
    const e = new ICAL.Event(v)
    const organizer = v.getFirstProperty('organizer')
    events.push({
      title: e.summary || '',
      start: e.startDate ? timeOf(e.startDate) : 0,
      end: e.endDate ? timeOf(e.endDate) : 0,
      allDay: !!e.startDate?.isDate,
      location: e.location || undefined,
      organizer:
        (organizer?.getParameter('cn') as string | undefined) ||
        String(organizer?.getFirstValue() ?? '').replace(/^mailto:/i, '') ||
        undefined,
      attendees: v.getAllProperties('attendee').length,
      repeats: v.hasProperty('rrule')
    })
  }
  const method = root.getFirstPropertyValue('method')
  return { method: method ? String(method).toUpperCase() : undefined, events }
}

const escapeXml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** The contacts in a contact file (one card or many), read as Contacts reads an address book's */
export function vcardContacts(text: string): Contact[] {
  const cards = text.replace(/\r\n?/g, '\n').match(/BEGIN:VCARD[\s\S]*?END:VCARD/gi) ?? []
  const xml = cards
    .map(
      (c) =>
        `<d:response><d:href></d:href><card:address-data>${escapeXml(c)}</card:address-data></d:response>`
    )
    .join('')
  return parseContacts(xml, { href: '', name: '', generated: null }).map((c, i) => ({
    ...c,
    uid: c.uid.startsWith('#') ? `card-${i}` : c.uid
  }))
}
