import ICAL from 'ical.js'
import { t } from '@renderer/i18n'
import type { Answer } from './caldav'
import { timingOf } from './ical-edit'
import { timeOf } from './ics-expand'
import { repairIcs } from './ics-repair'

// Invitations that arrive by mail (iMIP: an iCalendar part with METHOD:REQUEST or CANCEL), as
// Hubbub puts them into a calendar: stored as a plain event, updated when the organizer sends a
// newer version (keeping the user's answer), and marked cancelled when they call it off.

export interface MailInvitation {
  method: 'REQUEST' | 'CANCEL'
  uid: string
  sequence: number
  title: string
  /** When it (the first occurrence) starts, ms */
  start: number
  /** Who sent it, for the debug log */
  organizer?: string
  /** When the last occurrence ends (ms), so meetings that are over are left alone */
  end: number
  /** The invitation as it is stored in a calendar: without METHOD */
  ics: string
}

const emailOf = (prop: ICAL.Property): string =>
  String(prop.getFirstValue() ?? '')
    .replace(/^mailto:/i, '')
    .toLowerCase()

/** An invitation from a mail's calendar part, or null when it isn't one Hubbub handles */
export function parseMailInvitation(text: string, method: string): MailInvitation | null {
  const m = method.toUpperCase()
  if (m !== 'REQUEST' && m !== 'CANCEL') return null
  let calendar: ICAL.Component
  try {
    // Set right where the calendar would misread it (times written otherwise, zones named the Windows way)
    calendar = new ICAL.Component(ICAL.parse(repairIcs(text)))
  } catch {
    return null
  }
  const events = calendar.getAllSubcomponents('vevent')
  const master = events.find((v) => !v.hasProperty('recurrence-id')) ?? events[0]
  const uid = master?.getFirstPropertyValue('uid')?.toString()
  if (!master || !uid) return null
  calendar.removeAllProperties('method')
  const event = new ICAL.Event(master)
  // A repeating series counts as current, whatever its first occurrence
  const end = master.hasProperty('rrule')
    ? Number.POSITIVE_INFINITY
    : (() => {
        const last = event.endDate ?? event.startDate
        return last ? timeOf(last) : 0
      })()
  return {
    method: m,
    uid,
    sequence: Number(master.getFirstPropertyValue('sequence') ?? 0),
    title: event.summary || t('calendar:untitledEvent'),
    start: event.startDate ? timeOf(event.startDate) : 0,
    organizer: String(master.getFirstPropertyValue('organizer') ?? '').replace(/^mailto:/i, '') || undefined,
    end,
    ics: calendar.toString()
  }
}

/** The sequence number of a stored event */
export function sequenceOf(ics: string): number {
  try {
    const calendar = new ICAL.Component(ICAL.parse(ics))
    const events = calendar.getAllSubcomponents('vevent')
    const master = events.find((v) => !v.hasProperty('recurrence-id')) ?? events[0]
    return Number(master?.getFirstPropertyValue('sequence') ?? 0)
  } catch {
    return 0
  }
}

/** A changed occurrence of a series that still takes place when the series has it */
const unmoved = (v: ICAL.Component): boolean => {
  const rid = v.getFirstPropertyValue('recurrence-id') as ICAL.Time | null
  const start = v.getFirstPropertyValue('dtstart') as ICAL.Time | null
  return !!rid && !!start && rid.toJSDate().getTime() === start.toJSDate().getTime()
}

/** Your answer in a part of an event, set to "not answered" with the organizer asking for one */
function setMyAnswer(v: ICAL.Component, mine: Set<string>, answer: string): void {
  for (const a of v.getAllProperties('attendee')) {
    if (!mine.has(emailOf(a))) continue
    a.setParameter('partstat', answer)
    if (answer === 'NEEDS-ACTION') a.setParameter('rsvp', 'TRUE')
  }
}

/**
 * The organizer's newer version of an event, with the user's own answer kept from the stored one where
 * the time stayed the same. Moved to another time (or repeating differently), it waits for an answer
 * again, as in Outlook: the user may not be free then.
 */
export function updatedInvitation(stored: string, incoming: string, myEmails: string[]): string {
  const mine = new Set(myEmails.map((e) => e.toLowerCase()))
  const answers = new Map<string, string>()
  const timings = new Map<string, string>()
  const old = new ICAL.Component(ICAL.parse(stored))
  for (const v of old.getAllSubcomponents('vevent')) {
    const rid = v.getFirstPropertyValue('recurrence-id')?.toString() ?? ''
    timings.set(rid, timingOf(v))
    for (const a of v.getAllProperties('attendee')) {
      const partstat = a.getParameter('partstat')
      if (mine.has(emailOf(a)) && typeof partstat === 'string') answers.set(rid, partstat)
    }
  }
  const next = new ICAL.Component(ICAL.parse(incoming))
  next.removeAllProperties('method')
  const events = next.getAllSubcomponents('vevent')
  const master = events.find((v) => !v.hasProperty('recurrence-id'))
  const seriesKept = !!master && timings.get('') === timingOf(master)
  for (const v of events) {
    const rid = v.getFirstPropertyValue('recurrence-id')?.toString() ?? ''
    const answer = answers.get(rid) ?? answers.get('')
    if (!answer) continue
    const before = timings.get(rid)
    const same = before !== undefined ? before === timingOf(v) : !!rid && seriesKept && unmoved(v)
    setMyAnswer(v, mine, same ? answer : 'NEEDS-ACTION')
  }
  return next.toString()
}

/**
 * The stored event marked as cancelled, as calendars show a called-off meeting, noting the
 * cancellation's version so that only a newer invitation brings the meeting back
 */
export function cancelledInvitation(stored: string, sequence: number): string {
  const calendar = new ICAL.Component(ICAL.parse(stored))
  for (const v of calendar.getAllSubcomponents('vevent')) {
    v.updatePropertyWithValue('status', 'CANCELLED')
    v.updatePropertyWithValue(CANCEL_SEQUENCE, String(sequence))
  }
  return calendar.toString()
}

const CANCEL_SEQUENCE = 'x-hubbub-cancel-sequence'

/** Whether a stored event is cancelled, and by which version (null when Hubbub didn't note it) */
export function cancellationOf(ics: string): { cancelled: boolean; sequence: number | null } {
  try {
    const calendar = new ICAL.Component(ICAL.parse(ics))
    const events = calendar.getAllSubcomponents('vevent')
    const master = events.find((v) => !v.hasProperty('recurrence-id')) ?? events[0]
    const cancelled = String(master?.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED'
    const noted = master?.getFirstPropertyValue(CANCEL_SEQUENCE)
    return { cancelled, sequence: noted === null || noted === undefined ? null : Number(noted) }
  } catch {
    return { cancelled: false, sequence: null }
  }
}

/**
 * Whether an invitation brings a cancelled meeting back: it has to be newer than the cancellation,
 * or, when the cancellation's version wasn't noted, at least as new as the stored event
 */
export function revives(stored: string, sequence: number): boolean {
  const c = cancellationOf(stored)
  if (!c.cancelled) return false
  return c.sequence === null ? sequence >= sequenceOf(stored) : sequence > c.sequence
}

/** A file name for an imported invitation, from its UID where that is safe */
export function invitationFileName(uid: string): string {
  return /^[\w.@-]{1,120}$/.test(uid) ? `${uid}.ics` : `hubbub-${crypto.randomUUID()}.ics`
}

/**
 * Where the calendar says it already keeps the event, from its answer to a refused new event: newer
 * Nextcloud versions name the event with the same UID (CalDAV's no-uid-conflict). As a file in `folder`,
 * the calendar written to; undefined when the answer names none.
 */
export function conflictHref(answer: string, folder: string): string | undefined {
  const named = /<(?:[\w-]+:)?no-uid-conflict[^>]*>\s*<(?:[\w-]+:)?href[^>]*>([^<]+)</.exec(answer)?.[1]
  const file = named?.trim().replace(/\/+$/, '').split('/').pop()
  if (!file) return undefined
  let name = file.replace(/&amp;/g, '&')
  try {
    name = decodeURIComponent(name)
  } catch {
    // Not encoded: taken as it is
  }
  return `${folder.replace(/\/?$/, '/')}${encodeURIComponent(name)}`
}

/**
 * The invitation with its organizer marked as scheduling it themselves (SCHEDULE-AGENT=CLIENT), or
 * without that mark. Saving an invitation as a new event makes Nextcloud tell the organizer the
 * user's answer: "needs action", which Outlook shows as accepted. Marked, Nextcloud sends nothing.
 */
export function scheduledByClient(ics: string, on: boolean, invitees = true): string {
  const calendar = new ICAL.Component(ICAL.parse(ics))
  for (const v of calendar.getAllSubcomponents('vevent')) {
    // The organizer's mark keeps your answers to yourself; the invitees' marks keep a meeting you
    // organize from inviting them. Only for a meeting you organize: Nextcloud leaves a marked invitee's
    // answer out of what it remembers, so taking the marks off later looked like your first answer
    // ("needs action") and was mailed to the organizer.
    const marked = on && !invitees ? [] : v.getAllProperties('attendee')
    for (const p of [...v.getAllProperties('organizer'), ...marked]) {
      if (on) p.setParameter('schedule-agent', 'CLIENT')
      else p.removeParameter('schedule-agent')
    }
  }
  return calendar.toString()
}

const emailIn = (prop: ICAL.Property | null): string =>
  String(prop?.getFirstValue() ?? '')
    .replace(/^mailto:/i, '')
    .toLowerCase()

/** Whether you organize the meeting or are among its invitees (by any of your addresses) */
export function includesMe(ics: string, myEmails: string[]): boolean {
  const mine = new Set(myEmails.map((e) => e.toLowerCase()))
  const calendar = new ICAL.Component(ICAL.parse(ics))
  return calendar
    .getAllSubcomponents('vevent')
    .some(
      (v) =>
        mine.has(emailIn(v.getFirstProperty('organizer'))) ||
        v.getAllProperties('attendee').some((a) => mine.has(emailIn(a)))
    )
}

/**
 * The invitation with you among the invitees, unanswered, when it reached you without listing you:
 * forwarded to you, or sent to an address of yours the calendar doesn't know. Answering then reaches
 * the organizer as from someone the meeting was forwarded to, as in Outlook.
 */
export function withMe(
  ics: string,
  me: { email: string; name: string },
  myEmails: string[],
  /** Your answer so far, when an update arrives without you (forwarded to you) */
  partstat = 'NEEDS-ACTION'
): string {
  if (includesMe(ics, myEmails)) return ics
  const calendar = new ICAL.Component(ICAL.parse(ics))
  for (const v of calendar.getAllSubcomponents('vevent')) {
    const attendee = new ICAL.Property('attendee', v)
    attendee.setValue(`mailto:${me.email}`)
    if (me.name) attendee.setParameter('cn', me.name)
    attendee.setParameter('role', 'REQ-PARTICIPANT')
    attendee.setParameter('partstat', partstat)
    if (partstat === 'NEEDS-ACTION') attendee.setParameter('rsvp', 'TRUE')
    v.addProperty(attendee)
  }
  return calendar.toString()
}

/** Your answer in a stored event (its series), or undefined when you're not among the invitees */
export function myAnswerIn(ics: string, myEmails: string[]): string | undefined {
  const mine = new Set(myEmails.map((e) => e.toLowerCase()))
  const calendar = new ICAL.Component(ICAL.parse(ics))
  const events = calendar.getAllSubcomponents('vevent')
  const master = events.find((v) => !v.hasProperty('recurrence-id')) ?? events[0]
  const me = master?.getAllProperties('attendee').find((a) => mine.has(emailIn(a)))
  const partstat = me?.getParameter('partstat')
  return typeof partstat === 'string' ? partstat.toUpperCase() : undefined
}

/** Whether you organize the meeting (by any of your addresses) */
export function organizedByMe(ics: string, myEmails: string[]): boolean {
  const mine = new Set(myEmails.map((e) => e.toLowerCase()))
  try {
    const calendar = new ICAL.Component(ICAL.parse(ics))
    return calendar
      .getAllSubcomponents('vevent')
      .some((v) => mine.has(emailIn(v.getFirstProperty('organizer'))))
  } catch {
    return false
  }
}

/** The organizer's address of a meeting (its series), lowercase; '' when it has none */
export function organizerOf(ics: string): string {
  try {
    const events = new ICAL.Component(ICAL.parse(ics)).getAllSubcomponents('vevent')
    const master = events.find((v) => !v.hasProperty('recurrence-id')) ?? events[0]
    return master ? emailIn(master.getFirstProperty('organizer')) : ''
  } catch {
    return ''
  }
}

/**
 * Why an update or cancellation from mail may not change the meeting in the calendar, or null when it
 * may. Anyone can send a mail with a meeting's UID (every invitee has it), so only mail naming the
 * meeting's own organizer counts, and the user's own meetings and events aren't changed by mail at all.
 */
export function refusedChange(stored: string, incoming: string, myEmails: string[]): string | null {
  if (organizedByMe(stored, myEmails)) return 'you organize this meeting'
  const organizer = organizerOf(stored)
  if (!organizer) return 'it’s your own event, not an invitation'
  const from = organizerOf(incoming)
  if (from !== organizer) return `it names ${from || 'no one'} as the organizer, not ${organizer}`
  return null
}

/**
 * What a mail would change in the meeting as the calendar has it: call it off, or bring it up to date
 * (or back), or nothing (null), because it's older, already so, or may not change the meeting at all
 */
export function pendingChange(
  stored: string,
  inv: Pick<MailInvitation, 'method' | 'sequence' | 'ics'>,
  myEmails: string[]
): 'cancel' | 'update' | null {
  if (refusedChange(stored, inv.ics, myEmails)) return null
  if (inv.method === 'CANCEL')
    return !cancellationOf(stored).cancelled && inv.sequence >= sequenceOf(stored) ? 'cancel' : null
  return inv.sequence > sequenceOf(stored) || revives(stored, inv.sequence) ? 'update' : null
}

/** Before this, a start is a placeholder (Outlook writes 1601-01-01 into some replies), not a date */
const EARLIEST = Date.UTC(1900, 0, 1)

/**
 * A mail's invitation part at a glance: its UID, title and when it starts (ms), for the banner above the
 * message. A start that's missing, unreadable or a placeholder is null: the banner shows no date then.
 * (The banner reads the time with ical.js, lib/mail-calendar.ts eventWhen; this start is for a file that
 * can't be read so.) Only the event's own lines count: a time zone's definition before it has starts of
 * its own (1601, 1970) that aren't the event's.
 */
export function invitationGlance(ics: string): { uid?: string; summary?: string; start: number | null } {
  const all = ics.replace(/\r?\n[ \t]/g, '')
  const at = all.search(/^BEGIN:VEVENT\s*$/im)
  const unfold = at < 0 ? all : all.slice(at)
  const uid = /^UID[^:]*:(.*)$/im.exec(unfold)?.[1]?.trim() || undefined
  const summary =
    /^SUMMARY[^:]*:(.*)$/im
      .exec(unfold)?.[1]
      ?.trim()
      .replace(/\\([,;\\])/g, '$1') || undefined
  const m = /^DTSTART[^:]*:(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?/im.exec(unfold)
  if (!m) return { uid, summary, start: null }
  const [, y, mo, d, h, mi, , z] = m
  const local = !!h && !z
  const start = local
    ? new Date(+y, +mo - 1, +d, +h, +mi).getTime()
    : Date.UTC(+y, +mo - 1, +d, +(h ?? 0), +(mi ?? 0))
  const fine = Number.isFinite(start) && start >= EARLIEST && +mo >= 1 && +mo <= 12 && +d >= 1 && +d <= 31
  return { uid, summary, start: fine ? start : null }
}

/** What Settings → Mail says to do with an invitation's mail once it's answered from the mail */
export type InviteTrash = 'off' | 'accepted' | 'attending' | 'answered'

/** Whether this answer moves the invitation's mail to Trash: a yes, a yes or maybe, or any answer, as chosen */
export function trashesInvitation(setting: InviteTrash, answer: Answer): boolean {
  if (setting === 'accepted') return answer === 'ACCEPTED'
  if (setting === 'attending') return answer === 'ACCEPTED' || answer === 'TENTATIVE'
  if (setting === 'answered') return answer === 'ACCEPTED' || answer === 'TENTATIVE' || answer === 'DECLINED'
  return false
}
