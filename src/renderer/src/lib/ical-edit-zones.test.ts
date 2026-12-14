import ICAL from 'ical.js'
import { describe, expect, it, vi } from 'vitest'

// The computer is in New York; the events are in Stockholm (and others). What's written has to mean the
// same to a server that knows the zones, whatever the computer's own zone.
vi.hoisted(() => {
  process.env.TZ = 'America/New_York'
})

const {
  excludeOccurrenceIcs,
  parseStored,
  repeatOf,
  retimeEventIcs,
  retimeOccurrenceIcs,
  retimeSeriesIcs,
  shiftWeekday,
  updateEventIcs
} = await import('./ical-edit')
type EventDraft = import('./ical-edit').EventDraft

const STOCKHOLM = `BEGIN:VTIMEZONE
TZID:Europe/Stockholm
BEGIN:DAYLIGHT
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
TZNAME:CEST
DTSTART:19700329T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
TZNAME:CET
DTSTART:19701025T030000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
END:STANDARD
END:VTIMEZONE`

const ics = (vevents: string[], vtimezone = false): string =>
  [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Test//Test//EN',
    ...(vtimezone ? [STOCKHOLM] : []),
    ...vevents.map((v) => `BEGIN:VEVENT\n${v.trim()}\nEND:VEVENT`),
    'END:VCALENDAR'
  ]
    .join('\n')
    .replace(/\n/g, '\r\n')

/** Mondays at 10:00 in Stockholm, half an hour, from 5 January 2026 */
const WEEKLY = `
UID:series-1
DTSTAMP:20260101T000000Z
SEQUENCE:0
SUMMARY:Standup
DTSTART;TZID=Europe/Stockholm:20260105T100000
DTEND;TZID=Europe/Stockholm:20260105T103000
RRULE:FREQ=WEEKLY;BYDAY=MO`

const utc = (text: string): number => new Date(text).getTime()

/**
 * The starts of an event's first occurrences as a server that knows the zones by name reads it (ical.js
 * with Stockholm registered, as sabre has every zone): the truth to hold what's written against
 */
function occurrences(text: string, count: number): string[] {
  const zone = new ICAL.Timezone(new ICAL.Component(ICAL.parse(`${STOCKHOLM}`.replace(/\n/g, '\r\n'))))
  ICAL.TimezoneService.register(zone, 'Europe/Stockholm')
  try {
    const calendar = new ICAL.Component(ICAL.parse(text))
    const vevents = calendar.getAllSubcomponents('vevent')
    const master = vevents.find((v) => !v.hasProperty('recurrence-id')) as ICAL.Component
    const event = new ICAL.Event(master, { exceptions: vevents.filter((v) => v !== master) })
    if (!event.isRecurring()) return [event.startDate.toJSDate().toISOString()]
    const out: string[] = []
    const iterator = event.iterator()
    for (let next = iterator.next(); next && out.length < count; next = iterator.next())
      out.push(event.getOccurrenceDetails(next).startDate.toJSDate().toISOString())
    return out
  } finally {
    ICAL.TimezoneService.remove('Europe/Stockholm')
  }
}

const lines = (text: string, name: string): string[] =>
  inEvents(text).filter((l) => l.startsWith(`${name};`) || l.startsWith(`${name}:`))

/** The lines of the events themselves (a VTIMEZONE has a DTSTART too) */
function inEvents(text: string): string[] {
  const out: string[] = []
  let inside = false
  for (const l of text.split(/\r?\n/)) {
    if (l === 'BEGIN:VEVENT') inside = true
    else if (l === 'END:VEVENT') inside = false
    else if (inside) out.push(l)
  }
  return out
}

/** The draft the dialog makes for an event it opened and changed nothing of but the title */
function draftOf(text: string, start: number, end: number, over: Partial<EventDraft> = {}): EventDraft {
  return {
    title: 'Renamed',
    start,
    end,
    allDay: false,
    location: '',
    description: '',
    reminder: null,
    repeat: repeatOf(parseStored(text).master),
    attendees: [],
    ...over
  }
}

describe('a series in another time zone than the computer’s (K2)', () => {
  // The occurrence on screen, as the server expands it: Monday 12 January, 10:00 in Stockholm
  const occurrence = utc('2026-01-12T09:00:00Z')
  const HALF_HOUR = 1_800_000

  for (const withZone of [false, true]) {
    const stored = ics([WEEKLY], withZone)
    const name = withZone ? 'with its VTIMEZONE' : 'written with the zone’s name only'

    it(`stays where it is when only the title changes (${name})`, () => {
      const before = occurrences(stored, 16)
      expect(before[0]).toBe('2026-01-05T09:00:00.000Z')
      // Summer time in Stockholm: 10:00 is 08:00 UTC
      expect(before[15]).toBe('2026-04-20T08:00:00.000Z')
      const out = updateEventIcs(
        stored,
        draftOf(stored, occurrence, occurrence + HALF_HOUR),
        null,
        occurrence
      )
      expect(out).toContain('SUMMARY:Renamed')
      expect(lines(out, 'DTSTART')).toEqual(lines(stored, 'DTSTART'))
      expect(lines(out, 'DTEND')).toEqual(lines(stored, 'DTEND'))
      expect(out.includes('BEGIN:VTIMEZONE')).toBe(withZone)
      expect(occurrences(out, 16)).toEqual(before)
    })

    it(`keeps its zone when it moves an hour later (${name})`, () => {
      const out = updateEventIcs(
        stored,
        draftOf(stored, occurrence + 3_600_000, occurrence + 3_600_000 + HALF_HOUR),
        null,
        occurrence
      )
      expect(lines(out, 'DTSTART')).toEqual(['DTSTART;TZID=Europe/Stockholm:20260105T110000'])
      expect(lines(out, 'DTEND')).toEqual(['DTEND;TZID=Europe/Stockholm:20260105T113000'])
      expect(out.includes('BEGIN:VTIMEZONE')).toBe(withZone)
      const after = occurrences(out, 16)
      expect(after[0]).toBe('2026-01-05T10:00:00.000Z')
      // Still 11:00 in Stockholm in summer, not 11:00 New York time or a fixed UTC hour
      expect(after[15]).toBe('2026-04-20T09:00:00.000Z')
    })
  }

  it('moves a series by the clock of its own zone when the move crosses a change of clocks', () => {
    // The occurrence of 30 March (summer time, 08:00 UTC) moved to 14:00 the same day
    const stored = ics([WEEKLY])
    const shown = utc('2026-03-30T08:00:00Z')
    const out = updateEventIcs(
      stored,
      draftOf(stored, shown + 4 * 3_600_000, shown + 4 * 3_600_000 + HALF_HOUR),
      null,
      shown
    )
    expect(lines(out, 'DTSTART')).toEqual(['DTSTART;TZID=Europe/Stockholm:20260105T140000'])
  })

  it('keeps a single event’s time, zone and form when its title changes', () => {
    const single = (dtstart: string, dtend: string): string =>
      ics([`UID:one\nDTSTAMP:20260101T000000Z\nSUMMARY:Lunch\n${dtstart}\n${dtend}`])
    const cases: [string, string, number, number][] = [
      [
        'DTSTART;TZID=Europe/Stockholm:20260310T120000',
        'DTEND;TZID=Europe/Stockholm:20260310T130000',
        utc('2026-03-10T11:00:00Z'),
        utc('2026-03-10T12:00:00Z')
      ],
      [
        'DTSTART:20260310T110000Z',
        'DTEND:20260310T120000Z',
        utc('2026-03-10T11:00:00Z'),
        utc('2026-03-10T12:00:00Z')
      ],
      // No zone at all: the computer's own clock
      [
        'DTSTART:20260310T120000',
        'DURATION:PT1H',
        new Date(2026, 2, 10, 12).getTime(),
        new Date(2026, 2, 10, 13).getTime()
      ]
    ]
    for (const [dtstart, dtend, start, end] of cases) {
      const stored = single(dtstart, dtend)
      const out = updateEventIcs(stored, draftOf(stored, start, end), null)
      expect(out).toContain('SUMMARY:Renamed')
      expect(out).toContain(`${dtstart}\r\n`)
      expect(out).toContain(`${dtend}\r\n`)
    }
  })

  it('moves a single event within its own zone, and a UTC one in UTC', () => {
    const zoned = ics([
      'UID:one\nDTSTAMP:20260101T000000Z\nSUMMARY:Lunch\nDTSTART;TZID=Europe/Stockholm:20260310T120000\nDURATION:PT1H'
    ])
    const out = updateEventIcs(
      zoned,
      draftOf(zoned, utc('2026-03-11T13:00:00Z'), utc('2026-03-11T15:00:00Z')),
      null
    )
    expect(lines(out, 'DTSTART')).toEqual(['DTSTART;TZID=Europe/Stockholm:20260311T140000'])
    expect(lines(out, 'DTEND')).toEqual(['DTEND;TZID=Europe/Stockholm:20260311T160000'])
    // An end and a length together aren't valid
    expect(lines(out, 'DURATION')).toEqual([])

    const inUtc = ics([
      'UID:two\nDTSTAMP:20260101T000000Z\nSUMMARY:Call\nDTSTART:20260310T110000Z\nDTEND:20260310T120000Z'
    ])
    const moved = retimeEventIcs(inUtc, utc('2026-03-12T15:00:00Z'), utc('2026-03-12T16:00:00Z'), false)
    expect(lines(moved, 'DTSTART')).toEqual(['DTSTART:20260312T150000Z'])
    expect(lines(moved, 'DTEND')).toEqual(['DTEND:20260312T160000Z'])
  })

  it('leaves an all-day series on its days, and moves it by whole days', () => {
    const stored = ics([
      'UID:days\nDTSTAMP:20260101T000000Z\nSUMMARY:Review\nDTSTART;VALUE=DATE:20260302\nDTEND;VALUE=DATE:20260303\nRRULE:FREQ=WEEKLY;BYDAY=MO'
    ])
    // The occurrence of 16 March (after New York's clocks changed), as the calendar shows it: local midnight
    const shown = new Date(2026, 2, 16).getTime()
    const next = new Date(2026, 2, 17).getTime()
    const same = updateEventIcs(stored, draftOf(stored, shown, next, { allDay: true }), null, shown)
    expect(lines(same, 'DTSTART')).toEqual(['DTSTART;VALUE=DATE:20260302'])
    expect(lines(same, 'DTEND')).toEqual(['DTEND;VALUE=DATE:20260303'])
    const moved = updateEventIcs(
      stored,
      draftOf(stored, next, new Date(2026, 2, 19).getTime(), { allDay: true }),
      null,
      shown
    )
    expect(lines(moved, 'DTSTART')).toEqual(['DTSTART;VALUE=DATE:20260303'])
    expect(lines(moved, 'DTEND')).toEqual(['DTEND;VALUE=DATE:20260305'])
  })
})

describe('deleting one occurrence (K3)', () => {
  it('takes its changed copy away too, and leaves it out of the series', () => {
    const override = `
UID:series-1
DTSTAMP:20260101T000000Z
SUMMARY:Standup, moved
RECURRENCE-ID;TZID=Europe/Stockholm:20260112T100000
DTSTART;TZID=Europe/Stockholm:20260112T140000
DTEND;TZID=Europe/Stockholm:20260112T143000`
    for (const withZone of [false, true]) {
      const stored = ics([WEEKLY, override], withZone)
      expect(occurrences(stored, 3)[1]).toBe('2026-01-12T13:00:00.000Z')
      // As the server names the occurrence when it expands the series: in UTC
      const out = excludeOccurrenceIcs(stored, '2026-01-12T09:00:00Z')
      expect(out).not.toContain('RECURRENCE-ID')
      expect(out).not.toContain('Standup, moved')
      expect(lines(out, 'EXDATE')).toEqual(['EXDATE;TZID=Europe/Stockholm:20260112T100000'])
      expect(occurrences(out, 3)).toEqual([
        '2026-01-05T09:00:00.000Z',
        '2026-01-19T09:00:00.000Z',
        '2026-01-26T09:00:00.000Z'
      ])
    }
  })

  it('finds a changed copy stored in UTC, and one of an all-day series', () => {
    const inUtc = `
UID:series-1
DTSTAMP:20260101T000000Z
SUMMARY:Standup, moved
RECURRENCE-ID:20260112T090000Z
DTSTART:20260112T130000Z
DTEND:20260112T133000Z`
    expect(excludeOccurrenceIcs(ics([WEEKLY, inUtc]), '2026-01-12T09:00:00Z')).not.toContain('RECURRENCE-ID')

    const days = ics([
      'UID:days\nDTSTAMP:20260101T000000Z\nSUMMARY:Review\nDTSTART;VALUE=DATE:20260302\nDTEND;VALUE=DATE:20260303\nRRULE:FREQ=WEEKLY;BYDAY=MO',
      'UID:days\nDTSTAMP:20260101T000000Z\nSUMMARY:Review, long\nRECURRENCE-ID;VALUE=DATE:20260309\nDTSTART;VALUE=DATE:20260309\nDTEND;VALUE=DATE:20260311'
    ])
    const out = excludeOccurrenceIcs(days, '2026-03-09')
    expect(out).not.toContain('RECURRENCE-ID')
    expect(lines(out, 'EXDATE')).toEqual(['EXDATE;VALUE=DATE:20260309'])
  })
})

describe('a series that ends on a day (K4)', () => {
  it('doesn’t gain an occurrence when something else is edited', () => {
    // Daily at 18:00 UTC until just before the one of 15 January: five times, the 10th to the 14th
    const stored = ics([
      'UID:until\nDTSTAMP:20260101T000000Z\nSUMMARY:Sync\nDTSTART:20260110T180000Z\nDTEND:20260110T183000Z\nRRULE:FREQ=DAILY;UNTIL=20260115T175959Z'
    ])
    const before = occurrences(stored, 20)
    expect(before).toHaveLength(5)
    const shown = utc('2026-01-12T18:00:00Z')
    const out = updateEventIcs(stored, draftOf(stored, shown, shown + 1_800_000), null, shown)
    expect(lines(out, 'RRULE')).toEqual(['RRULE:FREQ=DAILY;UNTIL=20260115T175959Z'])
    expect(occurrences(out, 20)).toEqual(before)
  })

  it('keeps a rule as it’s stored, with what the dialog doesn’t show, when the rule wasn’t changed', () => {
    const stored = ics([
      'UID:wkst\nDTSTAMP:20260101T000000Z\nSUMMARY:Sync\nDTSTART;TZID=Europe/Stockholm:20260105T100000\nDTEND;TZID=Europe/Stockholm:20260105T103000\nRRULE:FREQ=WEEKLY;INTERVAL=2;WKST=SU;BYDAY=MO,SU;UNTIL=20260601T080000Z'
    ])
    const shown = utc('2026-01-05T09:00:00Z')
    const out = updateEventIcs(stored, draftOf(stored, shown, shown + 1_800_000), null, shown)
    expect(lines(out, 'RRULE')).toEqual(lines(stored, 'RRULE'))
  })
})

describe('moving a series with occurrences left out or changed (K5)', () => {
  const override = `
UID:series-1
DTSTAMP:20260101T000000Z
SUMMARY:Standup with guests
RECURRENCE-ID;TZID=Europe/Stockholm:20260119T100000
DTSTART;TZID=Europe/Stockholm:20260119T100000
DTEND;TZID=Europe/Stockholm:20260119T110000`
  // The 12th left out as other calendars write it, the 26th as Hubbub wrote it before (in UTC), and one
  // in summer time
  const series = `${WEEKLY}
EXDATE;TZID=Europe/Stockholm:20260112T100000
EXDATE:20260126T090000Z
EXDATE:20260406T080000Z`
  const shown = utc('2026-01-05T09:00:00Z')
  const HALF_HOUR = 1_800_000

  for (const withZone of [false, true]) {
    it(`keeps them left out and changed when it moves to another time and day (${withZone ? 'with' : 'without'} VTIMEZONE)`, () => {
      const stored = ics([series, override], withZone)
      const before = occurrences(stored, 13)
      expect(before.slice(0, 3)).toEqual([
        '2026-01-05T09:00:00.000Z',
        '2026-01-19T09:00:00.000Z',
        '2026-02-02T09:00:00.000Z'
      ])
      expect(before).not.toContain('2026-04-06T08:00:00.000Z')
      // To Tuesdays at 11:30: a day and an hour and a half later
      const move = 25.5 * 3_600_000
      const draft = draftOf(stored, shown + move, shown + move + HALF_HOUR)
      const repeat = draft.repeat
      if (!repeat || repeat === 'keep') throw new Error('no rule')
      const out = updateEventIcs(stored, { ...draft, repeat: { ...repeat, byDay: ['TU'] } }, null, shown)
      expect(lines(out, 'DTSTART')[0]).toBe('DTSTART;TZID=Europe/Stockholm:20260106T113000')
      expect(lines(out, 'EXDATE').sort()).toEqual([
        'EXDATE;TZID=Europe/Stockholm:20260113T113000',
        'EXDATE;TZID=Europe/Stockholm:20260127T113000',
        'EXDATE;TZID=Europe/Stockholm:20260407T113000'
      ])
      expect(lines(out, 'RECURRENCE-ID')).toEqual(['RECURRENCE-ID;TZID=Europe/Stockholm:20260120T113000'])
      // The changed occurrence keeps its own length and moves with the rest
      expect(lines(out, 'DTSTART')[1]).toBe('DTSTART;TZID=Europe/Stockholm:20260120T113000')
      expect(lines(out, 'DTEND')[1]).toBe('DTEND;TZID=Europe/Stockholm:20260120T123000')
      const after = occurrences(out, 13)
      expect(after).toEqual(before.map((t) => new Date(utc(t) + move).toISOString()))
      expect(after).not.toContain('2026-01-13T10:30:00.000Z')
      expect(after).not.toContain('2026-04-07T09:30:00.000Z')
    })
  }

  it('leaves them alone when the series isn’t moved', () => {
    const stored = ics([series, override])
    const out = updateEventIcs(stored, draftOf(stored, shown, shown + HALF_HOUR), null, shown)
    expect(lines(out, 'EXDATE')).toEqual(lines(stored, 'EXDATE'))
    expect(lines(out, 'RECURRENCE-ID')).toEqual(lines(stored, 'RECURRENCE-ID'))
  })

  it('shifts the days left out of an all-day series', () => {
    const stored = ics([
      'UID:days\nDTSTAMP:20260101T000000Z\nSUMMARY:Review\nDTSTART;VALUE=DATE:20260302\nDTEND;VALUE=DATE:20260303\nRRULE:FREQ=WEEKLY;BYDAY=MO\nEXDATE;VALUE=DATE:20260309,20260323'
    ])
    const at = new Date(2026, 2, 2).getTime()
    const draft = draftOf(stored, new Date(2026, 2, 4).getTime(), new Date(2026, 2, 5).getTime(), {
      allDay: true
    })
    const out = updateEventIcs(stored, draft, null, at)
    expect(lines(out, 'DTSTART')).toEqual(['DTSTART;VALUE=DATE:20260304'])
    expect(lines(out, 'EXDATE')).toEqual(['EXDATE;VALUE=DATE:20260311,20260325'])
  })
})

describe('dragging one occurrence or the whole series (K6)', () => {
  const HALF_HOUR = 1_800_000
  // The occurrence on Monday 19 January, as the server names it and as it's shown
  const id = '2026-01-19T09:00:00Z'
  const shown = { start: utc('2026-01-19T09:00:00Z'), end: utc('2026-01-19T09:30:00Z'), recurrenceId: id }
  const override = `
UID:series-1
DTSTAMP:20260101T000000Z
SUMMARY:Standup
RECURRENCE-ID;TZID=Europe/Stockholm:20260119T100000
DTSTART;TZID=Europe/Stockholm:20260119T120000
DTEND;TZID=Europe/Stockholm:20260119T123000`

  for (const withZone of [false, true]) {
    it(`moves only that one, as a changed occurrence (${withZone ? 'with' : 'without'} VTIMEZONE)`, () => {
      const stored = ics([WEEKLY], withZone)
      const to = utc('2026-01-20T10:00:00Z')
      const out = retimeOccurrenceIcs(stored, id, to, to + HALF_HOUR, false)
      expect(lines(out, 'DTSTART')[0]).toBe('DTSTART;TZID=Europe/Stockholm:20260105T100000')
      expect(lines(out, 'RRULE')).toEqual(['RRULE:FREQ=WEEKLY;BYDAY=MO'])
      expect(lines(out, 'RECURRENCE-ID')).toEqual(['RECURRENCE-ID;TZID=Europe/Stockholm:20260119T100000'])
      expect(lines(out, 'DTSTART')[1]).toBe('DTSTART;TZID=Europe/Stockholm:20260120T110000')
      expect(occurrences(out, 3)).toEqual([
        '2026-01-05T09:00:00.000Z',
        '2026-01-12T09:00:00.000Z',
        '2026-01-20T10:00:00.000Z'
      ])
    })
  }

  it('changes an occurrence changed before in its place, without a second copy', () => {
    const stored = ics([WEEKLY, override])
    const from = utc('2026-01-19T11:00:00Z')
    const out = retimeOccurrenceIcs(stored, id, from, from + 2 * HALF_HOUR, false)
    expect(lines(out, 'RECURRENCE-ID')).toHaveLength(1)
    expect(lines(out, 'DTEND')[1]).toBe('DTEND;TZID=Europe/Stockholm:20260119T130000')
  })

  it('moves the whole series by as much, its weekday and the days left out with it', () => {
    const stored = ics([`${WEEKLY}\nEXDATE;TZID=Europe/Stockholm:20260126T100000`], true)
    const before = occurrences(stored, 6)
    // Monday 10:00 to Tuesday 11:30
    const move = 25.5 * 3_600_000
    const out = retimeSeriesIcs(stored, shown, shown.start + move, shown.end + move, false)
    expect(lines(out, 'DTSTART')).toEqual(['DTSTART;TZID=Europe/Stockholm:20260106T113000'])
    expect(lines(out, 'DTEND')).toEqual(['DTEND;TZID=Europe/Stockholm:20260106T120000'])
    expect(lines(out, 'RRULE')).toEqual(['RRULE:FREQ=WEEKLY;BYDAY=TU'])
    expect(lines(out, 'EXDATE')).toEqual(['EXDATE;TZID=Europe/Stockholm:20260127T113000'])
    expect(occurrences(out, 6)).toEqual(before.map((t) => new Date(utc(t) + move).toISOString()))
  })

  it('makes every occurrence longer when one is, and keeps where they start', () => {
    const stored = ics([WEEKLY])
    const out = retimeSeriesIcs(stored, shown, shown.start, shown.end + HALF_HOUR, false)
    expect(lines(out, 'DTSTART')).toEqual(['DTSTART;TZID=Europe/Stockholm:20260105T100000'])
    expect(lines(out, 'DTEND')).toEqual(['DTEND;TZID=Europe/Stockholm:20260105T110000'])
    expect(lines(out, 'RRULE')).toEqual(['RRULE:FREQ=WEEKLY;BYDAY=MO'])
  })

  it('puts a changed occurrence that was dragged where it was put, and moves the others', () => {
    const stored = ics([WEEKLY, override])
    // Shown at its own time, 12:00 to 12:30 in Stockholm; dragged an hour later
    const own = { start: utc('2026-01-19T11:00:00Z'), end: utc('2026-01-19T11:30:00Z'), recurrenceId: id }
    const out = retimeSeriesIcs(stored, own, own.start + 2 * HALF_HOUR, own.end + 2 * HALF_HOUR, false)
    expect(lines(out, 'DTSTART')[0]).toBe('DTSTART;TZID=Europe/Stockholm:20260105T110000')
    expect(lines(out, 'RECURRENCE-ID')).toEqual(['RECURRENCE-ID;TZID=Europe/Stockholm:20260119T110000'])
    expect(lines(out, 'DTSTART')[1]).toBe('DTSTART;TZID=Europe/Stockholm:20260119T130000')
  })

  it('moves the last day of a series that ends with it, so none is lost', () => {
    const stored = ics([WEEKLY.replace('BYDAY=MO', 'BYDAY=MO;UNTIL=20260202T090000Z')])
    expect(occurrences(stored, 10)).toHaveLength(5)
    const day = 24 * 3_600_000
    const out = retimeSeriesIcs(stored, shown, shown.start + day, shown.end + day, false)
    expect(lines(out, 'RRULE')).toEqual(['RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20260203T090000Z'])
    expect(occurrences(out, 10)).toHaveLength(5)
  })

  it('moves a monthly series to the next day of the month, round the end of the month', () => {
    const stored = ics([
      'UID:m\nDTSTAMP:20260101T000000Z\nSUMMARY:Report\nDTSTART;VALUE=DATE:20260131\nDTEND;VALUE=DATE:20260201\nRRULE:FREQ=MONTHLY;BYMONTHDAY=31'
    ])
    const jan31 = new Date(2026, 0, 31).getTime()
    const feb1 = new Date(2026, 1, 1).getTime()
    const out = retimeSeriesIcs(
      stored,
      { start: jan31, end: feb1 },
      feb1,
      new Date(2026, 1, 2).getTime(),
      true
    )
    expect(lines(out, 'DTSTART')).toEqual(['DTSTART;VALUE=DATE:20260201'])
    expect(lines(out, 'RRULE')).toEqual(['RRULE:FREQ=MONTHLY;BYMONTHDAY=1'])
  })

  it('names weekdays some days on, ordinals kept', () => {
    expect(shiftWeekday('2TU', 1)).toBe('2WE')
    expect(shiftWeekday('SA', 1)).toBe('SU')
    expect(shiftWeekday('-1MO', -1)).toBe('-1SU')
    expect(shiftWeekday('MO', 14)).toBe('MO')
  })
})
