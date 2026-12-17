import { t } from '@renderer/i18n'
import type { Answer, CalendarEvent } from './caldav'
import { decode, element, text } from './calendars'
import type { EventDraft, Organizer } from './ical-edit'
import type { PendingChange } from './offline-queue'
import { cleanEtag } from '@shared/etag'

// Calendars without a connection: the events of a stretch around today kept as read (the server's own
// answer, recurring events already expanded), and the changes made offline shown over them until
// they're sent: new events, edits, moves to another calendar, deletes and answers to invitations.

/** The stretch of each calendar kept to read offline: from a month back to three months ahead */
export const OFFLINE_DAYS_BACK = 31
export const OFFLINE_DAYS_AHEAD = 92

export interface KeptEvents {
  /** The calendar's change tag when read */
  ctag: string
  start: number
  end: number
  /** The server's REPORT answer */
  xml: string
}

/** A new event, or a change to one (`existing`), made offline */
export interface EventSaveData {
  calendarHref: string
  draft: EventDraft
  organizer: Organizer | null
  existing?: CalendarEvent
  /** A new event's UID and path, chosen when it was made */
  uid?: string
  href?: string
}

export interface EventDeleteData {
  event: CalendarEvent
  onlyThis: boolean
  /** false: someone else's meeting goes without its organizer being told (Schedule-Reply: F) */
  tell?: boolean
}

export interface EventMoveData {
  event: CalendarEvent
  calendarHref: string
}

export interface EventAnswerData {
  event: CalendarEvent
  answer: Answer
  onlyThis: boolean
  emails: string[]
}

/** The ETags of the events in a REPORT answer, by path */
export function etagsIn(xml: string): Map<string, string> {
  const map = new Map<string, string>()
  for (const response of element('response', xml)) {
    const href = decode(text('href', response))
    const etag = cleanEtag(decode(text('getetag', response)))
    if (href && etag) map.set(href, etag)
  }
  return map
}

const overlaps = (e: CalendarEvent, start: number, end: number): boolean => e.end > start && e.start < end

/** An event path in another calendar (moved there), by its file name */
export const movedHref = (href: string, calendarHref: string): string =>
  `${calendarHref.replace(/\/?$/, '/')}${href.split('/').pop()}`

/** An event as a draft makes it */
export function fromDraft(base: CalendarEvent, draft: EventDraft): CalendarEvent {
  return {
    ...base,
    title: draft.title.trim() || t('notices:libCaldav.untitledEvent'),
    start: draft.start,
    end: Math.max(draft.end, draft.start),
    allDay: draft.allDay,
    location: draft.location || undefined,
    description: draft.description || undefined,
    attendees: draft.attendees.map((a) => {
      const before = base.attendees.find((p) => p.email?.toLowerCase() === a.email.toLowerCase())
      return (
        before ?? {
          name: a.name,
          email: a.email,
          answer: 'NEEDS-ACTION',
          isMe: false,
          ...(a.room ? { resource: true } : {})
        }
      )
    }),
    reminders: draft.reminder === null ? [] : [draft.reminder],
    privacy: draft.privacy ? (draft.privacy === 'public' ? undefined : draft.privacy) : base.privacy,
    geo: draft.geo !== undefined ? (draft.geo ?? undefined) : base.geo
  }
}

/** A new event made offline, as the calendar shows it */
export function newEventFrom(data: EventSaveData): CalendarEvent | null {
  if (!data.uid || !data.href) return null
  const base: CalendarEvent = {
    id: `${data.href}#`,
    href: data.href,
    calendarHref: data.calendarHref,
    uid: data.uid,
    title: '',
    start: data.draft.start,
    end: data.draft.end,
    allDay: data.draft.allDay,
    attendees: [],
    reminders: [],
    ...(data.draft.attendees.length && data.organizer
      ? { organizer: { name: data.organizer.name, email: data.organizer.email, isMe: true } }
      : {})
  }
  return fromDraft(base, data.draft)
}

/**
 * A calendar's events (in a range) as the changes waiting make them. Applying it again changes nothing,
 * so it can go over events it was applied to before.
 */
export function withPendingEvents(
  events: CalendarEvent[],
  calendarHref: string,
  pending: PendingChange[],
  start: number,
  end: number
): CalendarEvent[] {
  let list = events
  const put = (e: CalendarEvent): void => {
    list = [...list.filter((x) => x.id !== e.id), ...(overlaps(e, start, end) ? [e] : [])]
  }
  for (const c of pending) {
    if (c.kind === 'event.save') {
      const data = c.data as EventSaveData
      if (!data.existing) {
        const made = newEventFrom(data)
        if (made && made.calendarHref === calendarHref) put(made)
        continue
      }
      const was = data.existing
      const occurrence = !!was.recurrenceId
      const moved = data.calendarHref !== was.calendarHref
      const touched = (e: CalendarEvent): boolean => e.href === was.href && (!occurrence || e.id === was.id)
      if (moved) {
        // Out of the calendar it was in, into the other one (the occurrence shown, until it's sent)
        list = list.filter((e) => e.href !== was.href)
        if (calendarHref === data.calendarHref) {
          const href = movedHref(was.href, data.calendarHref)
          put({ ...fromDraft(was, data.draft), id: `${href}#${was.recurrenceId ?? ''}`, href, calendarHref })
        }
      } else if (was.calendarHref === calendarHref) {
        const found = list.filter(touched)
        if (!found.length) put(fromDraft(was, data.draft))
        else
          list = list
            .map((e) => (touched(e) ? (e.id === was.id || !occurrence ? fromDraft(e, data.draft) : e) : e))
            .filter((e) => !touched(e) || overlaps(e, start, end))
      }
    } else if (c.kind === 'event.delete') {
      const { event, onlyThis } = c.data as EventDeleteData
      list = list.filter((e) => (onlyThis && event.recurrenceId ? e.id !== event.id : e.href !== event.href))
    } else if (c.kind === 'event.move') {
      const { event, calendarHref: to } = c.data as EventMoveData
      const moving = list.filter((e) => e.href === event.href)
      list = list.filter((e) => e.href !== event.href)
      if (calendarHref === to) {
        const href = movedHref(event.href, to)
        for (const e of moving.length ? moving : [event])
          put({ ...e, id: `${href}#${e.recurrenceId ?? ''}`, href, calendarHref: to })
      }
    } else if (c.kind === 'event.answer') {
      const { event, answer, onlyThis } = c.data as EventAnswerData
      list = list.map((e) =>
        e.href === event.href && (!onlyThis || e.id === event.id) ? { ...e, myAnswer: answer } : e
      )
    }
  }
  return list
}
