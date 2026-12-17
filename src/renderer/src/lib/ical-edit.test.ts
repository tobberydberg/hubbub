import ICAL from 'ical.js'
import { describe, expect, it } from 'vitest'
import { parseEvents } from './caldav'
import { presetRule } from './repeat'
import {
  excludeOccurrenceIcs,
  foldDrafts,
  forwardIcs,
  inviteMoreIcs,
  keepUnread,
  localTimeZone,
  optionsOf,
  newEventIcs,
  parseStored,
  repeatOf,
  retimeEventIcs,
  setAnswerIcs,
  unansweredIcs,
  updateEventIcs,
  type EventDraft
} from './ical-edit'

const at = (d: number, h: number, m = 0): number => new Date(2026, 10, d, h, m).getTime()
const draft = (over: Partial<EventDraft> = {}): EventDraft => ({
  title: 'Design review',
  start: at(26, 14),
  end: at(26, 15),
  allDay: false,
  location: '',
  description: '',
  reminder: null,
  repeat: null,
  attendees: [],
  ...over
})
const me = { name: 'Alice Test', email: 'alice@example.test' }

/** As the server would return it: the event in a REPORT response, parsed the way the calendar does */
function read(ics: string) {
  const xml = `<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/x.ics</d:href><d:propstat><d:prop><c:calendar-data>${ics
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')}</c:calendar-data></d:prop></d:propstat></d:response></d:multistatus>`
  return parseEvents(xml, {
    calendarHref: '/c/',
    serverUrl: 'https://cloud.example.com',
    myEmails: [me.email]
  })
}

describe('newEventIcs', () => {
  it('writes times in the user’s time zone and reads back the same', () => {
    const ics = newEventIcs(draft({ reminder: 10, location: 'Room 3' }), 'uid-1', null)
    expect(ics).toContain(`DTSTART;TZID=${localTimeZone()}:20261126T140000`)
    const [event] = read(ics)
    expect(event).toMatchObject({
      title: 'Design review',
      start: at(26, 14),
      end: at(26, 15),
      location: 'Room 3',
      reminders: [10]
    })
    expect(event.organizer).toBeUndefined()
  })

  it('writes all-day events as dates', () => {
    const ics = newEventIcs(draft({ allDay: true, start: at(27, 0), end: at(28, 0) }), 'uid-2', null)
    expect(ics).toContain('DTSTART;VALUE=DATE:20261127')
    expect(read(ics)[0]).toMatchObject({ allDay: true, start: at(27, 0), end: at(28, 0) })
  })

  it('invites people, with the organizer as an attendee who said yes', () => {
    const ics = newEventIcs(
      draft({ attendees: [{ name: 'Bob Test', email: 'bob@example.test' }] }),
      'uid-3',
      me
    )
    const [event] = read(ics)
    expect(event.organizer).toMatchObject({ email: me.email, isMe: true })
    expect(event.attendees.map((a) => [a.email, a.answer])).toEqual([
      [me.email, 'ACCEPTED'],
      ['bob@example.test', 'NEEDS-ACTION']
    ])
  })

  it('writes repeat rules and reads them back', () => {
    const rule = { ...presetRule('weekdays', at(26, 14)), end: 'count' as const, count: 4 }
    const ics = newEventIcs(draft({ repeat: rule }), 'uid-4', null)
    // ical.js orders the parts its own way
    const rrule = ics.split('\r\n').find((l) => l.startsWith('RRULE:')) ?? ''
    expect(rrule.split(/[:;]/).slice(1).sort()).toEqual(['BYDAY=MO,TU,WE,TH,FR', 'COUNT=4', 'FREQ=WEEKLY'])
    expect(repeatOf(parseStored(ics).master)).toMatchObject({ freq: 'WEEKLY', end: 'count', count: 4 })
  })

  it('keeps a rule the dialog can’t show', () => {
    const ics = newEventIcs(draft(), 'uid-4b', null).replace(
      'END:VEVENT',
      'RRULE:FREQ=HOURLY;INTERVAL=6\r\nEND:VEVENT'
    )
    expect(repeatOf(parseStored(ics).master)).toBe('keep')
    expect(updateEventIcs(ics, draft({ repeat: 'keep' }), null)).toContain('RRULE:FREQ=HOURLY;INTERVAL=6')
  })
})

describe('scheduling mark', () => {
  it('editing takes off the mark that kept an imported meeting from inviting everyone', () => {
    const imported = newEventIcs(
      draft({ attendees: [{ name: 'Bob', email: 'bob@example.test' }] }),
      'uid-m1',
      me
    )
      .replace('ORGANIZER;', 'ORGANIZER;SCHEDULE-AGENT=CLIENT;')
      .replace(/ATTENDEE;/g, 'ATTENDEE;SCHEDULE-AGENT=CLIENT;')
    expect(imported).toContain('SCHEDULE-AGENT=CLIENT')
    const edited = updateEventIcs(
      imported,
      draft({ title: 'Changed', attendees: [{ name: 'Bob', email: 'bob@example.test' }] }),
      me
    )
    expect(edited).not.toContain('SCHEDULE-AGENT')
  })
})

describe('invitation options', () => {
  it('writes Outlook’s options only when something is not allowed', () => {
    const open = newEventIcs(draft({ forwarding: true, proposals: true }), 'uid-o1', null)
    expect(open).not.toContain('X-MICROSOFT')
    const closed = newEventIcs(draft({ forwarding: false, proposals: false }), 'uid-o2', null)
    expect(closed).toContain('X-MICROSOFT-DONOTFORWARDMEETING:TRUE')
    expect(closed).toContain('X-MICROSOFT-DISALLOW-COUNTER:TRUE')
    expect(optionsOf(parseStored(closed).master)).toEqual({ forwarding: false, proposals: false })
  })

  it('keeps what is stored unless the draft says otherwise', () => {
    const closed = newEventIcs(draft({ forwarding: false }), 'uid-o3', null)
    const kept = updateEventIcs(closed, draft({ title: 'Renamed' }), null)
    expect(optionsOf(parseStored(kept).master).forwarding).toBe(false)
    const reopened = updateEventIcs(closed, draft({ forwarding: true }), null)
    expect(optionsOf(parseStored(reopened).master).forwarding).toBe(true)
  })
})

describe('when shared (CLASS)', () => {
  it('writes CLASS only when people the calendar is shared with don’t see everything', () => {
    expect(newEventIcs(draft({ privacy: 'public' }), 'uid-p1', null)).not.toContain('CLASS')
    expect(newEventIcs(draft(), 'uid-p2', null)).not.toContain('CLASS')
    const busy = newEventIcs(draft({ privacy: 'busy' }), 'uid-p3', null)
    expect(busy).toContain('CLASS:CONFIDENTIAL')
    expect(read(busy)[0].privacy).toBe('busy')
    const hidden = newEventIcs(draft({ privacy: 'hidden' }), 'uid-p4', null)
    expect(hidden).toContain('CLASS:PRIVATE')
    expect(read(hidden)[0].privacy).toBe('hidden')
    expect(read(newEventIcs(draft(), 'uid-p5', null))[0].privacy).toBeUndefined()
  })

  it('keeps the stored CLASS unless the choice changes', () => {
    const busy = newEventIcs(draft({ privacy: 'busy' }), 'uid-p6', null)
    expect(updateEventIcs(busy, draft({ title: 'Renamed' }), null)).toContain('CLASS:CONFIDENTIAL')
    expect(updateEventIcs(busy, draft({ privacy: 'busy' }), null)).toContain('CLASS:CONFIDENTIAL')
    expect(updateEventIcs(busy, draft({ privacy: 'hidden' }), null)).toContain('CLASS:PRIVATE')
    expect(updateEventIcs(busy, draft({ privacy: 'public' }), null)).not.toContain('CLASS')
    // Written by another app: PUBLIC stays as it is, and an unknown class is private, as Nextcloud has it
    const other = newEventIcs(draft(), 'uid-p7', null).replace('END:VEVENT', 'CLASS:PUBLIC\r\nEND:VEVENT')
    expect(updateEventIcs(other, draft({ privacy: 'public' }), null)).toContain('CLASS:PUBLIC')
    const odd = newEventIcs(draft(), 'uid-p8', null).replace('END:VEVENT', 'CLASS:X-SECRET\r\nEND:VEVENT')
    expect(read(odd)[0].privacy).toBe('hidden')
    expect(updateEventIcs(odd, draft({ privacy: 'hidden' }), null)).toContain('CLASS:X-SECRET')
  })

  it('makes occurrences changed on their own as private as the series', () => {
    const series = newEventIcs(draft({ repeat: presetRule('weekly', at(26, 14)) }), 'uid-p9', null)
    const moved = series.replace(
      'END:VCALENDAR',
      'BEGIN:VEVENT\r\nUID:uid-p9\r\nRECURRENCE-ID:20261203T130000Z\r\nDTSTART:20261203T150000Z\r\nDTEND:20261203T160000Z\r\nSUMMARY:Moved\r\nEND:VEVENT\r\nEND:VCALENDAR'
    )
    const out = updateEventIcs(moved, draft({ repeat: 'keep', privacy: 'hidden' }), null, at(26, 14))
    expect(out.match(/CLASS:PRIVATE/g)).toHaveLength(2)
  })

  it('folds a later choice over an earlier one waiting to be sent', () => {
    expect(foldDrafts(draft({ privacy: 'busy' }), draft()).privacy).toBe('busy')
    expect(foldDrafts(draft({ privacy: 'busy' }), draft({ privacy: 'public' })).privacy).toBe('public')
  })
})

describe('the place on the map (GEO)', () => {
  it('writes the position picked, reads it back, and keeps or removes it as the draft says', () => {
    const ics = newEventIcs(
      draft({ location: 'Kungsgatan 12', geo: { lat: 57.70551234567, lon: 11.9668 } }),
      'uid-g1',
      null
    )
    expect(ics).toContain('GEO:57.705512;11.9668')
    expect(read(ics)[0].geo).toEqual({ lat: 57.705512, lon: 11.9668 })
    expect(updateEventIcs(ics, draft({ title: 'Renamed' }), null)).toContain('GEO:57.705512;11.9668')
    expect(updateEventIcs(ics, draft({ location: 'Elsewhere', geo: null }), null)).not.toContain('GEO')
    expect(read(newEventIcs(draft(), 'uid-g2', null))[0].geo).toBeUndefined()
  })

  it('leaves out a position that isn’t one', () => {
    const odd = newEventIcs(draft(), 'uid-g3', null).replace('END:VEVENT', 'GEO:123;456\r\nEND:VEVENT')
    expect(read(odd)[0].geo).toBeUndefined()
  })
})

describe('updateEventIcs', () => {
  it('keeps the answers of people already invited and bumps the sequence', () => {
    const bob = { name: 'Bob Test', email: 'bob@example.test' }
    let ics = newEventIcs(draft({ attendees: [bob] }), 'uid-5', me)
    ics = ics.replace('PARTSTAT=NEEDS-ACTION', 'PARTSTAT=ACCEPTED')
    const carol = { name: 'Carol Test', email: 'carol@example.test' }
    const updated = updateEventIcs(ics, draft({ title: 'Design review v2', attendees: [bob, carol] }), me)
    const [event] = read(updated)
    expect(event.title).toBe('Design review v2')
    expect(event.attendees.map((a) => [a.email, a.answer])).toEqual([
      [me.email, 'ACCEPTED'],
      ['bob@example.test', 'ACCEPTED'],
      ['carol@example.test', 'NEEDS-ACTION']
    ])
    expect(parseStored(updated).master.getFirstPropertyValue('sequence')).toBe(1)
  })

  it('asks the invitees to answer again when the meeting moves to another time', () => {
    const bob = { name: 'Bob Test', email: 'bob@example.test' }
    const ics = newEventIcs(draft({ attendees: [bob] }), 'uid-5b', me).replace(
      'PARTSTAT=NEEDS-ACTION',
      'PARTSTAT=TENTATIVE'
    )
    const updated = updateEventIcs(ics, draft({ start: at(26, 15), end: at(26, 16), attendees: [bob] }), me)
    expect(read(updated)[0].attendees.map((a) => a.answer)).toEqual(['ACCEPTED', 'NEEDS-ACTION'])
  })

  it('keeps things Hubbub doesn’t edit', () => {
    const ics = newEventIcs(draft(), 'uid-6', null).replace('END:VEVENT', 'X-OTHER-APP:keep me\r\nEND:VEVENT')
    expect(updateEventIcs(ics, draft({ title: 'New' }), null)).toContain('X-OTHER-APP:keep me')
  })

  it('moves a repeating series by as much as the edited occurrence moved', () => {
    const ics = newEventIcs(
      draft({ start: at(2, 9), end: at(2, 10), repeat: presetRule('weekly', at(2, 9)) }),
      'uid-7',
      null
    )
    // The occurrence on the 23rd moved an hour later
    const updated = updateEventIcs(
      ics,
      draft({ start: at(23, 10), end: at(23, 11), repeat: 'keep' }),
      null,
      at(23, 9)
    )
    const start = new ICAL.Event(parseStored(updated).master).startDate
    expect([start.day, start.hour]).toEqual([2, 10])
  })
})

describe('retimeEventIcs', () => {
  it('moves an event and keeps its details and invitees, who are asked to answer again', () => {
    const bob = { name: 'Bob Test', email: 'bob@example.test' }
    const ics = newEventIcs(draft({ attendees: [bob], location: 'Room 1' }), 'uid-r', me)
      .replace('PARTSTAT=NEEDS-ACTION', 'PARTSTAT=ACCEPTED')
      .replace('END:VEVENT', 'DURATION:PT1H\r\nX-OTHER-APP:keep me\r\nEND:VEVENT')
      .replace(/DTEND[^\r\n]*\r\n/, '')
    const moved = retimeEventIcs(ics, at(27, 9, 30), at(27, 11), false)
    const [event] = read(moved)
    expect([event.start, event.end]).toEqual([at(27, 9, 30), at(27, 11)])
    expect(event.location).toBe('Room 1')
    expect(event.attendees.find((a) => a.email === bob.email)?.answer).toBe('NEEDS-ACTION')
    expect(event.attendees.find((a) => a.email === me.email)?.answer).toBe('ACCEPTED')
    expect(moved.replace(/\r\n /g, '')).toMatch(/RSVP=TRUE[^\r\n]*bob@example\.test/)
    expect(moved).toContain('X-OTHER-APP:keep me')
    expect(moved).not.toContain('DURATION')
    expect(parseStored(moved).master.getFirstPropertyValue('sequence')).toBe(1)
  })

  it('leaves the answers of a room, and of everyone when the time stays', () => {
    const room = { name: 'Room 1', email: 'room1@example.test', room: true }
    const bob = { name: 'Bob Test', email: 'bob@example.test' }
    const ics = newEventIcs(draft({ attendees: [bob, room] }), 'uid-q', me).replace(
      /PARTSTAT=NEEDS-ACTION/g,
      'PARTSTAT=ACCEPTED'
    )
    const answers = (out: string) => read(out)[0].attendees.map((a) => a.answer)
    expect(answers(retimeEventIcs(ics, at(26, 14), at(26, 15), false))).toEqual([
      'ACCEPTED',
      'ACCEPTED',
      'ACCEPTED'
    ])
    expect(answers(retimeEventIcs(ics, at(26, 16), at(26, 17), false))).toEqual([
      'ACCEPTED',
      'NEEDS-ACTION',
      'ACCEPTED'
    ])
  })

  it('moves an all-day event to other days', () => {
    const ics = newEventIcs(draft({ allDay: true, start: at(26, 0), end: at(27, 0) }), 'uid-a', null)
    const [event] = read(retimeEventIcs(ics, at(30, 0), at(31, 0), true))
    expect([event.allDay, event.start, event.end]).toEqual([true, at(30, 0), at(31, 0)])
  })
})

describe('answers and occurrences', () => {
  const invite = newEventIcs(
    draft({ attendees: [{ name: 'Alice Test', email: 'Alice@Example.test' }] }),
    'uid-8',
    { name: 'Bob Test', email: 'bob@example.test' }
  )

  it('sets the user’s own answer', () => {
    const [event] = read(setAnswerIcs(invite, [me.email], 'TENTATIVE'))
    expect(event.myAnswer).toBe('TENTATIVE')
  })

  it('refuses to answer for someone not invited', () => {
    expect(() => setAnswerIcs(invite, ['carol@example.test'], 'ACCEPTED')).toThrow()
  })

  describe('one occurrence of a series', () => {
    const series = newEventIcs(
      draft({
        start: at(2, 9),
        end: at(2, 10),
        repeat: presetRule('weekly', at(2, 9)),
        attendees: [{ name: 'Alice Test', email: 'alice@example.test' }]
      }),
      'uid-10',
      { name: 'Bob Test', email: 'bob@example.test' }
    )
    const occurrence = ICAL.Time.fromJSDate(new Date(at(9, 9)), true).toString()
    const answers = (ics: string) =>
      parseStored(ics)
        .calendar.getAllSubcomponents('vevent')
        .map((v) => ({
          rid: v.getFirstProperty('recurrence-id')?.toICALString() ?? null,
          start: v.getFirstProperty('dtstart')?.toICALString(),
          partstat: v
            .getAllProperties('attendee')
            .find((a) => String(a.getFirstValue()).includes('alice'))
            ?.getParameter('partstat')
        }))

    it('answers only that one, as an exception written in the series’ zone', () => {
      const out = answers(setAnswerIcs(series, [me.email], 'DECLINED', occurrence))
      const tz = localTimeZone()
      expect(out).toEqual([
        { rid: null, start: `DTSTART;TZID=${tz}:20261102T090000`, partstat: 'NEEDS-ACTION' },
        {
          rid: `RECURRENCE-ID;TZID=${tz}:20261109T090000`,
          start: `DTSTART;TZID=${tz}:20261109T090000`,
          partstat: 'DECLINED'
        }
      ])
    })

    it('changes an exception that is already there instead of adding one', () => {
      const once = setAnswerIcs(series, [me.email], 'DECLINED', occurrence)
      const out = answers(setAnswerIcs(once, [me.email], 'ACCEPTED', occurrence))
      expect(out.map((o) => o.partstat)).toEqual(['NEEDS-ACTION', 'ACCEPTED'])
    })

    it('takes back the answer of a changed occurrence on its own, or of all when the series moved', () => {
      const once = setAnswerIcs(
        setAnswerIcs(series, [me.email], 'ACCEPTED'),
        [me.email],
        'DECLINED',
        occurrence
      )
      expect(answers(unansweredIcs(once, [me.email], [occurrence])).map((o) => o.partstat)).toEqual([
        'ACCEPTED',
        'NEEDS-ACTION'
      ])
      const other = ICAL.Time.fromJSDate(new Date(at(16, 9)), true).toString()
      expect(answers(unansweredIcs(once, [me.email], [other])).map((o) => o.partstat)).toEqual([
        'NEEDS-ACTION',
        'NEEDS-ACTION'
      ])
      expect(read(unansweredIcs(invite, [me.email], ['']))[0].myAnswer).toBe('NEEDS-ACTION')
    })

    it('answers every occurrence, exceptions too, without one', () => {
      const once = setAnswerIcs(series, [me.email], 'DECLINED', occurrence)
      const out = answers(setAnswerIcs(once, [me.email], 'ACCEPTED'))
      expect(out.map((o) => o.partstat)).toEqual(['ACCEPTED', 'ACCEPTED'])
    })

    it('uses the time zone the invitation defines (Outlook’s names)', () => {
      const ics = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'BEGIN:VTIMEZONE',
        'TZID:W. Europe Standard Time',
        'BEGIN:STANDARD',
        'DTSTART:16010101T030000',
        'TZOFFSETFROM:+0200',
        'TZOFFSETTO:+0100',
        'RRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=10',
        'END:STANDARD',
        'BEGIN:DAYLIGHT',
        'DTSTART:16010101T020000',
        'TZOFFSETFROM:+0100',
        'TZOFFSETTO:+0200',
        'RRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=3',
        'END:DAYLIGHT',
        'END:VTIMEZONE',
        'BEGIN:VEVENT',
        'UID:teams-1',
        'DTSTART;TZID=W. Europe Standard Time:20261102T090000',
        'DTEND;TZID=W. Europe Standard Time:20261102T093000',
        'RRULE:FREQ=WEEKLY',
        'SUMMARY:Standup',
        'ORGANIZER:mailto:boss@corp.example',
        'ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:alice@example.test',
        'END:VEVENT',
        'END:VCALENDAR'
      ].join('\r\n')
      const out = answers(setAnswerIcs(ics, [me.email], 'TENTATIVE', '2026-11-09T08:00:00Z'))
      expect(out[1]).toEqual({
        rid: 'RECURRENCE-ID;TZID=W. Europe Standard Time:20261109T090000',
        start: 'DTSTART;TZID=W. Europe Standard Time:20261109T090000',
        partstat: 'TENTATIVE'
      })
    })
  })

  it('leaves out one occurrence', () => {
    const ics = newEventIcs(
      draft({ start: at(2, 9), end: at(2, 10), repeat: presetRule('weekly', at(2, 9)) }),
      'uid-9',
      null
    )
    const out = excludeOccurrenceIcs(ics, ICAL.Time.fromJSDate(new Date(at(9, 9)), true).toString())
    expect(parseStored(out).master.getAllProperties('exdate')).toHaveLength(1)
    expect(parseStored(out).master.getFirstPropertyValue('sequence')).toBe(1)
  })

  it('keeps the organizer’s version when one occurrence leaves someone else’s meeting', () => {
    const ics = newEventIcs(
      draft({ start: at(2, 9), end: at(2, 10), repeat: presetRule('weekly', at(2, 9)) }),
      'uid-10',
      null
    )
    const id = ICAL.Time.fromJSDate(new Date(at(9, 9)), true).toString()
    const out = parseStored(excludeOccurrenceIcs(ics, id, false)).master
    expect(out.getAllProperties('exdate')).toHaveLength(1)
    expect(Number(out.getFirstPropertyValue('sequence') ?? 0)).toBe(0)
  })
})

describe('forwarding', () => {
  const invited = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Other//EN',
    'BEGIN:VEVENT',
    'UID:fwd-1',
    'DTSTAMP:20261120T090000Z',
    'DTSTART:20261126T130000Z',
    'DTEND:20261126T140000Z',
    'RRULE:FREQ=WEEKLY;COUNT=3',
    'SUMMARY:Planning',
    'ORGANIZER;CN=Bob;SCHEDULE-AGENT=CLIENT:mailto:bob@example.test',
    'ATTENDEE;CN=Alice Test;PARTSTAT=ACCEPTED:mailto:alice@example.test',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'TRIGGER:-PT10M',
    'END:VALARM',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:fwd-1',
    'DTSTAMP:20261120T090000Z',
    'RECURRENCE-ID:20261203T130000Z',
    'DTSTART:20261203T140000Z',
    'DTEND:20261203T150000Z',
    'SUMMARY:Planning',
    'ORGANIZER;CN=Bob:mailto:bob@example.test',
    'ATTENDEE;CN=Alice Test;PARTSTAT=ACCEPTED:mailto:alice@example.test',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n')
  const carol = { name: 'Carol', email: 'Carol@example.test' }

  it('forwards someone else’s meeting as a request with the new invitee, without your reminders', () => {
    const ics = forwardIcs(invited, [carol])
    const cal = new ICAL.Component(ICAL.parse(ics))
    expect(cal.getFirstPropertyValue('method')).toBe('REQUEST')
    const vevents = cal.getAllSubcomponents('vevent')
    expect(vevents).toHaveLength(2)
    for (const v of vevents) {
      const carols = v.getAllProperties('attendee').filter((a) => /carol@/i.test(String(a.getFirstValue())))
      expect(carols).toHaveLength(1)
      expect(carols[0].getParameter('partstat')).toBe('NEEDS-ACTION')
      expect(carols[0].getParameter('rsvp')).toBe('TRUE')
      expect(v.getAllSubcomponents('valarm')).toHaveLength(0)
      expect(v.getFirstProperty('organizer')?.getParameter('schedule-agent')).toBeUndefined()
    }
    // Forwarding again to someone already invited doesn't add them twice
    const again = new ICAL.Component(ICAL.parse(forwardIcs(ics, [{ name: '', email: 'carol@example.test' }])))
    expect(again.getFirstSubcomponent('vevent')!.getAllProperties('attendee')).toHaveLength(2)
  })

  it('invites more people to your own meeting, keeping the answers', () => {
    const ics = inviteMoreIcs(invited, [carol])
    const [event] = read(ics)
    expect(event.attendees.map((a) => [a.email, a.answer])).toEqual([
      ['alice@example.test', 'ACCEPTED'],
      ['carol@example.test', 'NEEDS-ACTION']
    ])
    expect(ics).not.toContain('METHOD')
  })

  it('reads whether the organizer lets invitees forward', () => {
    expect(read(invited)[0].noForward).toBeUndefined()
    const [event] = read(
      invited.replace('SUMMARY:Planning', 'SUMMARY:Planning\r\nX-MICROSOFT-DONOTFORWARDMEETING:TRUE')
    )
    expect(event.noForward).toBe(true)
  })
})

describe('editing an event whose stored form couldn’t be read (offline)', () => {
  // A weekly series with a day left out, a file and Outlook's options, as the server has it
  const stored = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Test//Test//EN',
    'BEGIN:VEVENT',
    'UID:kept-1',
    'DTSTAMP:20261101T000000Z',
    'SUMMARY:Design review',
    `DTSTART;TZID=${localTimeZone()}:20261105T140000`,
    `DTEND;TZID=${localTimeZone()}:20261105T150000`,
    'RRULE:FREQ=WEEKLY;BYDAY=TH',
    `EXDATE;TZID=${localTimeZone()}:20261112T140000`,
    'ATTACH;FMTTYPE=application/pdf;FILENAME=plan.pdf;X-NC-FILE-ID=42:https://cloud.example.com/f/42',
    'X-MICROSOFT-DONOTFORWARDMEETING:TRUE',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n')
  // What the dialog has without the stored event: no rule, nothing attached, both options allowed
  const blind = draft({
    title: 'Design review, renamed',
    start: at(26, 14),
    end: at(26, 15),
    repeat: null,
    attachments: [],
    forwarding: true,
    proposals: true
  })

  it('keeps the series, its left-out days, attachments and options', () => {
    const out = updateEventIcs(stored, keepUnread(blind), null, at(26, 14))
    expect(out).toContain('SUMMARY:Design review\\, renamed')
    expect(out).toContain('RRULE:FREQ=WEEKLY;BYDAY=TH')
    expect(out).toContain('EXDATE;')
    expect(out).toContain('FILENAME=plan.pdf')
    expect(out).toContain('X-MICROSOFT-DONOTFORWARDMEETING:TRUE')
    expect(out).toContain(`DTSTART;TZID=${localTimeZone()}:20261105T140000`)
  })

  it('would lose them saved as the dialog has it, which is why it isn’t', () => {
    const out = updateEventIcs(stored, blind, null, at(26, 14))
    expect(out).not.toContain('RRULE')
    expect(out).not.toContain('plan.pdf')
  })

  it('leaves an earlier waiting change’s rule, files and options when folded into it', () => {
    const rule = presetRule('daily', at(26, 14))
    const files = [{ name: 'a.pdf', url: 'https://cloud.example.com/f/1' }]
    const earlier = draft({ repeat: rule, attachments: files, forwarding: false, proposals: true })
    const folded = foldDrafts(earlier, keepUnread({ ...blind, title: 'Later' }))
    expect(folded).toMatchObject({ title: 'Later', repeat: rule, attachments: files, forwarding: false })
    // A later change made with the stored event at hand says it all itself
    expect(foldDrafts(earlier, blind)).toMatchObject({ repeat: null, attachments: [], forwarding: true })
  })
})
