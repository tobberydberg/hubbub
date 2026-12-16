import { describe, expect, it } from 'vitest'
import type { CalendarEvent } from './caldav'
import { etagsIn, fromDraft, withPendingEvents, type EventSaveData } from './calendar-offline'
import type { EventDraft } from './ical-edit'
import type { PendingChange } from './offline-queue'

const H = 3_600_000
const CAL = '/remote.php/dav/calendars/alice/personal/'
const WORK = '/remote.php/dav/calendars/alice/work/'

const event = (name: string, start: number, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: `${CAL}${name}.ics#${extra.recurrenceId ?? ''}`,
  href: `${CAL}${name}.ics`,
  calendarHref: CAL,
  uid: name,
  title: name,
  start,
  end: start + H,
  allDay: false,
  attendees: [],
  reminders: [],
  ...extra
})

const draft = (title: string, start: number): EventDraft => ({
  title,
  start,
  end: start + 2 * H,
  allDay: false,
  location: 'Room 1',
  description: '',
  reminder: 15,
  repeat: { freq: 'none' } as unknown as EventDraft['repeat'],
  attendees: []
})

const change = (kind: string, data: unknown): PendingChange => ({
  id: kind,
  target: 'event:x',
  kind,
  op: 'update',
  at: 0,
  label: '',
  data
})

describe('withPendingEvents', () => {
  it('shows an event made offline in its calendar and range', () => {
    const data: EventSaveData = {
      calendarHref: CAL,
      draft: draft('Planning', 10 * H),
      organizer: null,
      uid: 'new1',
      href: `${CAL}new1.ics`
    }
    const out = withPendingEvents([], CAL, [change('event.save', data)], 0, 24 * H)
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({
      title: 'Planning',
      location: 'Room 1',
      reminders: [15],
      href: `${CAL}new1.ics`
    })
    expect(withPendingEvents([], WORK, [change('event.save', data)], 0, 24 * H)).toEqual([])
    expect(withPendingEvents([], CAL, [change('event.save', data)], 30 * H, 40 * H)).toEqual([])
  })

  it('changes an event, and changing it again changes nothing more', () => {
    const e = event('standup', 9 * H)
    const pending = [
      change('event.save', {
        calendarHref: CAL,
        draft: draft('Stand-up', 11 * H),
        organizer: null,
        existing: e
      })
    ]
    const once = withPendingEvents([e], CAL, pending, 0, 24 * H)
    expect(once).toHaveLength(1)
    expect(once[0]).toMatchObject({ title: 'Stand-up', start: 11 * H, end: 13 * H })
    expect(withPendingEvents(once, CAL, pending, 0, 24 * H)).toEqual(once)
  })

  it('changes only the occurrence edited of a repeating event', () => {
    const a = event('weekly', 9 * H, { recurrenceId: '20261201T090000Z' })
    const b = event('weekly', 33 * H, { recurrenceId: '20261202T090000Z' })
    const pending = [
      change('event.save', { calendarHref: CAL, draft: draft('Moved', 10 * H), organizer: null, existing: a })
    ]
    const out = withPendingEvents([a, b], CAL, pending, 0, 48 * H)
    expect(out.map((e) => e.title)).toEqual(['Moved', 'weekly'])
  })

  it('moves an event to another calendar', () => {
    const e = event('review', 9 * H)
    const pending = [change('event.move', { event: e, calendarHref: WORK })]
    expect(withPendingEvents([e], CAL, pending, 0, 24 * H)).toEqual([])
    const there = withPendingEvents([], WORK, pending, 0, 24 * H)
    expect(there).toHaveLength(1)
    expect(there[0]).toMatchObject({ calendarHref: WORK, href: `${WORK}review.ics` })
  })

  it('takes deleted events away (one occurrence, or all)', () => {
    const a = event('weekly', 9 * H, { recurrenceId: 'r1' })
    const b = event('weekly', 33 * H, { recurrenceId: 'r2' })
    expect(
      withPendingEvents([a, b], CAL, [change('event.delete', { event: a, onlyThis: true })], 0, 48 * H)
    ).toEqual([b])
    expect(
      withPendingEvents([a, b], CAL, [change('event.delete', { event: a, onlyThis: false })], 0, 48 * H)
    ).toEqual([])
  })

  it('shows an answer to an invitation', () => {
    const e = event('meeting', 9 * H, { myAnswer: 'NEEDS-ACTION' })
    const out = withPendingEvents(
      [e],
      CAL,
      [change('event.answer', { event: e, answer: 'ACCEPTED', onlyThis: false, emails: [] })],
      0,
      24 * H
    )
    expect(out[0].myAnswer).toBe('ACCEPTED')
  })
})

describe('etagsIn', () => {
  it('reads each event’s ETag from a REPORT answer', () => {
    const xml = `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav">
<d:response><d:href>${CAL}a.ics</d:href><d:propstat><d:prop><d:getetag>&quot;abc&quot;</d:getetag></d:prop></d:propstat></d:response>
<d:response><d:href>${CAL}b.ics</d:href><d:propstat><d:prop><d:getetag>"def"</d:getetag></d:prop></d:propstat></d:response>
</d:multistatus>`
    const etags = etagsIn(xml)
    expect(etags.get(`${CAL}a.ics`)).toBe('"abc"')
    expect(etags.get(`${CAL}b.ics`)).toBe('"def"')
  })
})

describe('fromDraft', () => {
  it('shows who sees the event when shared as the draft says, or as it was', () => {
    const before = event('kept', 0, { privacy: 'busy' })
    expect(fromDraft(before, draft('kept', 0)).privacy).toBe('busy')
    expect(fromDraft(before, { ...draft('kept', 0), privacy: 'hidden' }).privacy).toBe('hidden')
    expect(fromDraft(before, { ...draft('kept', 0), privacy: 'public' }).privacy).toBeUndefined()
  })
})
