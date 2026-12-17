import { t } from '@renderer/i18n'
import ICAL from 'ical.js'
import { decode, element, text } from './calendars'
import { NOTE_PROPERTY, noteLinksIn, type MeetingNoteLink } from './meeting-notes'

// The user's Nextcloud calendars and their events, from CalDAV: the same calendars Nextcloud
// Calendar shows. Events come from a REPORT with the server expanding repeating events, so each
// occurrence arrives as its own VEVENT, in UTC, with a RECURRENCE-ID.

export const DEFAULT_COLOR = '#0082c9'

export interface CalendarInfo {
  /** Path of the calendar collection, e.g. /remote.php/dav/calendars/alice/work/ */
  href: string
  name: string
  color: string
  order: number
  writable: boolean
  /** Shared with the user by someone else; their name */
  sharedBy?: string
  /** …and their user id */
  sharedById?: string
  /** Shared from someone on another Nextcloud server (accepted; Nextcloud doesn't say whose it is) */
  federated?: boolean
  /** The user's own calendar: who it's shared with (people, groups, teams), as Nextcloud keeps it */
  shares?: CalendarShare[]
  /** The user's own calendar: it may be shared (with people, groups, teams), and published by a link */
  canShare?: boolean
  canPublish?: boolean
  /** Published: anyone with this link can read it (and subscribe to it in their calendar or tasks app) */
  publicUrl?: string
  /** Changes whenever an event in the calendar changes */
  ctag: string
  /** A calendar link Nextcloud fetches (a subscription in Nextcloud Calendar): read-only */
  subscription?: boolean
  /** A calendar Hubbub reads itself (a link, iCloud), not in Nextcloud: read-only */
  source?: { id: string; name: string }
}

export type Answer = 'ACCEPTED' | 'DECLINED' | 'TENTATIVE' | 'NEEDS-ACTION' | 'DELEGATED'

export interface EventPerson {
  name: string
  email?: string
  answer?: Answer
  isMe: boolean
  /** A room or other resource booked for the meeting (CUTYPE), not a person */
  resource?: boolean
}

/**
 * Who sees an event when its calendar is shared (iCalendar's CLASS, as Nextcloud applies it): everything
 * (PUBLIC, or no CLASS), only that the time is busy (CONFIDENTIAL), or nothing (PRIVATE)
 */
export type Privacy = 'public' | 'busy' | 'hidden'

/** An event's CLASS as a privacy; one Nextcloud doesn't know counts as PRIVATE, as there */
export function privacyOfClass(value: unknown): Privacy {
  const c = String(value ?? '')
    .trim()
    .toUpperCase()
  if (!c || c === 'PUBLIC') return 'public'
  return c === 'CONFIDENTIAL' ? 'busy' : 'hidden'
}

/** A point on the map (iCalendar's GEO): latitude and longitude in degrees */
export interface Geo {
  lat: number
  lon: number
}

/** A GEO value as read (ical.js gives [lat, lon]), when it's a real place on Earth */
export function geoOf(value: unknown): Geo | undefined {
  if (!Array.isArray(value) || value.length < 2) return undefined
  if (value.slice(0, 2).some((v) => v === null || v === undefined || v === '')) return undefined
  const [lat, lon] = value.map(Number)
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
    return undefined
  return { lat, lon }
}

export interface CalendarEvent {
  /** Unique per occurrence: object path and recurrence id */
  id: string
  /** Path of the event's .ics */
  href: string
  calendarHref: string
  uid: string
  /** Set on occurrences of repeating events */
  recurrenceId?: string
  title: string
  /** Milliseconds; all-day events start and end at local midnight */
  start: number
  end: number
  allDay: boolean
  location?: string
  description?: string
  status?: string
  organizer?: EventPerson
  attendees: EventPerson[]
  /** The user's answer when invited by someone else (none given yet is NEEDS-ACTION) */
  myAnswer?: Answer
  /**
   * The organizer gets no answers for it: Nextcloud sends them nothing (their SCHEDULE-AGENT=CLIENT), or
   * Microsoft's organizer asked for none (responseRequested false)
   */
  noReplies?: boolean
  /** Reminders, in minutes before the start */
  reminders: number[]
  /** Shown as free (TRANSP:TRANSPARENT): doesn't block the time */
  free?: boolean
  /** The organizer doesn't let invitees forward the invitation (Outlook's meeting option) */
  noForward?: boolean
  /** The Talk conversation the event links to, on the same server */
  talkToken?: string
  /** A meeting elsewhere: Microsoft Teams, Zoom, Google Meet or Webex */
  onlineMeeting?: OnlineMeeting
  /** Files attached, by link */
  attachments?: EventAttachment[]
  /** Meeting notes kept for it, per user and occurrence (X-HUBBUB-NOTES) */
  noteLinks?: MeetingNoteLink[]
  /** Kept from people the calendar is shared with (see Privacy); none when they see everything */
  privacy?: Exclude<Privacy, 'public'>
  /** Where the place is on the map (GEO), when it was looked up */
  geo?: Geo
}

/**
 * A file attached to an event, as Nextcloud Calendar keeps it: a link (to the file in Nextcloud, or a
 * public link when it's shared with the invitees) with its name, kind and, for a Nextcloud file, its id
 */
export interface EventAttachment {
  url: string
  /** The file's name, or its path in the organizer's files (Calendar keeps the path) */
  name: string
  mime?: string
  fileId?: string
  hasPreview?: boolean
  /** How it's shared ("3": by link) */
  sharedTypes?: string
}

/** The attachments of an event: links only (files sent inside the invitation are left out) */
export function attachmentsOf(vevent: ICAL.Component): EventAttachment[] {
  const out: EventAttachment[] = []
  for (const p of vevent.getAllProperties('attach')) {
    if (p.getParameter('encoding') || p.getParameter('value')?.toString().toUpperCase() === 'BINARY') continue
    const url = String(p.getFirstValue() ?? '')
    if (!/^https?:\/\//i.test(url)) continue
    const param = (n: string): string | undefined => {
      const v = p.getParameter(n)
      return v === undefined || v === null ? undefined : String(Array.isArray(v) ? v[0] : v)
    }
    const name =
      param('filename') ?? decodeURIComponent(url.split('/').pop() || t('notices:libCaldav.attachment'))
    out.push({
      url,
      name,
      mime: param('fmttype'),
      fileId: param('x-nc-file-id'),
      hasPreview: param('x-nc-has-preview') === 'true',
      sharedTypes: param('x-nc-shared-types')
    })
  }
  return out
}

export interface OnlineMeeting {
  url: string
  /** "Microsoft Teams", "Zoom", … */
  service: string
}

const MEETING_SERVICES: [RegExp, string][] = [
  [/https:\/\/teams\.(?:microsoft|live)\.com\/[^\s<>"]+/i, 'Microsoft Teams'],
  [/https:\/\/[\w.-]*zoom\.us\/(?:j|my|w)\/[^\s<>"]+/i, 'Zoom'],
  [/https:\/\/meet\.google\.com\/[a-z0-9-]+/i, 'Google Meet'],
  [/https:\/\/[\w.-]+\.webex\.com\/[^\s<>"]+/i, 'Webex']
]

/** The link to join a Teams, Zoom, Meet or Webex meeting, from the event's own fields */
export function onlineMeetingIn(...texts: (string | undefined)[]): OnlineMeeting | undefined {
  for (const text of texts) {
    if (!text) continue
    for (const [pattern, service] of MEETING_SERVICES) {
      const url = pattern.exec(text)?.[0]?.replace(/[.,;:!?)\]'>]+$/, '')
      if (url) return { url, service }
    }
  }
  return undefined
}

/**
 * Where an event takes place, as a person reads it: its location, unless that's only the link to its own
 * Talk conversation or online meeting (which show as the call instead)
 */
export function placeOf(
  e: Pick<CalendarEvent, 'location' | 'talkToken' | 'onlineMeeting'>
): string | undefined {
  const place = e.location?.trim()
  if (!place) return undefined
  if (/^https?:\/\/\S+$/i.test(place)) {
    if (e.talkToken && place.includes(`/call/${e.talkToken}`)) return undefined
    if (e.onlineMeeting && place.startsWith(e.onlineMeeting.url)) return undefined
  }
  return place
}

/** Calendars that hold events, in the order the user arranged them in Nextcloud. */
export function parseCalendarList(xml: string, userId: string, component = 'VEVENT'): CalendarInfo[] {
  const calendars: CalendarInfo[] = []
  for (const response of element('response', xml)) {
    // Deleted calendars stay listed, with when they were deleted, while they're in Nextcloud's trash bin
    if (text('deleted-at', response).trim()) continue
    const types = text('resourcetype', response)
    const subscription = element('subscribed', types).length > 0
    if (!element('calendar', types).length && !subscription) continue
    const components = element('comp', response).map((c) => /name="([^"]+)"/.exec(c)?.[1])
    if (components.length && !components.includes(component)) continue
    // Task lists (Nextcloud Tasks) are calendars for to-dos; a list for nothing else isn't an event calendar
    if (!components.length && component === 'VTODO') continue
    const href = decode(text('href', response))
    const privileges = text('current-user-privilege-set', response)
    const owner = decode(text('owner-principal', response))
    const ownerName = decode(text('owner-displayname', response))
    // A calendar shared from another server (Nextcloud 32+) has no owner here, and a hashed name
    const federated =
      !owner && !subscription && /^[0-9a-f]{32}$/.test(href.replace(/\/+$/, '').split('/').pop() ?? '')
    const shared = federated || (!!owner && owner.replace(/\/+$/, '').split('/').pop() !== userId)
    let name =
      decode(text('displayname', response)) ||
      decodeURIComponent(href.replace(/\/+$/, '').split('/').pop() ?? '')
    // Nextcloud names shared calendars "Name (Owner)"
    if (shared && ownerName && name.endsWith(` (${ownerName})`)) name = name.slice(0, -ownerName.length - 3)
    const modes = text('allowed-sharing-modes', response)
    // A published calendar lists its owner among those it's shared with (the link's share): left out
    const shares = shared
      ? []
      : parseInvite(text('invite', response)).filter((s) => s.kind !== 'user' || s.id !== userId)
    const publicUrl = decode(text('href', text('publish-url', response)))
    calendars.push({
      href,
      name,
      color: text('calendar-color', response).slice(0, 7) || DEFAULT_COLOR,
      order: Number(text('calendar-order', response)) || 0,
      // The privilege itself: write-properties (all the birthday calendar allows) is no write access
      writable: !subscription && /<(?:[\w-]+:)?(?:write|write-content|all)\s*\/?>/.test(privileges),
      sharedBy: federated
        ? t('calendar:calendar.shared.otherServer')
        : shared
          ? ownerName || owner
          : undefined,
      ...(shared && !federated
        ? { sharedById: decodeURIComponent(owner.replace(/\/+$/, '').split('/').pop() ?? '') }
        : {}),
      ...(federated ? { federated } : {}),
      ...(shares.length ? { shares } : {}),
      ...(!shared && element('can-be-shared', modes).length ? { canShare: true } : {}),
      ...(!shared && element('can-be-published', modes).length ? { canPublish: true } : {}),
      ...(publicUrl ? { publicUrl } : {}),
      ctag: text('getctag', response) || text('sync-token', response),
      ...(subscription ? { subscription } : {})
    })
  }
  return calendars.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
}

/** Someone a calendar is shared with: a person, a group or a team (Nextcloud's circles) */
export interface CalendarShare {
  /** As the server names them, e.g. principal:principals/users/bob (the share is changed by it) */
  principal: string
  kind: 'user' | 'group' | 'team' | 'other'
  /** Their user, group or team id */
  id: string
  name: string
  readOnly: boolean
}

/** Who a calendar is shared with, from its oc:invite (only its owner gets to see it) */
export function parseInvite(xml: string): CalendarShare[] {
  return element('user', xml).flatMap((user) => {
    const principal = decode(text('href', user))
    const m = /^principal:principals\/(users|groups|circles|[\w-]+)\/(.+)$/.exec(principal)
    if (!m) return []
    let id = m[2]
    try {
      id = decodeURIComponent(m[2])
    } catch {
      // as it is
    }
    const kind =
      m[1] === 'users' ? 'user' : m[1] === 'groups' ? 'group' : m[1] === 'circles' ? 'team' : 'other'
    return [
      {
        principal,
        kind,
        id,
        name: decode(text('common-name', user)) || id,
        // <oc:read/> or <oc:read-write/>
        readOnly: !/<(?:[\w-]+:)?read-write\s*\/?>/.test(text('access', user))
      }
    ]
  })
}

/** The principal to share a calendar with a person (0), group (1) or team (7), by their id */
export function sharePrincipal(shareType: number, id: string): string | null {
  const kind = shareType === 0 ? 'users' : shareType === 1 ? 'groups' : shareType === 7 ? 'circles' : null
  return kind ? `principal:principals/${kind}/${encodeURIComponent(id)}` : null
}

const mailto = (value: unknown): string | undefined =>
  typeof value === 'string' ? value.replace(/^mailto:/i, '').toLowerCase() || undefined : undefined

/** The Talk conversation token in a link to this server, e.g. https://cloud/index.php/call/abc123 */
export function talkTokenIn(value: string | undefined, serverUrl: string): string | undefined {
  if (!value) return undefined
  let base: URL
  try {
    base = new URL(serverUrl.replace(/\/*$/, '/'))
  } catch {
    return undefined
  }
  for (const [link] of value.matchAll(/https?:\/\/[^\s<>"]+/gi)) {
    let url: URL
    try {
      // Without punctuation that ends the sentence around it
      url = new URL(link.replace(/[.,;:!?)\]'>]+$/, ''))
    } catch {
      continue
    }
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) continue
    const rest = url.pathname.slice(base.pathname.length)
    const token = /^(?:index\.php\/)?call\/([a-z0-9]{4,30})\/?$/i.exec(rest)?.[1]
    if (token) return token
  }
  return undefined
}

export interface ParseContext {
  calendarHref: string
  serverUrl: string
  /** The user's email addresses, to find them among attendees */
  myEmails: string[]
  /** False when the server has no Talk: links to its conversations then aren't calls to join here */
  talk?: boolean
}

/** The events in a calendar-query REPORT response. */
export function parseEvents(xml: string, ctx: ParseContext): CalendarEvent[] {
  const events: CalendarEvent[] = []
  for (const response of element('response', xml)) {
    const href = decode(text('href', response))
    const data = decode(text('calendar-data', response).replace(/^<!\[CDATA\[|\]\]>$/g, ''))
    if (!data.includes('BEGIN:VCALENDAR')) continue
    let calendar: ICAL.Component
    try {
      calendar = new ICAL.Component(ICAL.parse(data))
    } catch {
      continue
    }
    for (const vevent of calendar.getAllSubcomponents('vevent')) {
      const event = new ICAL.Event(vevent)
      const startTime = event.startDate
      if (!startTime) continue
      const allDay = startTime.isDate
      const start = startTime.toJSDate().getTime()
      const endTime = event.endDate
      const end = endTime ? endTime.toJSDate().getTime() : start + (allDay ? 86_400_000 : 0)
      const recurrenceId = vevent.getFirstPropertyValue('recurrence-id')?.toString()
      events.push(eventFrom(vevent, { start, end, allDay, recurrenceId }, href, ctx))
    }
  }
  return events
}

/** One occurrence of an event, as Hubbub shows it */
export function eventFrom(
  vevent: ICAL.Component,
  occurrence: { start: number; end: number; allDay: boolean; recurrenceId?: string },
  href: string,
  ctx: ParseContext
): CalendarEvent {
  const { start, end, allDay, recurrenceId } = occurrence
  const event = new ICAL.Event(vevent)
  const mine = new Set(ctx.myEmails.map((e) => e.toLowerCase()))
  const person = (prop: ICAL.Property): EventPerson => {
    const email = mailto(prop.getFirstValue())
    const answer = prop.getParameter('partstat')
    const cutype = String(prop.getParameter('cutype') ?? '').toUpperCase()
    return {
      name: String(prop.getParameter('cn') ?? email ?? ''),
      email,
      answer: typeof answer === 'string' ? (answer.toUpperCase() as Answer) : undefined,
      isMe: !!email && mine.has(email),
      ...(cutype === 'ROOM' || cutype === 'RESOURCE' ? { resource: true } : {})
    }
  }
  const organizerProp = vevent.getFirstProperty('organizer')
  const organizer = organizerProp ? person(organizerProp) : undefined
  const attendees = vevent.getAllProperties('attendee').map(person)
  // You can be among the invitees twice: at an alias, and at your main address, added when the
  // invitation came to an alias your calendar didn't know yet. The answer you gave counts.
  const asMe = attendees.filter((a) => a.isMe)
  const me = asMe.find((a) => a.answer && a.answer !== 'NEEDS-ACTION') ?? asMe[0]
  const noReplies =
    String(organizerProp?.getParameter('schedule-agent') ?? '').toUpperCase() === 'CLIENT' && !organizer?.isMe

  const reminders: number[] = []
  for (const alarm of vevent.getAllSubcomponents('valarm')) {
    const trigger = alarm.getFirstPropertyValue('trigger')
    if (trigger instanceof ICAL.Duration) reminders.push(Math.round(-trigger.toSeconds() / 60))
  }

  const location = event.location || undefined
  const description = event.description || undefined
  const url = vevent.getFirstPropertyValue('url')?.toString()
  const transparent = vevent.getFirstPropertyValue('transp')?.toString().toUpperCase() === 'TRANSPARENT'
  const noForward =
    vevent.getFirstPropertyValue('x-microsoft-donotforwardmeeting')?.toString().toUpperCase() === 'TRUE'
  const privacy = privacyOfClass(vevent.getFirstPropertyValue('class'))
  const geo = geoOf(vevent.getFirstProperty('geo')?.getFirstValue())
  return {
    id: `${href}#${recurrenceId ?? ''}`,
    href,
    calendarHref: ctx.calendarHref,
    uid: event.uid,
    recurrenceId,
    title: event.summary || t('notices:libCaldav.untitledEvent'),
    start,
    end: Math.max(end, start),
    allDay,
    location,
    description,
    status: vevent.getFirstPropertyValue('status')?.toString().toUpperCase(),
    organizer,
    attendees,
    // Without a PARTSTAT an invitee hasn't answered (RFC 5545: NEEDS-ACTION is the default)
    myAnswer: me && !organizer?.isMe ? (me.answer ?? 'NEEDS-ACTION') : undefined,
    ...(noReplies ? { noReplies: true } : {}),
    reminders: reminders.filter((m) => m >= 0).sort((a, b) => a - b),
    ...(transparent ? { free: true } : {}),
    ...(noForward ? { noForward: true } : {}),
    ...(privacy !== 'public' ? { privacy } : {}),
    ...(geo ? { geo } : {}),
    talkToken:
      ctx.talk === false
        ? undefined
        : (talkTokenIn(location, ctx.serverUrl) ??
          talkTokenIn(url, ctx.serverUrl) ??
          talkTokenIn(description, ctx.serverUrl)),
    onlineMeeting: onlineMeetingIn(
      vevent.getFirstPropertyValue('x-microsoft-skypeteamsmeetingurl')?.toString(),
      location,
      url,
      description
    ),
    ...(vevent.hasProperty('attach') ? { attachments: attachmentsOf(vevent) } : {}),
    ...(vevent.hasProperty(NOTE_PROPERTY.toLowerCase()) ? { noteLinks: noteLinksIn(vevent) } : {})
  }
}

/** A Date as the UTC stamp CalDAV time ranges use, e.g. 20261124T000000Z */
export function utcStamp(ms: number): string {
  return new Date(ms)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z')
}
