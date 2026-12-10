import type { CalendarEvent } from './caldav'

// Event reminders that stay until you handle them, like macOS Calendar's and Outlook's: when a reminder of
// an event is due, it goes into the Reminders window and stays there until it is snoozed or dismissed.
// Here what is due when, what a reminder is called, and how Nextcloud's own reminder notification is
// matched to the reminder Hubbub already shows (sync/event-reminders.ts does the rest).

const MINUTE = 60_000

/** A reminder of one occurrence of an event, as the Reminders window shows it */
export interface ReminderItem {
  /** Server, event, occurrence and alarm time (see reminderKey) */
  key: string
  accountId: string
  /** The event in Hubbub's calendar (CalendarEvent.id); not for a reminder only Nextcloud knows of */
  eventId?: string
  uid?: string
  title: string
  /** Not known for a reminder only Nextcloud knows of */
  start?: number
  end?: number
  allDay?: boolean
  /** When the reminder was due */
  alarmAt: number
  location?: string
  calendar?: string
  talkToken?: string
  /** A meeting elsewhere (Teams, Zoom, …) to join */
  meetingUrl?: string
  meetingService?: string
  /** What Nextcloud's notification says, for a reminder only Nextcloud knows of */
  detail?: string
  /** Nextcloud's notifications about this reminder: dismissing it dismisses them too */
  serverIds: number[]
}

/** Server, event (UID), occurrence (its start) and alarm time: what a dismissed reminder is kept by */
export const reminderKey = (accountId: string, uid: string, start: number, alarmAt: number): string =>
  `${accountId}|${uid}|${start}|${alarmAt}`

/** The occurrence a key belongs to: a later alarm of the same occurrence takes the earlier one's place */
export const occurrenceOf = (key: string): string => key.slice(0, key.lastIndexOf('|'))

/** Reminders of events whose time passed while Hubbub wasn't running are shown up to this late */
export const LATE_LIMIT = 12 * 60 * MINUTE

/** Events that remind: not cancelled, not declined */
const reminds = (e: CalendarEvent): boolean => e.status !== 'CANCELLED' && e.myAnswer !== 'DECLINED'

/**
 * The reminders due now: an event's alarm time has come, and the event hasn't ended (a reminder that came
 * while Hubbub wasn't running still shows, up to LATE_LIMIT late). The latest alarm of each occurrence.
 */
export function dueAlarms(events: CalendarEvent[], now: number): { event: CalendarEvent; alarmAt: number }[] {
  const out: { event: CalendarEvent; alarmAt: number }[] = []
  for (const e of events) {
    if (!reminds(e) || e.end <= now) continue
    const due = e.reminders
      .map((m) => e.start - m * MINUTE)
      .filter((at) => at <= now && at > now - LATE_LIMIT)
    if (due.length) out.push({ event: e, alarmAt: Math.max(...due) })
  }
  return out
}

/** The next time one of these events' reminders is due, to look again then */
export function nextAlarm(events: CalendarEvent[], now: number): number | null {
  let next: number | null = null
  for (const e of events) {
    if (!reminds(e)) continue
    for (const m of e.reminders) {
      const at = e.start - m * MINUTE
      if (at > now && (next === null || at < next)) next = at
    }
  }
  return next
}

export function itemFor(
  accountId: string,
  event: CalendarEvent,
  alarmAt: number,
  calendar?: string
): ReminderItem {
  return {
    key: reminderKey(accountId, event.uid, event.start, alarmAt),
    accountId,
    eventId: event.id,
    uid: event.uid,
    title: event.title,
    start: event.start,
    end: event.end,
    allDay: event.allDay,
    alarmAt,
    ...(event.location ? { location: event.location } : {}),
    ...(calendar ? { calendar } : {}),
    ...(event.talkToken ? { talkToken: event.talkToken } : {}),
    ...(event.onlineMeeting && !event.talkToken
      ? { meetingUrl: event.onlineMeeting.url, meetingService: event.onlineMeeting.service }
      : {}),
    serverIds: []
  }
}

/**
 * When an event is, said from now: "in 5 minutes", "now", "started 3 minutes ago". Minutes up to an
 * hour, then hours; an all-day event is today, or tomorrow.
 */
export type When =
  | { kind: 'in' | 'ago'; minutes: number }
  | { kind: 'in' | 'ago'; hours: number }
  | { kind: 'now' }
  | { kind: 'today' | 'tomorrow' }

export function whenOf(item: Pick<ReminderItem, 'start' | 'allDay'>, now: number): When | null {
  if (item.start === undefined) return null
  if (item.allDay) {
    const today = new Date(now)
    today.setHours(0, 0, 0, 0)
    return item.start <= today.getTime() ? { kind: 'today' } : { kind: 'tomorrow' }
  }
  const diff = item.start - now
  const minutes = Math.round(Math.abs(diff) / MINUTE)
  if (minutes < 1) return { kind: 'now' }
  const kind = diff > 0 ? 'in' : 'ago'
  if (minutes < 60) return { kind, minutes }
  return { kind, hours: Math.floor(minutes / 60) }
}

/** Snoozing: for so many minutes, or until the event starts (offered while it hasn't) */
export type SnoozeChoice = 5 | 10 | 15 | 60 | 'start'

export const SNOOZE_MINUTES: SnoozeChoice[] = [5, 10, 15, 60]

export function snoozeUntil(choice: SnoozeChoice, item: Pick<ReminderItem, 'start'>, now: number): number {
  if (choice === 'start') return item.start !== undefined && item.start > now ? item.start : now + 5 * MINUTE
  return now + choice * MINUTE
}

/** Snoozing until it starts is offered from a minute before */
export const canSnoozeToStart = (item: Pick<ReminderItem, 'start' | 'allDay'>, now: number): boolean =>
  item.start !== undefined && !item.allDay && item.start - now >= MINUTE

/** Nextcloud's reminder notification's title without " (in 10 minutes)" / " (5 minutes ago)" */
export const titleOfServerReminder = (subject: string): string => subject.replace(/\s*\([^()]*\)\s*$/, '')

/**
 * The reminder Nextcloud's notification is about. Nextcloud names the event by its UID's SHA-256
 * (the notification's object_id) and sends it when its background job runs (every 5 minutes or so), so
 * the alarm is the last one of an occurrence due by then. Null when no event shown in Hubbub has it.
 */
export function matchServerReminder(
  n: { object_id: string; datetime?: string },
  events: CalendarEvent[],
  uidHash: (uid: string) => string | undefined
): { event: CalendarEvent; alarmAt: number } | null {
  const sent = n.datetime ? Date.parse(n.datetime) : NaN
  if (Number.isNaN(sent)) return null
  let best: { event: CalendarEvent; alarmAt: number } | null = null
  const same = events.filter((e) => uidHash(e.uid) === n.object_id.toLowerCase())
  for (const e of same) {
    for (const m of e.reminders) {
      const at = e.start - m * MINUTE
      // Sent at the alarm time, or a little later; a minute's leeway for clocks that differ
      if (at > sent + MINUTE || at < sent - 30 * MINUTE) continue
      if (!best || at > best.alarmAt) best = { event: e, alarmAt: at }
    }
  }
  if (best) return best
  // A reminder Hubbub doesn't read (one at a set date and time): the next occurrence, at the time sent
  const next = same.filter((e) => e.end > sent).sort((a, b) => a.start - b.start)[0]
  return next ? { event: next, alarmAt: Math.floor(sent / MINUTE) * MINUTE } : null
}

/** What is remembered of handled reminders: when to forget it, and whether it was dismissed */
export interface Handled {
  until: number
  dismissed: boolean
}

/** A handled reminder is remembered until a day after its event ended (or a week, when that's unknown) */
export const rememberUntil = (item: Pick<ReminderItem, 'end' | 'alarmAt'>): number =>
  (item.end ?? item.alarmAt + 6 * 24 * 60 * MINUTE) + 24 * 60 * MINUTE

/** Handled reminders not worth remembering any more taken out */
export function pruneHandled(handled: Record<string, Handled>, now: number): Record<string, Handled> {
  const out: Record<string, Handled> = {}
  for (const [k, h] of Object.entries(handled)) if (h.until > now) out[k] = h
  return out
}
