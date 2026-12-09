import ICAL from 'ical.js'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@renderer/i18n', () => ({ t: (k: string) => k }))
const { calendarItems, eventWhen } = await import('./mail-calendar')
const { repairIcs } = await import('./ics-repair')
const { invitationGlance, parseMailInvitation } = await import('./invitations')
const { timeOf } = await import('./ics-expand')
const { ianaZone } = await import('./windows-zones')

// Calendar files from mail, shaped like those Outlook/Exchange, Teams, Google, Thunderbird and Apple send.
// What the card shows has to be when the event is: never the start of a time zone's rules (1601, 1970), and
// for a repeating series its next time rather than its first, years back.

/** Wednesday 9 Dec 2026, noon UTC: "now" in these tests */
const NOW = Date.UTC(2026, 11, 9, 12, 0)

const crlf = (lines: string[]): string => lines.join('\r\n') + '\r\n'

const WINDOWS_ZONE = [
  'BEGIN:VTIMEZONE',
  'TZID:W. Europe Standard Time',
  'BEGIN:STANDARD',
  'DTSTART:16010101T030000',
  'TZOFFSETFROM:+0200',
  'TZOFFSETTO:+0100',
  'RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=10',
  'END:STANDARD',
  'BEGIN:DAYLIGHT',
  'DTSTART:16010101T020000',
  'TZOFFSETFROM:+0100',
  'TZOFFSETTO:+0200',
  'RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=3',
  'END:DAYLIGHT',
  'END:VTIMEZONE'
]

/** As Exchange / Outlook / Teams send an invitation */
const exchange = (event: string[], zone = WINDOWS_ZONE): string =>
  crlf([
    'BEGIN:VCALENDAR',
    'METHOD:REQUEST',
    'PRODID:Microsoft Exchange Server 2010',
    'VERSION:2.0',
    ...zone,
    'BEGIN:VEVENT',
    'ORGANIZER;CN=Erik Example:mailto:erik@partner.example',
    'ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE;CN=Alice:mailto:alice@example.test',
    'UID:040000008200E00074C5B7101A82E00800000000A0B1C2D3',
    'SUMMARY;LANGUAGE=en-US:Planning',
    'X-MICROSOFT-CDO-BUSYSTATUS:TENTATIVE',
    'X-MICROSOFT-CDO-IMPORTANCE:1',
    'X-MICROSOFT-CDO-INSTTYPE:0',
    'X-MICROSOFT-SKYPETEAMSMEETINGURL:https://teams.example/l/meetup-join/abc',
    'SEQUENCE:0',
    'DTSTAMP:20261201T080000Z',
    ...event,
    'END:VEVENT',
    'END:VCALENDAR'
  ])

/** As Google Calendar sends one: zones whose rules start in 1970 */
const google = (event: string[]): string =>
  crlf([
    'BEGIN:VCALENDAR',
    'PRODID:-//Google Inc//Google Calendar 70.9054//EN',
    'VERSION:2.0',
    'CALSCALE:GREGORIAN',
    'METHOD:REQUEST',
    'BEGIN:VTIMEZONE',
    'TZID:Europe/Stockholm',
    'X-LIC-LOCATION:Europe/Stockholm',
    'BEGIN:DAYLIGHT',
    'TZOFFSETFROM:+0100',
    'TZOFFSETTO:+0200',
    'TZNAME:CEST',
    'DTSTART:19700329T020000',
    'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
    'END:DAYLIGHT',
    'BEGIN:STANDARD',
    'TZOFFSETFROM:+0200',
    'TZOFFSETTO:+0100',
    'TZNAME:CET',
    'DTSTART:19701025T030000',
    'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
    'END:STANDARD',
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    'ORGANIZER;CN=bob@example.test:mailto:bob@example.test',
    'UID:7kukuqrfedlm2f9t0vr42q0s8g@google.com',
    'SUMMARY:Lunch',
    'DTSTAMP:20261201T080000Z',
    ...event,
    'END:VEVENT',
    'END:VCALENDAR'
  ])

/** A plain file with one event and no zones */
const plain = (event: string[]): string =>
  crlf([
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Example//EN',
    'BEGIN:VEVENT',
    'UID:plain-1',
    'SUMMARY:Thing',
    'DTSTAMP:20261201T080000Z',
    ...event,
    'END:VEVENT',
    'END:VCALENDAR'
  ])

describe('eventWhen: the event’s own time, never a time zone’s', () => {
  it('Exchange: a zone named the Windows way, whose rules start in 1601', () => {
    const ics = exchange([
      'DTSTART;TZID=W. Europe Standard Time:20261215T100000',
      'DTEND;TZID=W. Europe Standard Time:20261215T110000'
    ])
    // 10:00 in Berlin in winter is 09:00 UTC
    expect(eventWhen(ics, NOW)).toEqual({
      start: Date.UTC(2026, 11, 15, 9),
      end: Date.UTC(2026, 11, 15, 10),
      allDay: false,
      repeats: false
    })
  })

  it('Exchange in summer time', () => {
    const ics = exchange([
      'DTSTART;TZID=W. Europe Standard Time:20270615T100000',
      'DTEND;TZID=W. Europe Standard Time:20270615T110000'
    ])
    expect(eventWhen(ics, NOW)?.start).toBe(Date.UTC(2027, 5, 15, 8))
  })

  it('Google: zones whose rules start in 1970', () => {
    const ics = google([
      'DTSTART;TZID=Europe/Stockholm:20261216T140000',
      'DTEND;TZID=Europe/Stockholm:20261216T150000'
    ])
    expect(eventWhen(ics, NOW)?.start).toBe(Date.UTC(2026, 11, 16, 13))
  })

  it('a Windows zone the file doesn’t define, and an old Outlook display name', () => {
    const ce = exchange(['DTSTART;TZID=Central Europe Standard Time:20261215T100000', 'DURATION:PT30M'], [])
    expect(eventWhen(ce, NOW)).toMatchObject({
      start: Date.UTC(2026, 11, 15, 9),
      end: Date.UTC(2026, 11, 15, 9, 30)
    })
    const old = exchange(
      [
        'DTSTART;TZID="(UTC+01:00) Amsterdam, Berlin, Bern, Rome, Stockholm, Vienna":20270615T100000',
        'DTEND;TZID="(UTC+01:00) Amsterdam, Berlin, Bern, Rome, Stockholm, Vienna":20270615T110000'
      ],
      []
    )
    expect(eventWhen(old, NOW)?.start).toBe(Date.UTC(2027, 5, 15, 8))
    const east = exchange(['DTSTART;TZID=Eastern Standard Time:20261215T100000'], [])
    expect(eventWhen(east, NOW)?.start).toBe(Date.UTC(2026, 11, 15, 15))
  })

  it('UTC, floating and all-day times', () => {
    expect(eventWhen(plain(['DTSTART:20261215T100000Z', 'DTEND:20261215T110000Z']), NOW)?.start).toBe(
      Date.UTC(2026, 11, 15, 10)
    )
    // Floating: the same wall clock time wherever you are
    expect(eventWhen(plain(['DTSTART:20261215T100000']), NOW)?.start).toBe(
      new Date(2026, 11, 15, 10).getTime()
    )
    expect(eventWhen(plain(['DTSTART;VALUE=DATE:20261224', 'DTEND;VALUE=DATE:20261225']), NOW)).toEqual({
      start: new Date(2026, 11, 24).getTime(),
      end: new Date(2026, 11, 25).getTime(),
      allDay: true,
      repeats: false
    })
  })

  it('Outlook’s all-day events: midnight to midnight, marked', () => {
    const ics = exchange([
      'DTSTART;TZID=W. Europe Standard Time:20261224T000000',
      'DTEND;TZID=W. Europe Standard Time:20261225T000000',
      'X-MICROSOFT-CDO-ALLDAYEVENT:TRUE'
    ])
    expect(eventWhen(ics, NOW)).toMatchObject({ allDay: true, start: Date.UTC(2026, 11, 23, 23) })
  })

  it('folded lines', () => {
    const ics = exchange(['DTSTART;TZID=W. Europe Stand\r\n ard Time:20261215T1\r\n 00000'])
    expect(eventWhen(ics, NOW)?.start).toBe(Date.UTC(2026, 11, 15, 9))
  })

  it('dates written in other ways', () => {
    expect(eventWhen(plain(['DTSTART:2026-12-15T10:00:00Z']), NOW)?.start).toBe(Date.UTC(2026, 11, 15, 10))
    expect(eventWhen(plain(['DTSTART:2026-12-15T10:00:00+01:00']), NOW)?.start).toBe(
      Date.UTC(2026, 11, 15, 9)
    )
    expect(eventWhen(plain(['DTSTART:20261215T1000Z']), NOW)?.start).toBe(Date.UTC(2026, 11, 15, 10))
    expect(eventWhen(plain(['DTSTART:20261224']), NOW)).toMatchObject({
      start: new Date(2026, 11, 24).getTime(),
      allDay: true
    })
  })

  it('no date for Outlook’s 1601 placeholder, a missing start or a broken file', () => {
    expect(eventWhen(exchange(['DTSTART;TZID=W. Europe Standard Time:16010101T000000']), NOW)).toBeNull()
    expect(eventWhen(plain([]), NOW)).toBeNull()
    expect(eventWhen('nonsense', NOW)).toBeNull()
    expect(eventWhen(crlf(['BEGIN:VCALENDAR', 'END:VCALENDAR']), NOW)).toBeNull()
  })

  it('a changed occurrence sent alone (RECURRENCE-ID): that occurrence', () => {
    const ics = exchange([
      'RECURRENCE-ID;TZID=W. Europe Standard Time:20261214T100000',
      'DTSTART;TZID=W. Europe Standard Time:20261214T130000',
      'DTEND;TZID=W. Europe Standard Time:20261214T140000'
    ])
    expect(eventWhen(ics, NOW)).toMatchObject({ start: Date.UTC(2026, 11, 14, 12), repeats: false })
  })
})

describe('eventWhen: a repeating series', () => {
  // Every Monday at 10 in Berlin since September 2021: five years back
  const weekly = (extra: string[] = []): string =>
    exchange([
      'RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=MO;WKST=MO',
      'DTSTART;TZID=W. Europe Standard Time:20210913T100000',
      'DTEND;TZID=W. Europe Standard Time:20210913T110000',
      ...extra
    ])

  it('its next time, not its first five years back', () => {
    expect(eventWhen(weekly(), NOW)).toEqual({
      start: Date.UTC(2026, 11, 14, 9),
      end: Date.UTC(2026, 11, 14, 10),
      allDay: false,
      repeats: true
    })
  })

  it('the one on now, while it is on', () => {
    expect(eventWhen(weekly(), Date.UTC(2026, 11, 14, 9, 30))?.start).toBe(Date.UTC(2026, 11, 14, 9))
  })

  it('without the dates skipped (EXDATE), and with a changed occurrence in its place', () => {
    const skipped = weekly(['EXDATE;TZID=W. Europe Standard Time:20261214T100000'])
    expect(eventWhen(skipped, NOW)?.start).toBe(Date.UTC(2026, 11, 21, 9))
    const moved = weekly().replace(
      'END:VEVENT',
      [
        'END:VEVENT',
        'BEGIN:VEVENT',
        'UID:040000008200E00074C5B7101A82E00800000000A0B1C2D3',
        'RECURRENCE-ID;TZID=W. Europe Standard Time:20261214T100000',
        'DTSTART;TZID=W. Europe Standard Time:20261215T150000',
        'DTEND;TZID=W. Europe Standard Time:20261215T160000',
        'SUMMARY:Planning (moved)',
        'END:VEVENT'
      ].join('\r\n')
    )
    expect(eventWhen(moved, NOW)?.start).toBe(Date.UTC(2026, 11, 15, 14))
  })

  it('in a zone the file only names: each occurrence in that zone, not in this computer’s', () => {
    const named = weekly().replace(/BEGIN:VTIMEZONE[\s\S]*END:VTIMEZONE\r\n/, '')
    expect(named).not.toContain('VTIMEZONE')
    expect(eventWhen(named, NOW)).toMatchObject({
      start: Date.UTC(2026, 11, 14, 9),
      end: Date.UTC(2026, 11, 14, 10)
    })
  })

  it('a series that is over: its last time', () => {
    const over = exchange([
      'RRULE:FREQ=DAILY;COUNT=3',
      'DTSTART;TZID=W. Europe Standard Time:20210913T100000',
      'DTEND;TZID=W. Europe Standard Time:20210913T110000'
    ])
    expect(eventWhen(over, NOW)).toMatchObject({ start: Date.UTC(2021, 8, 15, 8), repeats: true })
  })

  it('Google’s yearly all-day event', () => {
    const ics = google(['DTSTART;VALUE=DATE:20200105', 'DTEND;VALUE=DATE:20200106', 'RRULE:FREQ=YEARLY'])
    expect(eventWhen(ics, NOW)).toMatchObject({
      start: new Date(2027, 0, 5).getTime(),
      allDay: true,
      repeats: true
    })
  })

  it('is added as the whole series, as the file has it', () => {
    const [item] = calendarItems([{ method: 'REQUEST', ics: weekly() }])
    expect(item.ics).toContain('RRULE:FREQ=WEEKLY')
    expect(item.ics).toContain('DTSTART;TZID=W. Europe Standard Time:20210913T100000')
    expect(item.ics).toContain('BEGIN:VTIMEZONE')
    expect(item.ics).not.toContain('METHOD')
  })
})

describe('several events in one file', () => {
  it('each with its own time', () => {
    const ics = crlf([
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Example//EN',
      ...WINDOWS_ZONE,
      'BEGIN:VEVENT',
      'UID:one',
      'DTSTART;TZID=W. Europe Standard Time:20261215T100000',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:two',
      'DTSTART:20261216T080000Z',
      'END:VEVENT',
      'END:VCALENDAR'
    ])
    const items = calendarItems([{ method: 'PUBLISH', ics }])
    expect(items.map((i) => [i.uid, eventWhen(i.ics, NOW)?.start])).toEqual([
      ['one', Date.UTC(2026, 11, 15, 9)],
      ['two', Date.UTC(2026, 11, 16, 8)]
    ])
  })
})

describe('repairIcs: what calendars would misread, set right', () => {
  it('leaves a right file exactly as it is', () => {
    const ics = exchange(['DTSTART;TZID=W. Europe Standard Time:20261215T100000'])
    expect(repairIcs(ics)).toBe(ics)
    const g = google(['DTSTART;VALUE=DATE:20200105'])
    expect(repairIcs(g)).toBe(g)
  })

  it('a zone named but not defined: by the name the calendar knows', () => {
    const out = repairIcs(exchange(['DTSTART;TZID=W. Europe Standard Time:20261215T100000'], []))
    expect(out).toContain('DTSTART;TZID=Europe/Berlin:20261215T100000')
    const quoted = repairIcs(
      plain(['DTSTART;TZID="(UTC+01:00) Amsterdam, Berlin, Bern, Rome, Stockholm, Vienna":20261215T100000'])
    )
    expect(quoted).toContain('DTSTART;TZID=Europe/Berlin:20261215T100000')
    expect(
      repairIcs(plain(['DTSTART;TZID=/mozilla.org/20070129_1/Europe/Berlin:20261215T100000']))
    ).toContain('DTSTART;TZID=Europe/Berlin:20261215T100000')
    // UTC by another name: in UTC
    expect(repairIcs(plain(['DTSTART;TZID=UTC:20261215T100000']))).toContain('DTSTART:20261215T100000Z')
    // A name nobody knows stays
    expect(repairIcs(plain(['DTSTART;TZID=Custom 1:20261215T100000']))).toContain('DTSTART;TZID=Custom 1:')
  })

  it('dates written in other ways, as iCalendar writes them', () => {
    expect(repairIcs(plain(['DTSTART:2026-12-15T10:00:00Z']))).toContain('DTSTART:20261215T100000Z')
    expect(repairIcs(plain(['DTSTART:2026-12-15T10:00:00+01:00']))).toContain('DTSTART:20261215T090000Z')
    expect(repairIcs(plain(['DTSTART;TZID=Europe/Berlin:2026-12-15T10:00:00+01:00']))).toContain(
      'DTSTART:20261215T090000Z'
    )
    expect(repairIcs(plain(['DTSTART:20261215T1000']))).toContain('DTSTART:20261215T100000\r')
    expect(repairIcs(plain(['DTSTART:2026-12-24']))).toContain('DTSTART;VALUE=DATE:20261224')
    expect(repairIcs(plain(['DTSTART:20261224']))).toContain('DTSTART;VALUE=DATE:20261224')
    expect(repairIcs(plain(['EXDATE:2026-12-15T10:00:00Z,2026-12-22T10:00:00Z']))).toContain(
      'EXDATE:20261215T100000Z,20261222T100000Z'
    )
    // Not a date at all: left for the calendar to refuse
    expect(repairIcs(plain(['DTSTART:soon']))).toContain('DTSTART:soon')
  })

  it('what is added to the calendar is the repaired file', () => {
    const [item] = calendarItems([
      { method: 'REQUEST', ics: exchange(['DTSTART;TZID=W. Europe Standard Time:2026-12-15T10:00:00'], []) }
    ])
    expect(item.uid).not.toBe('')
    expect(item.ics).toContain('DTSTART;TZID=Europe/Berlin:20261215T100000')
  })

  it('invitations taken in from mail by themselves too', () => {
    const inv = parseMailInvitation(
      exchange(['DTSTART;TZID=W. Europe Standard Time:20261215T100000'], []),
      'REQUEST'
    )
    expect(inv?.start).toBe(Date.UTC(2026, 11, 15, 9))
    expect(inv?.ics).toContain('TZID=Europe/Berlin')
  })
})

describe('invitationGlance: the event’s lines only', () => {
  it('not the start of a time zone’s rules before the event (1601, 1970)', () => {
    const ex = invitationGlance(exchange(['DTSTART:20261215T090000Z']))
    expect(ex.start).toBe(Date.UTC(2026, 11, 15, 9))
    const g = invitationGlance(google(['DTSTART:20261216T130000Z']))
    expect(g.start).toBe(Date.UTC(2026, 11, 16, 13))
  })
})

describe('time zones by name', () => {
  it('Windows names, prefixed names and offsets', () => {
    expect(ianaZone('W. Europe Standard Time')).toBe('Europe/Berlin')
    expect(ianaZone('central europe standard time')).toBe('Europe/Budapest')
    expect(ianaZone('"Romance Standard Time"')).toBe('Europe/Paris')
    expect(ianaZone('/softwarestudio.org/Olson_20011030_5/America/Chicago')).toBe('America/Chicago')
    expect(ianaZone('Europe/Stockholm')).toBe('Europe/Stockholm')
    expect(ianaZone('(UTC-05:00) Eastern Time (US & Canada)')).toBe('America/New_York')
    expect(ianaZone('(UTC+03:00) Somewhere')).toBe('Etc/GMT-3')
    expect(ianaZone('(UTC+05:30) Somewhere')).toBeUndefined()
    expect(ianaZone('(UTC) Coordinated Universal Time')).toBe('UTC')
    expect(ianaZone('GMT')).toBe('UTC')
    expect(ianaZone('Custom 1')).toBeUndefined()
    expect(ianaZone('')).toBeUndefined()
  })

  it('a calendar link’s times in a Windows zone it doesn’t define', () => {
    const t = ICAL.Time.fromData({ year: 2026, month: 12, day: 15, hour: 10, minute: 0, second: 0 })
    ;(t as ICAL.Time & { timezone?: string }).timezone = 'W. Europe Standard Time'
    expect(timeOf(t)).toBe(Date.UTC(2026, 11, 15, 9))
  })
})
