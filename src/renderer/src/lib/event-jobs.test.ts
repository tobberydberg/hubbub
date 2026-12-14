import { describe, expect, it, vi } from 'vitest'
import type { CalendarEvent } from './caldav'
import type { EventDraft } from './ical-edit'
import {
  deleting,
  isPendingId,
  jobCounts,
  pendingEvent,
  saveFor,
  withJobs,
  type EventJob
} from './event-jobs'

vi.mock('@renderer/i18n', () => ({ t: (k: string) => k }))

const CAL = '/remote.php/dav/calendars/alice/personal/'
const at = (d: number, h: number): number => new Date(2026, 11, d, h).getTime()
const event = (name: string, over: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: `${CAL}${name}.ics#`,
  href: `${CAL}${name}.ics`,
  calendarHref: CAL,
  uid: name,
  title: name,
  start: at(15, 10),
  end: at(15, 11),
  allDay: false,
  attendees: [],
  reminders: [],
  ...over
})
const draft = (over: Partial<EventDraft> = {}): EventDraft => ({
  title: 'Design review',
  start: at(16, 14),
  end: at(16, 15),
  allDay: false,
  location: '',
  description: '',
  reminder: 10,
  repeat: null,
  attendees: [],
  ...over
})
const job = (over: Partial<EventJob> & Pick<EventJob, 'kind' | 'event'>): EventJob => ({
  id: 'j1',
  accountId: 'acc',
  state: 'running',
  ...over
})

describe('an event saved in the background', () => {
  it('shows a new one at once, as typed, with an id of its own', () => {
    const shown = pendingEvent(
      'j1',
      draft({ attendees: [{ name: 'Bob Test', email: 'bob@example.test' }] }),
      CAL,
      undefined,
      {
        name: 'Alice Test',
        email: 'alice@example.test'
      }
    )
    expect(isPendingId(shown.id)).toBe(true)
    expect(shown).toMatchObject({
      title: 'Design review',
      start: at(16, 14),
      end: at(16, 15),
      calendarHref: CAL
    })
    expect(shown.attendees).toEqual([
      { name: 'Bob Test', email: 'bob@example.test', answer: 'NEEDS-ACTION', isMe: false }
    ])
    expect(shown.organizer?.isMe).toBe(true)
    expect(shown.reminders).toEqual([10])
    const list = withJobs([event('a')], [job({ kind: 'save', event: shown })], 'acc')
    expect(list.map((e) => e.title)).toEqual(['a', 'Design review'])
  })

  it('names a new one without a title as untitled, and a room isn’t counted as a person', () => {
    const shown = pendingEvent(
      'j1',
      draft({ title: '  ', attendees: [{ name: 'Room 1', email: 'r@x.test', room: true }] }),
      CAL
    )
    expect(shown.title).toBe('notices:libCaldav.untitledEvent')
    expect(shown.attendees[0].resource).toBe(true)
  })

  it('shows a changed one in its place, with its new values', () => {
    const was = event('a', {
      attendees: [{ name: 'Bob Test', email: 'bob@example.test', answer: 'ACCEPTED', isMe: false }]
    })
    const shown = pendingEvent(
      'j1',
      draft({ title: 'a (moved)', attendees: [{ name: 'Bob Test', email: 'bob@example.test' }] }),
      CAL,
      was
    )
    expect(shown.id).toBe(was.id)
    const list = withJobs([event('b'), was], [job({ kind: 'save', event: shown })], 'acc')
    expect(list.map((e) => [e.title, e.start])).toEqual([
      ['b', at(15, 10)],
      ['a (moved)', at(16, 14)]
    ])
    // Their answers stay as they were
    expect(list[1].attendees[0].answer).toBe('ACCEPTED')
  })

  it('keeps showing one that failed, and finds its job by the event', () => {
    const shown = pendingEvent('j1', draft(), CAL)
    const failed = job({ kind: 'save', event: shown, state: 'failed', error: 'HTTP 500' })
    expect(withJobs([], [failed], 'acc')).toEqual([shown])
    expect(saveFor([failed], shown.id)).toBe(failed)
    expect(saveFor([failed], 'other')).toBeUndefined()
  })

  it('leaves the calendars of other servers alone', () => {
    const shown = pendingEvent('j1', draft(), CAL)
    expect(withJobs([], [job({ kind: 'save', event: shown, accountId: 'other' })], 'acc')).toEqual([])
  })
})

describe('an event deleted in the background', () => {
  const series = (day: number): CalendarEvent =>
    event('s', {
      id: `${CAL}s.ics#2026121${day}T090000Z`,
      recurrenceId: `2026121${day}T090000Z`,
      start: at(10 + day, 10),
      end: at(10 + day, 11)
    })

  it('is gone at once: the whole event, or only one occurrence', () => {
    const all = [event('a'), series(5), series(6)]
    expect(withJobs(all, [job({ kind: 'delete', event: series(5), state: 'waiting' })], 'acc')).toEqual([
      event('a')
    ])
    expect(
      withJobs(all, [job({ kind: 'delete', event: series(5), onlyThis: true, state: 'waiting' })], 'acc')
    ).toEqual([event('a'), series(6)])
  })

  it('isn’t deleted twice', () => {
    const jobs = [job({ kind: 'delete', event: series(5), onlyThis: true, state: 'waiting' })]
    expect(deleting(jobs, 'acc', series(5))).toBe(true)
    expect(deleting(jobs, 'acc', series(6))).toBe(false)
    expect(deleting(jobs, 'other', series(5))).toBe(false)
    expect(deleting([job({ kind: 'delete', event: event('a') })], 'acc', event('a'))).toBe(true)
  })
})

describe('the work under way, for the top bar', () => {
  it('counts saves and deletes being done, and saves that failed; deletes that can still be undone don’t count', () => {
    const e = event('a')
    expect(
      jobCounts([
        job({ kind: 'save', event: e }),
        job({ kind: 'save', event: e }),
        job({ kind: 'save', event: e, state: 'failed' }),
        job({ kind: 'delete', event: e }),
        job({ kind: 'delete', event: e, state: 'waiting' })
      ])
    ).toEqual({ saving: 2, deleting: 1, failed: 1 })
    expect(jobCounts([])).toEqual({ saving: 0, deleting: 0, failed: 0 })
  })
})
