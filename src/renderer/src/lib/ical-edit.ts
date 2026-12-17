import ICAL from 'ical.js'
import { privacyOfClass, type Answer, type EventAttachment, type Geo, type Privacy } from './caldav'
import { fromRRule, toRRule, type RepeatRule } from './repeat'

// Writing events: new ones, changes to existing ones, answers to invitations and removing one
// occurrence of a repeating event. Changes are made to the event as the server has it, so whatever
// Hubbub doesn't know about (other apps' properties, extra reminders' details) stays as it was.
//
// Times are written in the user's time zone by name (TZID=Europe/Stockholm). Nextcloud knows the
// zones by name, so repeating events keep their local time across daylight saving changes.
//
// A stored event keeps the zone it was written in: its times are left untouched when they didn't
// change, and written in that same zone (with its VTIMEZONE, when it has one) when they did. The
// computer's own zone has no say in an event that's in another.

/** A repeat rule, no repeat (null), or 'keep' to leave the stored rule as it is */
export type Repeat = RepeatRule | null | 'keep'

export interface Invitee {
  name: string
  email: string
  /** A room booked for the meeting (CUTYPE=ROOM), not a person */
  room?: boolean
}

export interface EventDraft {
  title: string
  /** Milliseconds; for all-day events local midnight of the first and the day after the last day */
  start: number
  end: number
  allDay: boolean
  location: string
  description: string
  /** Minutes before the start, or null for no reminder */
  reminder: number | null
  repeat: Repeat
  /** Invited people, the organizer not included */
  attendees: Invitee[]
  /** Invitees may forward the invitation (Outlook/Teams respect this); undefined keeps what's stored */
  forwarding?: boolean
  /** Invitees may propose a new time (Outlook/Teams); undefined keeps what's stored */
  proposals?: boolean
  /** Files attached (as links); undefined keeps what's stored */
  attachments?: EventAttachment[]
  /** Who sees it when the calendar is shared; undefined keeps what's stored */
  privacy?: Privacy
  /** Where the place is on the map; null for nowhere, undefined keeps what's stored */
  geo?: Geo | null
}

/**
 * A draft for an event whose stored form couldn't be read (offline, or the server didn't answer): the
 * occurrence on screen doesn't carry its repeat rule, left-out days, attachments or invitation options,
 * so the dialog knows nothing of them, and they're saved as they are rather than as "none"
 */
export const keepUnread = (draft: EventDraft): EventDraft => ({
  ...draft,
  repeat: 'keep',
  forwarding: undefined,
  proposals: undefined,
  attachments: undefined
})

/**
 * A later draft over an earlier one for the same event, both waiting to be sent: what the later one
 * leaves as stored (see keepUnread) stays as the earlier one made it
 */
export const foldDrafts = (earlier: EventDraft, later: EventDraft): EventDraft => ({
  ...later,
  repeat: later.repeat === 'keep' ? earlier.repeat : later.repeat,
  forwarding: later.forwarding ?? earlier.forwarding,
  proposals: later.proposals ?? earlier.proposals,
  attachments: later.attachments ?? earlier.attachments,
  privacy: later.privacy ?? earlier.privacy,
  geo: later.geo !== undefined ? later.geo : earlier.geo
})

// Outlook's meeting options, as Exchange writes them into invitations (MS-OXCICAL)
const NO_FORWARD = 'x-microsoft-donotforwardmeeting'
const NO_COUNTER = 'x-microsoft-disallow-counter'

/** The invitation options of a stored event: whether invitees may forward it or propose a new time */
export function optionsOf(master: ICAL.Component): { forwarding: boolean; proposals: boolean } {
  const on = (name: string): boolean =>
    String(master.getFirstPropertyValue(name) ?? '').toUpperCase() === 'TRUE'
  return { forwarding: !on(NO_FORWARD), proposals: !on(NO_COUNTER) }
}

function setOption(vevent: ICAL.Component, name: string, allowed: boolean | undefined): void {
  if (allowed === undefined) return
  vevent.removeAllProperties(name)
  if (!allowed) vevent.addPropertyWithValue(name, 'TRUE')
}

export interface Organizer {
  name: string
  email: string
}

export const localTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

/** A local time as an iCalendar date-time (or date) in the user's time zone */
function setTime(vevent: ICAL.Component, name: 'dtstart' | 'dtend', ms: number, allDay: boolean): void {
  vevent.removeAllProperties(name)
  const d = new Date(ms)
  const time = ICAL.Time.fromData({
    year: d.getFullYear(),
    month: d.getMonth() + 1,
    day: d.getDate(),
    hour: allDay ? 0 : d.getHours(),
    minute: allDay ? 0 : d.getMinutes(),
    second: 0,
    isDate: allDay
  })
  const prop = new ICAL.Property(name, vevent)
  prop.setValue(time)
  if (!allDay) prop.setParameter('tzid', localTimeZone())
  vevent.addProperty(prop)
}

const utcNow = (): ICAL.Time => ICAL.Time.fromJSDate(new Date(), true)

// --- A stored event's times, in the zone they were written in ---

const DAY = 86_400_000

/** How a time is written: a date (all-day), in UTC, without a zone (the reader's own), or in a named zone */
type Form = { kind: 'date' } | { kind: 'utc' } | { kind: 'floating' } | { kind: 'zone'; tzid: string }

const formOf = (prop: ICAL.Property): Form => formOfValue(prop, prop.getFirstValue() as ICAL.Time)

/** The form of one of a property's values (the days left out of a series can be several in one) */
function formOfValue(prop: ICAL.Property, t: ICAL.Time): Form {
  if (t.isDate) return { kind: 'date' }
  const tzid = prop.getParameter('tzid')
  if (typeof tzid === 'string' && tzid) return { kind: 'zone', tzid }
  return t.zone === ICAL.Timezone.utcTimezone ? { kind: 'utc' } : { kind: 'floating' }
}

const sameForm = (a: Form, b: Form): boolean =>
  a.kind === b.kind && (a.kind !== 'zone' || a.tzid === (b as { tzid: string }).tzid)

/**
 * A time as it's written (its wall-clock numbers), as if they were UTC: to compare and move times by the
 * clock without any zone getting in the way
 */
const wallOf = (t: ICAL.Time): number =>
  Date.UTC(
    t.year,
    t.month - 1,
    t.day,
    t.isDate ? 0 : t.hour,
    t.isDate ? 0 : t.minute,
    t.isDate ? 0 : t.second
  )

const fields = (
  y: number,
  mo: number,
  d: number,
  h = 0,
  mi = 0,
  s = 0
): { year: number; month: number; day: number; hour: number; minute: number; second: number } => ({
  year: y,
  month: mo,
  day: d,
  hour: h,
  minute: mi,
  second: s
})

/** Wall-clock numbers (see wallOf) as a time written in a form */
function timeFrom(wall: number, form: Form): ICAL.Time {
  const d = new Date(wall)
  const data = fields(
    d.getUTCFullYear(),
    d.getUTCMonth() + 1,
    d.getUTCDate(),
    d.getUTCHours(),
    d.getUTCMinutes(),
    d.getUTCSeconds()
  )
  if (form.kind === 'date')
    return ICAL.Time.fromData({ ...data, hour: 0, minute: 0, second: 0, isDate: true })
  return form.kind === 'utc' ? ICAL.Time.fromData(data, ICAL.Timezone.utcTimezone) : ICAL.Time.fromData(data)
}

const vtimezoneOf = (calendar: ICAL.Component, tzid: string): ICAL.Component | undefined =>
  calendar.getAllSubcomponents('vtimezone').find((z) => z.getFirstPropertyValue('tzid') === tzid)

/** A zone's wall-clock numbers at a moment, by its name (as the system knows it); null for a name it doesn't */
function zoneWall(tzid: string, at: number): number | null {
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', {
        timeZone: tzid,
        hourCycle: 'h23',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric'
      })
        .formatToParts(at)
        .map((p) => [p.type, Number(p.value)])
    )
    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second)
  } catch {
    return null
  }
}

/** The computer's own wall-clock numbers at a moment */
function localWall(at: number): number {
  const d = new Date(at)
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds())
}

const localInstant = (wall: number): number => {
  const d = new Date(wall)
  return new Date(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate(),
    d.getUTCHours(),
    d.getUTCMinutes(),
    d.getUTCSeconds()
  ).getTime()
}

/** A moment as wall-clock numbers in a form: a zone's from the event's own definition of it, else by its name */
function wallAt(calendar: ICAL.Component, form: Form, at: number): number {
  if (form.kind === 'utc') return Math.floor(at / 1000) * 1000
  if (form.kind === 'zone') {
    const vtimezone = vtimezoneOf(calendar, form.tzid)
    if (vtimezone)
      return wallOf(ICAL.Time.fromJSDate(new Date(at), true).convertToZone(new ICAL.Timezone(vtimezone)))
    const wall = zoneWall(form.tzid, at)
    if (wall !== null) return wall
  }
  // A date is the day on the computer's own calendar (as the dialog has it), like a time without a zone
  const wall = localWall(at)
  return form.kind === 'date' ? Math.floor(wall / DAY) * DAY : wall
}

/** The moment wall-clock numbers in a form stand for */
function instantOf(calendar: ICAL.Component, form: Form, wall: number): number {
  if (form.kind === 'utc') return wall
  if (form.kind === 'zone') {
    const vtimezone = vtimezoneOf(calendar, form.tzid)
    if (vtimezone) {
      const d = new Date(wall)
      return ICAL.Time.fromData(
        fields(
          d.getUTCFullYear(),
          d.getUTCMonth() + 1,
          d.getUTCDate(),
          d.getUTCHours(),
          d.getUTCMinutes(),
          d.getUTCSeconds()
        ),
        new ICAL.Timezone(vtimezone)
      )
        .toJSDate()
        .getTime()
    }
    // By name: the zone's distance from UTC around then, and again at the moment that gives
    const near = zoneWall(form.tzid, wall)
    if (near !== null) {
      const first = wall - (near - wall)
      const there = zoneWall(form.tzid, first)
      return there === null ? first : wall - (there - first)
    }
  }
  return localInstant(wall)
}

/** A time property's moment, whatever the computer's zone (a zone given by name only is read by its name) */
function momentOf(calendar: ICAL.Component, prop: ICAL.Property): number {
  return instantOf(calendar, formOf(prop), wallOf(prop.getFirstValue() as ICAL.Time))
}

interface StoredTimes {
  form: Form
  /** Wall-clock numbers of the start as written */
  startWall: number
  /** Moments (all-day: the computer's midnights) */
  start: number
  end: number
}

function storedTimes(calendar: ICAL.Component, vevent: ICAL.Component): StoredTimes | null {
  const dtstart = vevent.getFirstProperty('dtstart')
  if (!dtstart) return null
  const form = formOf(dtstart)
  const startWall = wallOf(dtstart.getFirstValue() as ICAL.Time)
  const start = instantOf(calendar, form, startWall)
  const dtend = vevent.getFirstProperty('dtend')
  const duration = vevent.getFirstPropertyValue('duration') as ICAL.Duration | null
  let end: number
  if (dtend) end = momentOf(calendar, dtend)
  else if (form.kind === 'date')
    end = instantOf(calendar, form, startWall + (duration ? duration.toSeconds() * 1000 : DAY))
  else end = start + (duration ? duration.toSeconds() * 1000 : 0)
  return { form, startWall, start, end }
}

interface NewTimes {
  form: Form
  startWall: number
  endWall: number
  /** Whether they differ from what's stored (else the stored properties stay untouched) */
  changed: boolean
}

const days = (ms: number): number => Math.round(ms / DAY)

/**
 * The times a draft gives an event, in the event's own form: the zone it was written in is kept (the
 * computer's own for a new time of day, as an all-day event that gets one). With `occurrenceStart` (a
 * series, edited from one of its occurrences) the series' start moves by as much as that occurrence
 * did, by the clock of the event's zone, so 10:00 stays 10:00 through summer time.
 */
function newTimes(
  calendar: ICAL.Component,
  stored: StoredTimes | null,
  draft: { start: number; end: number; allDay: boolean },
  occurrenceStart?: number
): NewTimes {
  const wasAllDay = stored?.form.kind === 'date'
  const form: Form = draft.allDay
    ? { kind: 'date' }
    : !stored || wasAllDay
      ? { kind: 'zone', tzid: localTimeZone() }
      : stored.form
  let startWall = wallAt(calendar, form, draft.start)
  if (stored && occurrenceStart !== undefined) {
    const moved = startWall - wallAt(calendar, form, occurrenceStart)
    startWall = stored.startWall + moved
    if (draft.allDay) startWall = Math.floor(startWall / DAY) * DAY
  }
  let endWall: number
  let sameLength: boolean
  if (draft.allDay) {
    const length = Math.max(1, days(draft.end - draft.start))
    endWall = startWall + length * DAY
    sameLength = !!stored && length === days(stored.end - stored.start)
  } else {
    const length = Math.max(0, draft.end - draft.start)
    endWall = wallAt(calendar, form, instantOf(calendar, form, startWall) + length)
    sameLength = !!stored && length === stored.end - stored.start
  }
  const changed = !stored || !sameForm(form, stored.form) || startWall !== stored.startWall || !sameLength
  return { form, startWall, endWall, changed }
}

function writeTime(vevent: ICAL.Component, name: string, form: Form, wall: number): ICAL.Property {
  vevent.removeAllProperties(name)
  const prop = new ICAL.Property(name, vevent)
  prop.setValue(timeFrom(wall, form))
  if (form.kind === 'zone') prop.setParameter('tzid', form.tzid)
  vevent.addProperty(prop)
  return prop
}

/**
 * A series moved: what hangs on its occurrences moves with it, by the same stretch of the clock. The
 * occurrences left out (EXDATE) and those changed (RECURRENCE-ID, with their own times) are named by the
 * start they would have had; left where they were they'd name nothing, the deleted ones would be back
 * and the changed ones would lose their changes. They're written like the series' new start.
 */
function shiftExceptions(
  calendar: ICAL.Component,
  master: ICAL.Component,
  stored: StoredTimes,
  times: NewTimes
): void {
  const moved = times.startWall - stored.startWall
  /** An occurrence's start, by the clock the series had, moved, as the series is written now */
  const shift = (prop: ICAL.Property, t: ICAL.Time): ICAL.Time => {
    const own = formOfValue(prop, t)
    const wall =
      own.kind === 'date' || sameForm(own, stored.form)
        ? wallOf(t)
        : wallAt(calendar, stored.form, instantOf(calendar, own, wallOf(t)))
    const next = wall + moved
    return timeFrom(times.form.kind === 'date' ? Math.floor(next / DAY) * DAY : next, times.form)
  }
  const setZone = (prop: ICAL.Property): void => {
    if (times.form.kind === 'zone') prop.setParameter('tzid', times.form.tzid)
    else prop.removeParameter('tzid')
  }
  for (const old of master.getAllProperties('exdate')) {
    const values = (old.getValues() as ICAL.Time[]).map((t) => shift(old, t))
    master.removeProperty(old)
    const exdate = new ICAL.Property('exdate', master)
    exdate.setValues(values)
    setZone(exdate)
    master.addProperty(exdate)
  }
  for (const v of calendar.getAllSubcomponents('vevent')) {
    const id = v.getFirstProperty('recurrence-id')
    if (v === master || !id) continue
    id.setValue(shift(id, id.getFirstValue() as ICAL.Time))
    setZone(id)
    // Its own times keep their form, and how far they were from the series'
    for (const name of ['dtstart', 'dtend']) {
      const prop = v.getFirstProperty(name)
      if (!prop) continue
      const form = formOf(prop)
      const by = form.kind === 'date' ? days(moved) * DAY : moved
      prop.setValue(timeFrom(wallOf(prop.getFirstValue() as ICAL.Time) + by, form))
    }
  }
}

/** Writes an event's new times, in their form; an end takes the place of a stored length */
function writeTimes(vevent: ICAL.Component, times: NewTimes): void {
  writeTime(vevent, 'dtstart', times.form, times.startWall)
  vevent.removeAllProperties('duration')
  writeTime(vevent, 'dtend', times.form, times.endWall)
}

function setText(vevent: ICAL.Component, name: string, value: string): void {
  vevent.removeAllProperties(name)
  if (value.trim()) vevent.addPropertyWithValue(name, value.trim())
}

function person(
  name: string,
  email: string,
  prop: 'organizer' | 'attendee',
  vevent: ICAL.Component
): ICAL.Property {
  const p = new ICAL.Property(prop, vevent)
  p.setValue(`mailto:${email}`)
  if (name) p.setParameter('cn', name)
  return p
}

const emailOf = (prop: ICAL.Property): string =>
  String(prop.getFirstValue() ?? '')
    .replace(/^mailto:/i, '')
    .toLowerCase()

/** Invited people as the draft has them, keeping the answers of those already invited */
function setAttendees(vevent: ICAL.Component, attendees: Invitee[], organizer: Organizer | null): void {
  const before = new Map(vevent.getAllProperties('attendee').map((p) => [emailOf(p), p]))
  vevent.removeAllProperties('attendee')
  if (!attendees.length) {
    vevent.removeAllProperties('organizer')
    return
  }
  if (organizer) {
    if (!vevent.getFirstProperty('organizer'))
      vevent.addProperty(person(organizer.name, organizer.email, 'organizer', vevent))
    const self =
      before.get(organizer.email.toLowerCase()) ?? person(organizer.name, organizer.email, 'attendee', vevent)
    self.setParameter('partstat', 'ACCEPTED')
    self.setParameter('role', 'CHAIR')
    vevent.addProperty(self)
  }
  for (const a of attendees) {
    const kept = before.get(a.email.toLowerCase())
    if (kept) {
      vevent.addProperty(kept)
      continue
    }
    const p = person(a.name, a.email, 'attendee', vevent)
    if (a.room) p.setParameter('cutype', 'ROOM')
    p.setParameter('partstat', 'NEEDS-ACTION')
    p.setParameter('role', 'REQ-PARTICIPANT')
    p.setParameter('rsvp', 'TRUE')
    vevent.addProperty(p)
  }
}

function setReminder(vevent: ICAL.Component, minutes: number | null, title: string): void {
  for (const alarm of vevent.getAllSubcomponents('valarm')) vevent.removeSubcomponent(alarm)
  if (minutes === null) return
  const alarm = new ICAL.Component('valarm')
  alarm.addPropertyWithValue('action', 'DISPLAY')
  alarm.addPropertyWithValue('description', title)
  alarm.addPropertyWithValue('trigger', ICAL.Duration.fromSeconds(-minutes * 60))
  vevent.addSubcomponent(alarm)
}

function setRepeat(vevent: ICAL.Component, repeat: Repeat, allDay: boolean): void {
  if (repeat === 'keep') return
  // The rule as the dialog showed it, not changed: the stored one stays, with what the dialog doesn't
  // show (the week's first day, an end at a time of day)
  const shown = repeat && vevent.hasProperty('rrule') ? repeatOf(vevent) : null
  const wasAllDay = (vevent.getFirstPropertyValue('dtstart') as ICAL.Time | null)?.isDate ?? allDay
  if (repeat && shown && shown !== 'keep' && wasAllDay === allDay)
    if (toRRule(shown, allDay) === toRRule(repeat, allDay)) return
  vevent.removeAllProperties('rrule')
  // Left-out occurrences only mean something to a series
  if (!repeat) vevent.removeAllProperties('exdate')
  else vevent.addPropertyWithValue('rrule', ICAL.Recur.fromString(toRRule(repeat, allDay)))
}

/**
 * The attachments as Nextcloud Calendar writes them (ATTACH;FMTTYPE;FILENAME;X-NC-FILE-ID;…:link). Files
 * sent inside an invitation (ENCODING=BASE64) are kept as they are.
 */
function setAttachments(vevent: ICAL.Component, list: EventAttachment[] | undefined): void {
  if (!list) return
  for (const p of vevent.getAllProperties('attach')) {
    if (!p.getParameter('encoding')) vevent.removeProperty(p)
  }
  for (const a of list) {
    const p = new ICAL.Property('attach', vevent)
    p.setValue(a.url)
    if (a.mime) p.setParameter('fmttype', a.mime)
    p.setParameter('filename', a.name)
    if (a.fileId) p.setParameter('x-nc-file-id', a.fileId)
    if (a.fileId) p.setParameter('x-nc-has-preview', a.hasPreview ? 'true' : 'false')
    if (a.sharedTypes) p.setParameter('x-nc-shared-types', a.sharedTypes)
    vevent.addProperty(p)
  }
}

/**
 * Who sees the event when its calendar is shared, as CLASS: none for everyone (only a CLASS already stored
 * that means the same is kept, to the letter), CONFIDENTIAL for busy only, PRIVATE for hidden
 */
function setPrivacy(vevent: ICAL.Component, privacy: Privacy | undefined): void {
  if (!privacy || privacyOfClass(vevent.getFirstPropertyValue('class')) === privacy) return
  vevent.removeAllProperties('class')
  if (privacy !== 'public')
    vevent.addPropertyWithValue('class', privacy === 'busy' ? 'CONFIDENTIAL' : 'PRIVATE')
}

/** The place's position on the map, to six decimals (about 10 cm) */
function setGeo(vevent: ICAL.Component, geo: Geo | null | undefined): void {
  if (geo === undefined) return
  vevent.removeAllProperties('geo')
  const round = (n: number): number => Math.round(n * 1e6) / 1e6
  if (geo) vevent.addPropertyWithValue('geo', [round(geo.lat), round(geo.lon)])
}

/** Everything a draft says of an event but its times (see setTime for a new event, newTimes for a stored one) */
function apply(vevent: ICAL.Component, draft: EventDraft, organizer: Organizer | null): void {
  setText(vevent, 'summary', draft.title || 'Untitled event')
  setText(vevent, 'location', draft.location)
  setText(vevent, 'description', draft.description)
  setRepeat(vevent, draft.repeat, draft.allDay)
  setAttendees(vevent, draft.attendees, organizer)
  setReminder(vevent, draft.reminder, draft.title)
  setOption(vevent, NO_FORWARD, draft.forwarding)
  setOption(vevent, NO_COUNTER, draft.proposals)
  setAttachments(vevent, draft.attachments)
  setPrivacy(vevent, draft.privacy)
  setGeo(vevent, draft.geo)
  vevent.updatePropertyWithValue('dtstamp', utcNow())
  vevent.updatePropertyWithValue('last-modified', utcNow())
}

/** A new event as an .ics */
export function newEventIcs(draft: EventDraft, uid: string, organizer: Organizer | null): string {
  const calendar = new ICAL.Component('vcalendar')
  calendar.addPropertyWithValue('prodid', '-//Hubbub//Hubbub Calendar//EN')
  calendar.addPropertyWithValue('version', '2.0')
  calendar.addPropertyWithValue('calscale', 'GREGORIAN')
  const vevent = new ICAL.Component('vevent')
  vevent.addPropertyWithValue('uid', uid)
  vevent.addPropertyWithValue('created', utcNow())
  vevent.addPropertyWithValue('sequence', 0)
  setTime(vevent, 'dtstart', draft.start, draft.allDay)
  setTime(vevent, 'dtend', draft.end, draft.allDay)
  apply(vevent, draft, organizer)
  calendar.addSubcomponent(vevent)
  return calendar.toString()
}

const parseStoredEvents = (calendar: ICAL.Component): ICAL.Component[] =>
  calendar.getAllSubcomponents('vevent')

const masterOf = (calendar: ICAL.Component): ICAL.Component | undefined =>
  calendar.getAllSubcomponents('vevent').find((v) => !v.hasProperty('recurrence-id'))

export interface StoredEvent {
  calendar: ICAL.Component
  master: ICAL.Component
}

export function parseStored(ics: string): StoredEvent {
  const calendar = new ICAL.Component(ICAL.parse(ics))
  const master = masterOf(calendar) ?? calendar.getFirstSubcomponent('vevent')
  if (!master) throw new Error('The event could not be read')
  return { calendar, master }
}

/**
 * The repeat rule of a stored event as the dialog edits it: null for none, 'keep' for one it can't
 * show (which is then saved unchanged).
 */
export function repeatOf(master: ICAL.Component): Repeat {
  const rule = master.getFirstPropertyValue('rrule')
  if (!rule) return null
  const start = new ICAL.Event(master).startDate?.toJSDate().getTime() ?? Date.now()
  return fromRRule(rule.toString(), start) ?? 'keep'
}

/**
 * Changes a stored event. For a repeating event `occurrenceStart` is the start of the occurrence that
 * was edited: the series moves by as much as that occurrence did, so it keeps its pattern. Times that
 * didn't change stay as they're stored, to the letter; changed ones are written in the zone they had.
 */
export function updateEventIcs(
  ics: string,
  draft: EventDraft,
  organizer: Organizer | null,
  occurrenceStart?: number
): string {
  const { calendar, master } = parseStored(ics)
  const before = timingsOf(calendar)
  const stored = storedTimes(calendar, master)
  const series = master.hasProperty('rrule')
  const times = newTimes(calendar, stored, draft, series ? occurrenceStart : undefined)
  apply(master, draft, organizer)
  // Occurrences changed on their own are as private as the series
  for (const v of parseStoredEvents(calendar)) if (v !== master) setPrivacy(v, draft.privacy)
  if (times.changed) writeTimes(master, times)
  if (series && stored && (times.startWall !== stored.startWall || !sameForm(times.form, stored.form)))
    shiftExceptions(calendar, master, stored, times)
  askAgainWhereMoved(calendar, before)
  // Imported meetings you organize are kept from inviting everyone (SCHEDULE-AGENT=CLIENT); editing
  // one is when the invitees should hear from you again
  for (const v of parseStoredEvents(calendar)) {
    for (const p of [...v.getAllProperties('organizer'), ...v.getAllProperties('attendee')]) {
      p.removeParameter('schedule-agent')
    }
  }
  master.updatePropertyWithValue('sequence', Number(master.getFirstPropertyValue('sequence') ?? 0) + 1)
  return calendar.toString()
}

/** When a part of an event takes place: its start and end, and how it repeats */
export function timingOf(v: ICAL.Component): string {
  const event = new ICAL.Event(v)
  const ms = (time: ICAL.Time | null | undefined): number | '' => (time ? time.toJSDate().getTime() : '')
  return [
    ms(event.startDate),
    ms(event.endDate),
    ...v.getAllProperties('rrule').map((p) => String(p.getFirstValue())),
    ...v.getAllProperties('rdate').map((p) => p.getValues().map(String).join(','))
  ].join('|')
}

/**
 * Everyone invited asked to answer again, as when a meeting moves to another time (they may not be
 * free then), as Outlook does; the organizer and rooms keep their answers
 */
function askAgain(vevent: ICAL.Component): void {
  const organizer = vevent.getFirstProperty('organizer')
  const own = organizer ? emailOf(organizer) : ''
  for (const p of vevent.getAllProperties('attendee')) {
    const kind = String(p.getParameter('cutype') ?? '').toUpperCase()
    if (emailOf(p) === own || kind === 'ROOM' || kind === 'RESOURCE') continue
    if (String(p.getParameter('partstat') ?? '').toUpperCase() === 'NEEDS-ACTION') continue
    p.setParameter('partstat', 'NEEDS-ACTION')
    p.setParameter('rsvp', 'TRUE')
  }
}

/** Asks the invitees again in the parts of an event whose time changed */
function askAgainWhereMoved(calendar: ICAL.Component, before: Map<ICAL.Component, string>): void {
  for (const v of calendar.getAllSubcomponents('vevent')) {
    if (before.get(v) !== timingOf(v)) askAgain(v)
  }
}

const timingsOf = (calendar: ICAL.Component): Map<ICAL.Component, string> =>
  new Map(calendar.getAllSubcomponents('vevent').map((v) => [v, timingOf(v)]))

/**
 * Moves a stored event to another time and leaves the rest as it is (for a cut and paste). Meant for
 * single events: a repeating one would move its first occurrence only.
 */
export function retimeEventIcs(ics: string, start: number, end: number, allDay: boolean): string {
  const { calendar, master } = parseStored(ics)
  const before = timingsOf(calendar)
  const times = newTimes(calendar, storedTimes(calendar, master), { start, end, allDay })
  if (times.changed) writeTimes(master, times)
  askAgainWhereMoved(calendar, before)
  for (const p of [...master.getAllProperties('organizer'), ...master.getAllProperties('attendee')]) {
    p.removeParameter('schedule-agent')
  }
  master.updatePropertyWithValue('sequence', Number(master.getFirstPropertyValue('sequence') ?? 0) + 1)
  master.updatePropertyWithValue('dtstamp', utcNow())
  master.updatePropertyWithValue('last-modified', utcNow())
  return calendar.toString()
}

/** What a time change marks on a part of an event: asked again where it moved, sent again, stamped */
function retimed(calendar: ICAL.Component, part: ICAL.Component, before: Map<ICAL.Component, string>): void {
  askAgainWhereMoved(calendar, before)
  for (const v of calendar.getAllSubcomponents('vevent')) {
    for (const p of [...v.getAllProperties('organizer'), ...v.getAllProperties('attendee')]) {
      p.removeParameter('schedule-agent')
    }
  }
  part.updatePropertyWithValue('sequence', Number(part.getFirstPropertyValue('sequence') ?? 0) + 1)
  part.updatePropertyWithValue('dtstamp', utcNow())
  part.updatePropertyWithValue('last-modified', utcNow())
}

/** The stored part for one occurrence of a series (named as the server names it), if it's changed on its own */
function ownPart(
  calendar: ICAL.Component,
  master: ICAL.Component,
  recurrenceId: string
): ICAL.Component | undefined {
  const id = occurrenceId(calendar, master, recurrenceId)
  return calendar.getAllSubcomponents('vevent').find((v) => {
    const own = v.getFirstProperty('recurrence-id')
    return v !== master && !!own && sameOccurrence(calendar, own, id, recurrenceId)
  })
}

/**
 * Moves (or resizes) one occurrence of a repeating event, named by its start as the server reported it:
 * it becomes a changed occurrence of its own (RECURRENCE-ID), the rest of the series stays as it is
 */
export function retimeOccurrenceIcs(
  ics: string,
  recurrenceId: string,
  start: number,
  end: number,
  allDay: boolean
): string {
  const { calendar, master } = parseStored(ics)
  if (!master.hasProperty('rrule') && !master.hasProperty('rdate'))
    return retimeEventIcs(ics, start, end, allDay)
  const before = timingsOf(calendar)
  const part =
    ownPart(calendar, master, recurrenceId) ??
    exceptionFor(calendar, master, occurrenceId(calendar, master, recurrenceId))
  const times = newTimes(calendar, storedTimes(calendar, part), { start, end, allDay })
  if (times.changed) writeTimes(part, times)
  retimed(calendar, part, before)
  return calendar.toString()
}

/**
 * Moves (or resizes) every occurrence of a repeating event as one of them (`occurrence`, as shown) was
 * moved to `start`–`end`: the series starts as much later or earlier by the clock of its zone, and is as
 * much longer or shorter. Its rule stays, moved along to other weekdays or days of the month when the
 * days changed; the occurrences left out and those changed on their own move with it, and the one dragged
 * goes where it was put.
 */
export function retimeSeriesIcs(
  ics: string,
  occurrence: { start: number; end: number; recurrenceId?: string },
  start: number,
  end: number,
  allDay: boolean
): string {
  const { calendar, master } = parseStored(ics)
  const stored = storedTimes(calendar, master)
  if (!stored || !master.hasProperty('rrule')) return retimeEventIcs(ics, start, end, allDay)
  const before = timingsOf(calendar)
  const dragged = occurrence.recurrenceId ? ownPart(calendar, master, occurrence.recurrenceId) : undefined
  const length = stored.end - stored.start + (end - start) - (occurrence.end - occurrence.start)
  const times = newTimes(calendar, stored, { start, end: start + length, allDay }, occurrence.start)
  if (times.changed) writeTimes(master, times)
  if (times.startWall !== stored.startWall || !sameForm(times.form, stored.form)) {
    shiftExceptions(calendar, master, stored, times)
    shiftRule(master, stored.startWall, times.startWall)
  }
  if (dragged) {
    const own = newTimes(calendar, storedTimes(calendar, dragged), { start, end, allDay })
    if (own.changed) writeTimes(dragged, own)
  }
  retimed(calendar, master, before)
  return calendar.toString()
}

const RULE_DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']

/** A BYDAY value (with its ordinal, as in 2TU) some days later or earlier */
export function shiftWeekday(value: string, days: number): string {
  const m = /^([+-]?\d*)([A-Z]{2})$/.exec(value)
  const at = m ? RULE_DAYS.indexOf(m[2]) : -1
  if (!m || at < 0) return value
  return m[1] + RULE_DAYS[(((at + days) % 7) + 7) % 7]
}

/** A day of the month or a month, moved by `by` within its round of `size` (1-based); counted from the end stays */
const roundShift = (n: number, by: number, size: number): number =>
  n > 0 ? ((((n - 1 + by) % size) + size) % size) + 1 : n

/**
 * A series' rule after its start moved by the clock (wall-clock numbers, see wallOf): the weekdays, days of
 * the month and months it names move as many days, and its last day as far as the start did
 */
function shiftRule(master: ICAL.Component, from: number, to: number): void {
  const a = new Date(from)
  const b = new Date(to)
  const days = Math.floor(to / DAY) - Math.floor(from / DAY)
  for (const prop of master.getAllProperties('rrule')) {
    const recur = (prop.getFirstValue() as ICAL.Recur).clone()
    const parts = recur.parts as Record<string, (string | number)[] | undefined>
    if (days) {
      if (parts.BYDAY?.length) parts.BYDAY = parts.BYDAY.map((d) => shiftWeekday(String(d), days))
      const dayBy = b.getUTCDate() - a.getUTCDate()
      if (parts.BYMONTHDAY?.length && dayBy)
        parts.BYMONTHDAY = parts.BYMONTHDAY.map((n) => roundShift(Number(n), dayBy, 31))
      const monthBy = b.getUTCMonth() - a.getUTCMonth()
      if (parts.BYMONTH?.length && monthBy)
        parts.BYMONTH = parts.BYMONTH.map((n) => roundShift(Number(n), monthBy, 12))
    }
    if (recur.until) {
      const until = recur.until
      recur.until = until.isDate
        ? timeFrom(wallOf(until) + days * DAY, { kind: 'date' })
        : ICAL.Time.fromJSDate(new Date(until.toJSDate().getTime() + (to - from)), true)
    }
    prop.setValue(recur)
  }
}

/**
 * The occurrence of a repeating event that starts at `utc` (as the server reports it when it expands
 * a series), written like the series' own start: in its time zone, so calendars match it to their
 * occurrence by the text. UTC when the zone isn't known.
 */
function occurrenceId(calendar: ICAL.Component, master: ICAL.Component, utc: string): ICAL.Property {
  const prop = new ICAL.Property('recurrence-id', master)
  const at = ICAL.Time.fromString(utc, prop)
  const dtstart = master.getFirstProperty('dtstart')
  const tzid = dtstart?.getParameter('tzid')
  if (at.isDate || typeof tzid !== 'string') {
    prop.setValue(at)
    return prop
  }
  const local = inZone(calendar, tzid, at.toJSDate())
  if (local) {
    prop.setValue(local)
    prop.setParameter('tzid', tzid)
  } else {
    prop.setValue(at)
  }
  return prop
}

/** A moment as wall-clock time in a zone, from the event's own definition of it or by its name */
function inZone(calendar: ICAL.Component, tzid: string, at: Date): ICAL.Time | null {
  if (!vtimezoneOf(calendar, tzid) && zoneWall(tzid, at.getTime()) === null) return null
  const form: Form = { kind: 'zone', tzid }
  return timeFrom(wallAt(calendar, form, at.getTime()), form)
}

/**
 * Whether a stored exception is for this occurrence (named by its start as the server reports it):
 * however it's written, in the series' zone, another, or UTC; an all-day one by its day
 */
function sameOccurrence(
  calendar: ICAL.Component,
  own: ICAL.Property,
  id: ICAL.Property,
  utc: string
): boolean {
  if (own.toICALString() === id.toICALString()) return true
  const value = own.getFirstValue() as ICAL.Time
  const wanted = ICAL.Time.fromString(utc, id)
  if (value.isDate || wanted.isDate) return wallOf(value) === Math.floor(wallOf(wanted) / DAY) * DAY
  return momentOf(calendar, own) === wanted.toJSDate().getTime()
}

/**
 * Sets the user's answer on every occurrence they are invited to, or with `recurrenceId` on that
 * one occurrence of a repeating event only (which then becomes an exception of its own).
 */
export function setAnswerIcs(ics: string, myEmails: string[], answer: Answer, recurrenceId?: string): string {
  const { calendar, master } = parseStored(ics)
  const mine = new Set(myEmails.map((e) => e.toLowerCase()))
  let found = false
  let vevents = calendar.getAllSubcomponents('vevent')
  if (recurrenceId && master.hasProperty('rrule')) {
    const id = occurrenceId(calendar, master, recurrenceId)
    let instance = vevents.find((v) => {
      const own = v.getFirstProperty('recurrence-id')
      return !!own && sameOccurrence(calendar, own, id, recurrenceId)
    })
    if (!instance) instance = exceptionFor(calendar, master, id)
    vevents = [instance]
  }
  for (const vevent of vevents) {
    // An invitation from mail may still have the organizer marked as scheduling it themselves (see
    // mail-invitations.ts); without the mark Nextcloud mails the answer to the organizer
    vevent.getFirstProperty('organizer')?.removeParameter('schedule-agent')
    for (const attendee of vevent.getAllProperties('attendee')) {
      if (!mine.has(emailOf(attendee))) continue
      attendee.removeParameter('schedule-agent')
      attendee.setParameter('partstat', answer)
      attendee.removeParameter('rsvp')
      attendee.removeParameter('schedule-status')
      found = true
    }
    vevent.updatePropertyWithValue('dtstamp', utcNow())
  }
  if (!found) throw new Error('You are not invited to this event')
  return calendar.toString()
}

/**
 * The user's answer taken back, waiting for a new one, in the occurrences named (as the server names
 * them): changed occurrences on their own, all of the series when one of its own occurrences is
 * named, and a single event as a whole
 */
export function unansweredIcs(ics: string, myEmails: string[], occurrences: string[]): string {
  const { calendar, master } = parseStored(ics)
  const mine = new Set(myEmails.map((e) => e.toLowerCase()))
  const vevents = calendar.getAllSubcomponents('vevent')
  const named = occurrences.filter(Boolean)
  let parts = vevents
  if (master.hasProperty('rrule') && named.length) {
    const found = named.map((utc) => {
      const id = occurrenceId(calendar, master, utc)
      return vevents.find((v) => {
        const own = v.getFirstProperty('recurrence-id')
        return !!own && sameOccurrence(calendar, own, id, utc)
      })
    })
    if (found.every((v) => !!v)) parts = found as ICAL.Component[]
  }
  for (const vevent of parts) {
    for (const attendee of vevent.getAllProperties('attendee')) {
      if (!mine.has(emailOf(attendee))) continue
      attendee.setParameter('partstat', 'NEEDS-ACTION')
      attendee.setParameter('rsvp', 'TRUE')
    }
  }
  return calendar.toString()
}

/** A copy of the series for one occurrence, as calendars store a changed occurrence */
function exceptionFor(calendar: ICAL.Component, master: ICAL.Component, id: ICAL.Property): ICAL.Component {
  const instance = new ICAL.Component(ICAL.helpers.clone(master.toJSON(), true))
  for (const name of ['rrule', 'rdate', 'exdate', 'dtstart', 'dtend', 'duration', 'recurrence-id'])
    instance.removeAllProperties(name)
  const event = new ICAL.Event(master)
  const start = (id.getFirstValue() as ICAL.Time).clone()
  const length = event.endDate.subtractDate(event.startDate)
  const tzid = id.getParameter('tzid')
  const dtstart = new ICAL.Property('dtstart', instance)
  dtstart.setValue(start)
  const end = start.clone()
  end.addDuration(length)
  const dtend = new ICAL.Property('dtend', instance)
  dtend.setValue(end)
  if (typeof tzid === 'string') {
    dtstart.setParameter('tzid', tzid)
    dtend.setParameter('tzid', tzid)
  }
  instance.addProperty(dtstart)
  instance.addProperty(dtend)
  instance.addProperty(new ICAL.Property(ICAL.helpers.clone(id.toJSON(), true), instance))
  calendar.addSubcomponent(instance)
  return instance
}

/**
 * Leaves out one occurrence of a repeating event, named by its start as the server reported it (a date
 * for all-day series, else UTC). An occurrence that was changed has a copy of its own (RECURRENCE-ID),
 * written in the series' zone as a rule: that goes too, or it would stay as an event with no place in
 * the series.
 */
export function excludeOccurrenceIcs(ics: string, recurrenceId: string, ownMeeting = true): string {
  const { calendar, master } = parseStored(ics)
  const id = occurrenceId(calendar, master, recurrenceId)
  for (const v of calendar.getAllSubcomponents('vevent')) {
    const own = v.getFirstProperty('recurrence-id')
    if (v !== master && own && sameOccurrence(calendar, own, id, recurrenceId)) calendar.removeSubcomponent(v)
  }
  // Left out as the series' own start is written (in its zone), which every calendar matches
  const exdate = new ICAL.Property('exdate', master)
  exdate.setValue(id.getFirstValue() as ICAL.Time)
  const tzid = id.getParameter('tzid')
  if (typeof tzid === 'string') exdate.setParameter('tzid', tzid)
  master.addProperty(exdate)
  // The organizer's change counts the version up; an invitee taking one out of someone else's meeting
  // doesn't (or the organizer's next update would look older than what the calendar has)
  if (ownMeeting)
    master.updatePropertyWithValue('sequence', Number(master.getFirstPropertyValue('sequence') ?? 0) + 1)
  return calendar.toString()
}

/** Adds invitees to every part of an event (the series and its changed occurrences); answers stay */
function addInvitees(calendar: ICAL.Component, invitees: Invitee[]): void {
  for (const vevent of calendar.getAllSubcomponents('vevent')) {
    const there = new Set(vevent.getAllProperties('attendee').map(emailOf))
    for (const a of invitees) {
      if (there.has(a.email.toLowerCase())) continue
      const p = person(a.name, a.email, 'attendee', vevent)
      p.setParameter('cutype', 'INDIVIDUAL')
      p.setParameter('partstat', 'NEEDS-ACTION')
      p.setParameter('role', 'REQ-PARTICIPANT')
      p.setParameter('rsvp', 'TRUE')
      vevent.addProperty(p)
    }
  }
}

/** The organizer's own event with more people invited; Nextcloud sends them the invitation */
export function inviteMoreIcs(ics: string, invitees: Invitee[]): string {
  const { calendar } = parseStored(ics)
  addInvitees(calendar, invitees)
  for (const vevent of calendar.getAllSubcomponents('vevent'))
    vevent.updatePropertyWithValue('dtstamp', utcNow())
  return calendar.toString()
}

/**
 * Someone else's meeting as an invitation to forward by mail (METHOD:REQUEST), as Outlook forwards
 * one: the organizer's event with the new people among the invitees, so their answers go to the
 * organizer, who then has them invited. Your reminders stay out of it.
 */
export function forwardIcs(ics: string, invitees: Invitee[]): string {
  const { calendar } = parseStored(ics)
  calendar.updatePropertyWithValue('method', 'REQUEST')
  calendar.updatePropertyWithValue('prodid', '-//Hubbub//Hubbub//EN')
  addInvitees(calendar, invitees)
  for (const vevent of calendar.getAllSubcomponents('vevent')) {
    for (const alarm of vevent.getAllSubcomponents('valarm')) vevent.removeSubcomponent(alarm)
    for (const p of [...vevent.getAllProperties('organizer'), ...vevent.getAllProperties('attendee')]) {
      p.removeParameter('schedule-agent')
      p.removeParameter('schedule-status')
    }
    vevent.updatePropertyWithValue('dtstamp', utcNow())
  }
  return calendar.toString()
}

/**
 * The organizer's event with its description changed by `edit` (in every occurrence that has its own),
 * as a change the invitees hear about: Nextcloud sends them the update.
 */
export function editDescriptionIcs(ics: string, edit: (description: string) => string): string {
  const { calendar, master } = parseStored(ics)
  for (const v of parseStoredEvents(calendar)) {
    if (v !== master && !v.hasProperty('description')) continue
    const before = String(v.getFirstPropertyValue('description') ?? '')
    const after = edit(before)
    if (after === before) continue
    setText(v, 'description', after)
    for (const p of [...v.getAllProperties('organizer'), ...v.getAllProperties('attendee')]) {
      p.removeParameter('schedule-agent')
    }
    v.updatePropertyWithValue('sequence', Number(v.getFirstPropertyValue('sequence') ?? 0) + 1)
    v.updatePropertyWithValue('dtstamp', utcNow())
    v.updatePropertyWithValue('last-modified', utcNow())
  }
  return calendar.toString()
}

/** A unique id for a new event, also used for its file name */
export function newUid(): string {
  return `hubbub-${crypto.randomUUID()}`
}
