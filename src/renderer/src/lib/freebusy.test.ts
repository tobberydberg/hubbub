import { describe, expect, it } from 'vitest'
import { nextFreeSlot, parseFreeBusy } from './freebusy'

const xml = `<cal:schedule-response xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav">
<cal:response><cal:recipient><d:href>mailto:Bob@example.test</d:href></cal:recipient><cal:request-status>2.0;Success</cal:request-status>
<cal:calendar-data>BEGIN:VCALENDAR
VERSION:2.0
METHOD:REPLY
BEGIN:VFREEBUSY
DTSTART:20261130T000000Z
DTEND:20261201T000000Z
FREEBUSY:20261130T090000Z/20261130T100000Z,20261130T120000Z/PT30M
FREEBUSY;FBTYPE=FREE:20261130T130000Z/20261130T140000Z
FREEBUSY;FBTYPE=BUSY-TENTATIVE:20261130T150000Z/20261130T160000Z
END:VFREEBUSY
END:VCALENDAR
</cal:calendar-data></cal:response>
<cal:response><cal:recipient><d:href>mailto:x@elsewhere.test</d:href></cal:recipient><cal:request-status>3.7;Could not find principal</cal:request-status></cal:response>
</cal:schedule-response>`

describe('parseFreeBusy', () => {
  it('reads busy periods (lists and durations, not FREE) per address, and unknown addresses', () => {
    const fb = parseFreeBusy(xml)
    const z = (s: string): number => Date.parse(s)
    expect(fb['bob@example.test']).toEqual([
      [z('2026-11-30T09:00:00Z'), z('2026-11-30T10:00:00Z')],
      [z('2026-11-30T12:00:00Z'), z('2026-11-30T12:30:00Z')],
      [z('2026-11-30T15:00:00Z'), z('2026-11-30T16:00:00Z')]
    ])
    expect(fb['x@elsewhere.test']).toBeNull()
  })
})

describe('nextFreeSlot', () => {
  const at = (d: number, h: number, m = 0): number => new Date(2026, 10, d, h, m).getTime()
  it('skips busy times, evenings and weekends', () => {
    const busy: [number, number][] = [
      [at(30, 8), at(30, 9, 10)],
      [at(30, 9, 30), at(30, 16, 45)]
    ]
    // Monday 30 November: 9:15 is too short a gap for an hour; after 16:45 it's past working hours
    expect(nextFreeSlot(busy, at(30, 7), 3_600_000)).toBe(at(30 + 1, 8))
    // Friday evening: Monday morning
    expect(nextFreeSlot([], at(27, 18), 1_800_000)).toBe(new Date(2026, 10, 30, 8).getTime())
    expect(nextFreeSlot([], at(30, 10, 5), 1_800_000)).toBe(at(30, 10, 15))
  })
})
