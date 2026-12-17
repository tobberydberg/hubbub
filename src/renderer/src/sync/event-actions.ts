import { t } from '@renderer/i18n'
import { isMsHref } from '@renderer/lib/graph-map'
import { msRemovalDeclines, retimeMsEvent } from './ms-calendar'
import type { CalendarEvent, CalendarInfo, EventPerson } from '@renderer/lib/caldav'
import { addDays, formatDate, formatEventTime } from '@renderer/lib/calendar-time'
import { daysBetween } from '@renderer/lib/calendar-drag'
import { retimeEventIcs, retimeOccurrenceIcs, retimeSeriesIcs } from '@renderer/lib/ical-edit'
import { fold } from '@renderer/lib/people'
import { setApp, showToast, useApp, type EventTemplate } from '@renderer/store/app'
import { allCalendars, useCalendar } from '@renderer/store/calendar'
import { usePrefs } from '@renderer/store/prefs'
import { openConversationWith, type PersonRef } from './actions'
import {
  calendarAddresses,
  myAddresses,
  nextcloudCalendarUrl,
  refreshCalendars,
  showCalendar
} from './calendar'
import { allowed, calendarAccess, mayAnswer, mayChange } from './calendar-access'
import { saveEvent } from './calendar-edit'
import { loadDirectory } from './people'

// What the calendar's right-click menu does with an event: copy, cut and paste it to another time,
// duplicate it, and reach the people invited by mail or in a Talk conversation.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** What may be done with an event, from the calendar it is in and the calendar settings */
export interface EventRights {
  calendar?: CalendarInfo
  /** Yes, Maybe and No */
  answer: boolean
  /** Edit, cut: the user's own events in a calendar they can change */
  edit: boolean
  /**
   * Delete: any event in a calendar the user can change; someone else's meeting is removed from the
   * calendar ("Remove from calendar", see `others`)
   */
  remove: boolean
  /** Someone else's meeting (an invitation, one added from a mail) */
  others: boolean
  /** The user's own calendars it can move to (the current one included), or none */
  moveTo: CalendarInfo[]
  /** A copy can be added to one of the user's calendars */
  copy: boolean
}

export function eventRights(accountId: string, event: CalendarEvent): EventRights {
  const a = useCalendar.getState().accounts[accountId]
  const access = calendarAccess(accountId)
  const calendar = allCalendars(a).find((c) => c.href === event.calendarHref)
  const mine = isOwnEvent(event)
  const change = mayChange(access)
  // Events move between the user's own calendars (Nextcloud moves only within one owner's)
  const own = ownCalendars(accountId)
  const movable = change && !!calendar && own.includes(calendar) && own.length > 1
  return {
    calendar,
    answer: !!event.myAnswer && mayAnswer(access),
    edit: change && !!calendar?.writable && mine,
    remove: change && !!calendar?.writable,
    others: !mine,
    moveTo: movable ? own : [],
    copy: change && own.length > 0
  }
}

/** The user's own event: no organizer (no one invited), or organized by them */
export const isOwnEvent = (event: CalendarEvent): boolean => !event.organizer || event.organizer.isMe

/**
 * Whether removing someone else's meeting from the calendar tells its organizer that the user declined.
 * Nextcloud does that itself when an invitee deletes a meeting (sabre/vobject's iTip broker: a REPLY with
 * PARTSTAT=DECLINED, for one occurrence too), as long as the user is among the invitees at an address
 * their calendar knows, the organizer isn't marked SCHEDULE-AGENT=CLIENT, it isn't cancelled and not
 * declined already, and the calendar is the user's own. Microsoft: Hubbub declines it first (see
 * msRemovalDeclines).
 */
export function removalTells(accountId: string, event: CalendarEvent): boolean {
  if (isOwnEvent(event)) return false
  const a = useCalendar.getState().accounts[accountId]
  if (isMsHref(event.href)) return msRemovalDeclines(event, a?.microsoft ?? [])
  if (event.status === 'CANCELLED' || event.noReplies || event.myAnswer === 'DECLINED') return false
  if (allCalendars(a).find((c) => c.href === event.calendarHref)?.sharedBy) return false
  const known = new Set(calendarAddresses(accountId))
  return event.attendees.some((p) => p.isMe && !!p.email && known.has(p.email.toLowerCase()))
}

/**
 * Why an event can't be moved or resized with the mouse, or null when it can: a calendar Hubbub may only
 * view, a read-only calendar, or someone else's meeting
 */
export function dragBlock(accountId: string, event: CalendarEvent): string | null {
  const rights = eventRights(accountId, event)
  if (rights.edit) return null
  if (!mayChange(calendarAccess(accountId))) return t('calendar:view.dragNotAllowed')
  if (!rights.calendar?.writable) return t('calendar:view.dragReadOnly')
  return t('calendar:view.dragOnlyOrganizer')
}

/** The user's own calendars that events can be added to */
function ownCalendars(accountId: string): CalendarInfo[] {
  const calendars = useCalendar.getState().accounts[accountId]?.calendars ?? []
  return calendars.filter((c) => c.writable && !c.sharedBy && !c.subscription)
}

/** Where a copy goes: the original's calendar when it is one of the user's own, else the default one */
function copyTarget(accountId: string, event: CalendarEvent): string | undefined {
  const own = ownCalendars(accountId)
  const preferred = usePrefs.getState().defaultCalendars[accountId]
  return (own.find((c) => c.href === event.calendarHref) ?? own.find((c) => c.href === preferred) ?? own[0])
    ?.href
}

/** Everyone invited, the organizer included, without the user */
function others(event: CalendarEvent): EventPerson[] {
  return [...(event.organizer ? [event.organizer] : []), ...event.attendees].filter((p) => !p.isMe)
}

/** A copy takes the invitees only of the user's own meetings: a copy of someone else's is private */
function templateOf(accountId: string, event: CalendarEvent): EventTemplate {
  const mine = isOwnEvent(event)
  return {
    title: event.title,
    location: event.location ?? '',
    description: event.description ?? '',
    reminder: event.reminders[0] ?? null,
    attendees: mine
      ? event.attendees.filter((p) => !p.isMe && p.email).map((p) => ({ name: p.name, email: p.email! }))
      : [],
    calendarHref: copyTarget(accountId, event)
  }
}

export function copyEvent(accountId: string, event: CalendarEvent, cut = false): void {
  useCalendar.setState((s) => void (s.clipboard = { accountId, event, cut }))
  showToast(
    cut ? t('notices:events.cut', { title: event.title }) : t('notices:events.copied', { title: event.title })
  )
}

/** The pasted event's new time: at `start`, as long as the original; an all-day one on that day */
function pastedTimes(event: CalendarEvent, start: number, allDay: boolean): { start: number; end: number } {
  const length = event.end - event.start
  if (event.allDay) {
    const d = new Date(start)
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
    return { start: day, end: day + length }
  }
  // A timed event pasted on a whole day keeps its time of day
  if (allDay) {
    const from = new Date(event.start)
    const d = new Date(start)
    d.setHours(from.getHours(), from.getMinutes(), 0, 0)
    return { start: d.getTime(), end: d.getTime() + length }
  }
  return { start, end: start + length }
}

/**
 * Pastes the copied or cut event at a time. A cut event moves there; a copy is added, straight away
 * when nobody is invited, else in the event dialog so the invitations are sent knowingly.
 */
export async function pasteEvent(accountId: string, start: number, allDay: boolean): Promise<void> {
  const clip = useCalendar.getState().clipboard
  if (!clip || clip.accountId !== accountId || !allowed(accountId, 'change')) return
  const { event, cut } = clip
  const times = pastedTimes(event, start, allDay)
  if (cut) {
    if (await rescheduleEvent(accountId, event, times.start, times.end)) {
      useCalendar.setState((s) => void (s.clipboard = null))
    }
    return
  }
  const template = templateOf(accountId, event)
  if (template.attendees.length || !template.calendarHref) {
    setApp({
      modal: {
        type: 'event-edit',
        accountId,
        ...times,
        allDay: event.allDay,
        template: { ...template, copy: true }
      }
    })
    return
  }
  await saveEvent(accountId, {
    calendarHref: template.calendarHref,
    draft: { ...template, ...times, allDay: event.allDay, repeat: null }
  })
}

/** Opens the event dialog with a copy of the event at the same time, to change before saving */
export function duplicateEvent(accountId: string, event: CalendarEvent): void {
  setApp({
    modal: {
      type: 'event-edit',
      accountId,
      start: event.start,
      end: event.end,
      allDay: event.allDay,
      template: { ...templateOf(accountId, event), copy: true }
    }
  })
}

/** An event's new time, as a drag and its toast say it: the day and time, or the days of an all-day event */
export function whenText(event: CalendarEvent, to: { start: number; end: number }): string {
  const day = formatDate(to.start, { weekday: 'short' })
  if (!event.allDay) return `${day}, ${formatEventTime({ ...event, ...to })}`
  const last = addDays(to.end, -1)
  return daysBetween(to.start, last) > 0 ? `${day} – ${formatDate(last, { weekday: 'short' })}` : day
}

/**
 * Moves an event to another time; Nextcloud tells the invited people. One occurrence of a repeating event
 * moves on its own (`scope` "this"), or the whole series as much ("all"); without a scope it isn't moved.
 */
export async function rescheduleEvent(
  accountId: string,
  event: CalendarEvent,
  start: number,
  end: number,
  scope?: 'this' | 'all'
): Promise<boolean> {
  if (!allowed(accountId, 'change')) return false
  const occurrence = event.recurrenceId
  if (occurrence && !scope) {
    showToast(t('notices:events.repeatingMove'), 'error')
    return false
  }
  const series = !!occurrence && scope === 'all'
  try {
    if (isMsHref(event.href)) {
      if (!(await retimeMsEvent(accountId, event, start, end, scope))) return false
    } else {
      const edit = (ics: string): string =>
        !occurrence
          ? retimeEventIcs(ics, start, end, event.allDay)
          : series
            ? retimeSeriesIcs(ics, event, start, end, event.allDay)
            : retimeOccurrenceIcs(ics, occurrence, start, end, event.allDay)
      for (let attempt = 0; ; attempt++) {
        const got = await window.hubbub.calendarObject(accountId, { method: 'GET', href: event.href })
        if (got.status !== 200) throw new Error(t('notices:events.readFailed', { status: got.status }))
        const res = await window.hubbub.calendarObject(accountId, {
          method: 'PUT',
          href: event.href,
          body: edit(got.body),
          etag: got.etag
        })
        if (res.status === 412 && attempt === 0) continue
        if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`)
        break
      }
    }
    const told = event.attendees.some((a) => !a.isMe)
    const when = whenText(event, { start, end })
    // Only its start or its end dragged: changed, not moved
    const resized = start === event.start || end === event.end
    showToast(
      series
        ? told
          ? t('notices:events.seriesMovedAndTold', { title: event.title })
          : t('notices:events.seriesMoved', { title: event.title })
        : resized
          ? told
            ? t('notices:events.changedToAndTold', { when })
            : t('notices:events.changedTo', { when })
          : told
            ? t('notices:events.movedToWhenAndTold', { when })
            : t('notices:events.movedTo', { name: when })
    )
    // Done once the calendar shows it there (a drag shows it there until then)
    if (!isMsHref(event.href)) await refreshCalendars(accountId, true).catch(() => undefined)
    return true
  } catch (err) {
    showToast(t('notices:events.moveFailed', { error: errorText(err) }), 'error')
    return false
  }
}

/** The invited people's email addresses, not the user's own */
export function participantEmails(accountId: string, event: CalendarEvent): string[] {
  const mine = new Set(myAddresses(accountId).map((e) => e.toLowerCase()))
  const emails = others(event).flatMap((p) => (p.email ? [p.email.toLowerCase()] : []))
  return [...new Set(emails)].filter((e) => !mine.has(e))
}

/** A new mail to everyone invited, in the system's mail app */
export function emailParticipants(accountId: string, event: CalendarEvent): void {
  const to = participantEmails(accountId, event)
  if (!to.length) return
  const url = `mailto:${to.map(encodeURIComponent).join(',')}?subject=${encodeURIComponent(event.title)}`
  void window.hubbub.app.openExternal(url)
}

/** The invited people who have an account on the server, matched by address or name */
export async function participantUsers(accountId: string, event: CalendarEvent): Promise<PersonRef[]> {
  const { people } = await loadDirectory(accountId)
  const self = useApp.getState().accounts[accountId]?.user?.id
  const found = new Map<string, PersonRef>()
  for (const p of others(event)) {
    const email = p.email?.toLowerCase()
    const name = fold(p.name)
    const user = people.find(
      (u) => (email && u.subline?.toLowerCase() === email) || (name && fold(u.name) === name)
    )
    if (user && user.id !== self) found.set(user.id, { id: user.id, name: user.name })
  }
  return [...found.values()]
}

/** Opens a direct message with the invited people of this server (a group message for several) */
export async function messageParticipants(accountId: string, people: PersonRef[]): Promise<void> {
  try {
    showCalendar(accountId, false)
    await openConversationWith(accountId, people)
  } catch (err) {
    showToast(t('notices:events.conversationFailed', { error: errorText(err) }), 'error')
  }
}

export function openInNextcloud(accountId: string, event: CalendarEvent): void {
  void window.hubbub.app.openExternal(nextcloudCalendarUrl(accountId, event.start))
}
