import { describe, expect, it } from 'vitest'
import type { CalendarEvent } from './caldav'
import { busySourceOf, msBusySourceId, wantedBlocks } from './busy'
import { graphTime, hubbubCopyMarks, isHubbubCopy, type GraphEvent } from './graph-map'
import { eventsToCopy, isBirthdayCalendar, msBusyIntoId, msCopyBody, msStoredCopies } from './ms-busy-into'

const event = (over: Partial<CalendarEvent>): CalendarEvent => ({
  id: over.uid ?? 'x',
  href: '/c/personal/x.ics',
  calendarHref: '/c/personal/',
  uid: 'x',
  title: 'Dentist',
  start: Date.parse('2026-12-14T09:00:00Z'),
  end: Date.parse('2026-12-14T10:00:00Z'),
  allDay: false,
  attendees: [],
  reminders: [],
  ...over
})

describe('busy time into Microsoft 365', () => {
  it('has a source of its own, apart from the other way', () => {
    const id = msBusyIntoId('ms1', 'cal1')
    expect(id).toMatch(/^msin_ms1_[0-9a-f]{10}$/)
    expect(id).not.toBe(msBusySourceId('ms1', 'cal1'))
    const [block] = wantedBlocks(id, [event({})], false)
    expect(busySourceOf(block.uid)).toBe(id)
  })

  it('never copies Hubbub’s own copies, nor a meeting the Microsoft calendar has already', () => {
    const events = [
      event({ uid: 'dentist' }),
      event({ uid: 'hubbub-busy-ms_ms1_0123456789-0011223344556677' }),
      event({ uid: 'hubbub-busy-0a1b2c3d4e5f-0011223344556677' }),
      event({ uid: 'meeting-1' })
    ]
    expect(eventsToCopy(events, new Set(['meeting-1'])).map((e) => e.uid)).toEqual(['dentist'])
  })

  it('makes copies with nothing but the times and the title, marked, unreminded and inviting nobody', () => {
    const [block] = wantedBlocks(msBusyIntoId('ms1', 'cal1'), [event({ location: 'Sveavägen 1' })], false)
    const body = msCopyBody(block, 'Busy', hubbubCopyMarks(block.uid))
    expect(body).toMatchObject({
      subject: 'Busy',
      start: { dateTime: '2026-12-14T09:00:00', timeZone: 'UTC' },
      end: { dateTime: '2026-12-14T10:00:00', timeZone: 'UTC' },
      isAllDay: false,
      showAs: 'busy',
      sensitivity: 'private',
      isReminderOn: false,
      attendees: [],
      responseRequested: false,
      body: { contentType: 'text', content: '' }
    })
    expect(JSON.stringify(body)).not.toMatch(/Dentist|Sveav|location/)
    expect(isHubbubCopy(body as unknown as GraphEvent)).toBe(true)
    // A change sends the times and title only
    expect(Object.keys(msCopyBody(block, 'Busy')).sort()).toEqual(
      ['end', 'isAllDay', 'isReminderOn', 'sensitivity', 'showAs', 'start', 'subject'].sort()
    )
    // Made again after it was removed: Graph mustn't take it for the same POST
    expect(hubbubCopyMarks(block.uid, 1).transactionId).not.toBe(hubbubCopyMarks(block.uid, 2).transactionId)
  })

  it('reads an all-day copy back as the day it was made for', () => {
    const start = new Date(2026, 11, 14).getTime()
    const [block] = wantedBlocks(
      'src',
      [event({ allDay: true, start, end: new Date(2026, 11, 15).getTime() })],
      true
    )
    const body = msCopyBody(block, 'Busy') as { start: { dateTime: string }; end: { dateTime: string } }
    expect(graphTime(body.start, true)).toBe(block.start)
    expect(graphTime(body.end, true)).toBe(block.end)
  })

  it('finds its own copies by their mark, once each, and the UIDs of the calendar’s own events', () => {
    const id = msBusyIntoId('ms1', 'cal1')
    const [a, b] = wantedBlocks(id, [event({ uid: 'a' }), event({ uid: 'b' })], false)
    const copy = (gid: string, uid: string): GraphEvent => ({
      id: gid,
      iCalUId: `exchange-${gid}`,
      subject: 'Busy',
      start: { dateTime: '2026-12-14T09:00:00.0000000', timeZone: 'UTC' },
      end: { dateTime: '2026-12-14T10:00:00.0000000', timeZone: 'UTC' },
      ...hubbubCopyMarks(uid)
    })
    const stored = msStoredCopies(
      [
        copy('g1', a.uid),
        copy('g2', b.uid),
        copy('g3', a.uid),
        copy('g4', 'hubbub-busy-msin_other_0000000000-1'),
        {
          id: 'g5',
          iCalUId: 'meeting-1',
          start: { dateTime: '2026-12-14T09:00:00' },
          end: { dateTime: '2026-12-14T10:00:00' }
        },
        {
          id: 'g6',
          iCalUId: 'cancelled-1',
          isCancelled: true,
          start: { dateTime: '2026-12-14T09:00:00' },
          end: { dateTime: '2026-12-14T10:00:00' }
        }
      ],
      id
    )
    expect(stored.copies.map((c) => [c.href, c.uid, c.start, c.title])).toEqual([
      ['g1', a.uid, Date.parse('2026-12-14T09:00:00Z'), 'Busy'],
      ['g2', b.uid, Date.parse('2026-12-14T09:00:00Z'), 'Busy']
    ])
    expect(stored.extra).toEqual(['g3'])
    expect([...stored.uids]).toEqual(['meeting-1'])
  })
})

describe('isBirthdayCalendar', () => {
  it('knows Nextcloud’s calendar of contacts’ birthdays, and only that one', () => {
    expect(isBirthdayCalendar('/remote.php/dav/calendars/alice/contact_birthdays/')).toBe(true)
    expect(isBirthdayCalendar('/remote.php/dav/calendars/alice/contact_birthdays')).toBe(true)
    expect(isBirthdayCalendar('/remote.php/dav/calendars/alice/personal/')).toBe(false)
    expect(isBirthdayCalendar('/remote.php/dav/calendars/alice/contact_birthdays-old/')).toBe(false)
  })
})
