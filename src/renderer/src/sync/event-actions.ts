import type { CalendarEvent, CalendarInfo, EventPerson } from '@renderer/lib/caldav'
import { formatDate, formatEventTime } from '@renderer/lib/calendar-time'
import { retimeEventIcs } from '@renderer/lib/ical-edit'
import { fold } from '@renderer/lib/people'
import { setApp, showToast, useApp, type EventTemplate } from '@renderer/store/app'
import { allCalendars, useCalendar } from '@renderer/store/calendar'
import { usePrefs } from '@renderer/store/prefs'
import { copyText, openConversationWith, type PersonRef } from './actions'
import { myAddresses, nextcloudCalendarUrl, refreshCalendars, showCalendar } from './calendar'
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
  /** Edit, delete, cut */
  edit: boolean
  /** The user's own calendars it can move to (the current one included), or none */
  moveTo: CalendarInfo[]
  /** A copy can be added to one of the user's calendars */
  copy: boolean
}

export function eventRights(accountId: string, event: CalendarEvent): EventRights {
  const a = useCalendar.getState().accounts[accountId]
  const access = calendarAccess(accountId)
  const calendar = allCalendars(a).find((c) => c.href === event.calendarHref)
  const mine = !event.organizer || event.organizer.isMe
  const change = mayChange(access)
  // Events move between the user's own calendars (Nextcloud moves only within one owner's)
  const own = ownCalendars(accountId)
  const movable = change && !!calendar && own.includes(calendar) && own.length > 1
  return {
    calendar,
    answer: !!event.myAnswer && mayAnswer(access),
    edit: change && !!calendar?.writable && mine,
    moveTo: movable ? own : [],
    copy: change && own.length > 0
  }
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
  const mine = !event.organizer || event.organizer.isMe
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
    cut
      ? `“${event.title}” is cut: right-click another time and choose Paste to move it`
      : `“${event.title}” is copied: right-click another time and choose Paste`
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
    setApp({ modal: { type: 'event-edit', accountId, ...times, allDay: event.allDay, template } })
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
      template: templateOf(accountId, event)
    }
  })
}

/** Moves an event to another time; Nextcloud tells the invited people */
export async function rescheduleEvent(
  accountId: string,
  event: CalendarEvent,
  start: number,
  end: number
): Promise<boolean> {
  if (!allowed(accountId, 'change')) return false
  if (event.recurrenceId) {
    showToast('Repeating events are moved in the event’s Edit dialog', 'error')
    return false
  }
  try {
    for (let attempt = 0; ; attempt++) {
      const got = await window.hubbub.calendarObject(accountId, { method: 'GET', href: event.href })
      if (got.status !== 200) throw new Error(`The event could not be read (HTTP ${got.status})`)
      const res = await window.hubbub.calendarObject(accountId, {
        method: 'PUT',
        href: event.href,
        body: retimeEventIcs(got.body, start, end, event.allDay),
        etag: got.etag
      })
      if (res.status === 412 && attempt === 0) continue
      if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`)
      break
    }
    const when = `${formatDate(start, { weekday: 'short' })}${event.allDay ? '' : `, ${formatEventTime({ ...event, start, end })}`}`
    showToast(event.attendees.length ? `Moved to ${when}; the invited people are told` : `Moved to ${when}`)
    void refreshCalendars(accountId, true)
    return true
  } catch (err) {
    showToast(`The event couldn’t be moved: ${errorText(err)}`, 'error')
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
    showToast(`The conversation couldn’t be opened: ${errorText(err)}`, 'error')
  }
}

/** The event as text: what, when, where and how to join */
export function copyEventDetails(event: CalendarEvent): void {
  const lines = [
    event.title,
    `${formatDate(event.start, { weekday: 'short' })} · ${formatEventTime(event)}`,
    event.location ? `Where: ${event.location}` : '',
    event.onlineMeeting && event.onlineMeeting.url !== event.location
      ? `${event.onlineMeeting.service}: ${event.onlineMeeting.url}`
      : '',
    event.description ? `\n${event.description}` : ''
  ]
  void copyText(lines.filter(Boolean).join('\n'), 'Event details copied')
}

export function openInNextcloud(accountId: string, event: CalendarEvent): void {
  void window.hubbub.app.openExternal(nextcloudCalendarUrl(accountId, event.start))
}
