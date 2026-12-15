import { describe, expect, it } from 'vitest'
import { icsEvents, vcardContacts } from './preview-cards'

const ICS = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'METHOD:REQUEST',
  'BEGIN:VEVENT',
  'UID:one@example.test',
  'DTSTART:20261216T090000Z',
  'DTEND:20261216T100000Z',
  'SUMMARY:Design review',
  'LOCATION:Room 3',
  'ORGANIZER;CN=Bob Test:mailto:bob@example.test',
  'ATTENDEE:mailto:alice@example.test',
  'ATTENDEE:mailto:carol@example.test',
  'RRULE:FREQ=WEEKLY;COUNT=3',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:one@example.test',
  'RECURRENCE-ID:20261223T090000Z',
  'DTSTART:20261223T100000Z',
  'DTEND:20261223T110000Z',
  'SUMMARY:Design review (moved)',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:two@example.test',
  'DTSTART;VALUE=DATE:20261224',
  'SUMMARY:Holiday',
  'ORGANIZER:mailto:dave@example.test',
  'END:VEVENT',
  'END:VCALENDAR'
].join('\r\n')

describe('invitations and contact cards in the viewer', () => {
  it('reads an invitation’s events, each series once', () => {
    const { method, events } = icsEvents(ICS)
    expect(method).toBe('REQUEST')
    expect(events).toHaveLength(2)
    expect(events[0]).toMatchObject({
      title: 'Design review',
      start: Date.UTC(2026, 11, 16, 9),
      end: Date.UTC(2026, 11, 16, 10),
      allDay: false,
      location: 'Room 3',
      organizer: 'Bob Test',
      attendees: 2,
      repeats: true
    })
    expect(events[1]).toMatchObject({
      title: 'Holiday',
      allDay: true,
      organizer: 'dave@example.test',
      attendees: 0
    })
  })

  it('refuses what isn’t a calendar', () => {
    expect(() => icsEvents('BEGIN:VCARD\r\nFN:x\r\nEND:VCARD')).toThrow()
  })

  it('reads the contacts of a card file, one or many', () => {
    const cards = vcardContacts(
      'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Carol Test\r\nN:Test;Carol;;;\r\nORG:Example <Ltd>\r\nEMAIL;TYPE=work:carol@example.test\r\nTEL:+46 70 000\r\nEND:VCARD\r\n' +
        'BEGIN:VCARD\nVERSION:3.0\nFN:Dave Test\nUID:dave-1\nEND:VCARD\n'
    )
    expect(cards.map((c) => c.name)).toEqual(['Carol Test', 'Dave Test'])
    expect(cards[0]).toMatchObject({
      firstName: 'Carol',
      lastName: 'Test',
      organization: 'Example <Ltd>',
      emails: [{ value: 'carol@example.test', type: 'work' }],
      phones: [{ value: '+46 70 000' }]
    })
    expect(cards[0].uid).toBe('card-0')
    expect(cards[1].uid).toBe('dave-1')
    expect(vcardContacts('nothing here')).toEqual([])
  })
})
