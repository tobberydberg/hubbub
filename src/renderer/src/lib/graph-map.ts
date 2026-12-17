import type { MailAddress, MailFolder, MailFolderRole, MailQuery, MailSummary } from '@shared/mail'
import type { Answer, CalendarEvent, CalendarInfo, EventPerson } from './caldav'
import { geoOf, onlineMeetingIn } from './caldav'
import { draftName, formatAddress, type AddressParts, type Contact, type ContactDraft } from './contacts'
import type { EventDraft } from './ical-edit'
import { localTimeZone } from './ical-edit'
import type { RepeatRule, Weekday } from './repeat'

// Microsoft Graph's mail, events and contacts as Hubbub's own, and back. Pure: no requests here.

// Where things are: a Microsoft account's calendars, events and contacts get paths of their own, so the
// rest of Hubbub can tell them from Nextcloud's ("ms:<account>|<calendar>|<event>").

export const MS_PREFIX = 'ms:'
export const isMsHref = (href: string | undefined): boolean => !!href?.startsWith(MS_PREFIX)
export const msCalendarHref = (ms: string, calendarId: string): string => `${MS_PREFIX}${ms}|${calendarId}`
export const msEventHref = (calendarHref: string, eventId: string): string => `${calendarHref}|${eventId}`
export const msBook = (ms: string): string => `${MS_PREFIX}${ms}`
export const msContactHref = (ms: string, id: string): string => `${MS_PREFIX}${ms}|${id}`

/** A path's parts: the account, the calendar (or contact) and the event */
export function parseMsHref(href: string): { ms: string; id?: string; event?: string } | null {
  if (!isMsHref(href)) return null
  const [ms, id, event] = href.slice(MS_PREFIX.length).split('|')
  return ms ? { ms, ...(id ? { id } : {}), ...(event ? { event } : {}) } : null
}

// Mail

export interface GraphAddress {
  emailAddress?: { name?: string | null; address?: string | null } | null
}

export interface GraphMessage {
  id: string
  /** "#microsoft.graph.eventMessage" for a meeting's invitation, answer or cancellation */
  '@odata.type'?: string
  subject?: string | null
  from?: GraphAddress | null
  sender?: GraphAddress | null
  toRecipients?: GraphAddress[]
  ccRecipients?: GraphAddress[]
  receivedDateTime?: string
  sentDateTime?: string
  isRead?: boolean
  isDraft?: boolean
  flag?: { flagStatus?: 'notFlagged' | 'flagged' | 'complete' }
  hasAttachments?: boolean
  bodyPreview?: string
  internetMessageId?: string
  conversationId?: string
  parentFolderId?: string
  categories?: string[]
  importance?: 'low' | 'normal' | 'high'
  /** Asked for with MESSAGE_EXPAND: what was last done with it (replied, forwarded) */
  singleValueExtendedProperties?: { id: string; value?: string | null }[]
}

/** The fields the message list needs */
export const MESSAGE_FIELDS =
  'id,subject,from,sender,toRecipients,ccRecipients,receivedDateTime,isRead,isDraft,flag,hasAttachments,bodyPreview,internetMessageId,conversationId,parentFolderId,categories,importance'

/**
 * Replied and forwarded aren't fields of Graph's messages: Exchange keeps what was last done with a message
 * in a MAPI property (PidTagLastVerbExecuted, 0x1081: 102 replied, 103 replied to all, 104 forwarded), read
 * with the list. Being the last one only, a message replied to and then forwarded shows as forwarded.
 */
export const LAST_VERB = 'Integer 0x1081'
/** PidTagIconIndex (0x1080): the icon Outlook shows (261 replied, 262 forwarded) */
const ICON_INDEX = 'Integer 0x1080'
export const MESSAGE_EXPAND = `singleValueExtendedProperties($filter=id eq '${LAST_VERB}')`

/** Replied or forwarded, by what was last done with a message */
function lastVerb(m: GraphMessage): { answered: boolean; forwarded: boolean } {
  const v = m.singleValueExtendedProperties?.find(
    (p) => p.id.toLowerCase() === LAST_VERB.toLowerCase()
  )?.value
  return { answered: v === '102' || v === '103', forwarded: v === '104' }
}

export const graphAddress = (a: GraphAddress | null | undefined): MailAddress | null => {
  const email = a?.emailAddress?.address?.trim()
  if (!email) return null
  const name = a?.emailAddress?.name?.trim()
  return { email, ...(name && name !== email ? { name } : {}) }
}

const addresses = (list: GraphAddress[] | undefined): MailAddress[] =>
  (list ?? []).map(graphAddress).filter((a): a is MailAddress => !!a)

export function graphMessage(m: GraphMessage, account: string): MailSummary {
  const from = graphAddress(m.from) ?? graphAddress(m.sender)
  const preview = m.bodyPreview?.replace(/\s+/g, ' ').trim()
  return {
    id: m.id,
    folder: m.parentFolderId ?? '',
    account,
    ...(m.internetMessageId ? { messageId: m.internetMessageId } : {}),
    ...(m.conversationId ? { threadRoot: m.conversationId } : {}),
    subject: m.subject ?? '',
    from: from ? [from] : [],
    to: addresses(m.toRecipients),
    cc: addresses(m.ccRecipients),
    date: Date.parse(m.receivedDateTime ?? m.sentDateTime ?? '') || 0,
    seen: !!m.isRead,
    flagged: m.flag?.flagStatus === 'flagged',
    ...lastVerb(m),
    draft: !!m.isDraft,
    hasAttachments: !!m.hasAttachments,
    ...(preview ? { preview: preview.slice(0, 200) } : {}),
    labels: m.categories ?? [],
    ...(m.importance === 'high' ? { important: true } : {}),
    ...(/eventMessage/i.test(m['@odata.type'] ?? '') ? { invitation: true } : {})
  }
}

export interface GraphFolder {
  id: string
  displayName: string
  parentFolderId?: string
  childFolderCount?: number
  unreadItemCount?: number
  totalItemCount?: number
  isHidden?: boolean
}

/** Graph's names for the folders with a role */
export const WELL_KNOWN: [MailFolderRole, string][] = [
  ['inbox', 'inbox'],
  ['sent', 'sentitems'],
  ['drafts', 'drafts'],
  ['trash', 'deleteditems'],
  ['junk', 'junkemail'],
  ['archive', 'archive']
]

/**
 * The folders as Mail lists them: each with its path of names ("Inbox/Team"), its role from the well-known
 * folders' ids, the ones with a role first as Outlook shows them
 */
export function graphFolders(
  list: GraphFolder[],
  roles: Map<string, MailFolderRole>,
  account: string
): MailFolder[] {
  const byId = new Map(list.map((f) => [f.id, f]))
  const pathOf = (f: GraphFolder, depth = 0): string => {
    const parent = f.parentFolderId ? byId.get(f.parentFolderId) : undefined
    return parent && depth < 20 ? `${pathOf(parent, depth + 1)}/${f.displayName}` : f.displayName
  }
  const order = (r?: MailFolderRole): number => {
    const i = WELL_KNOWN.findIndex(([role]) => role === r)
    return i < 0 ? WELL_KNOWN.length : i
  }
  return list
    .filter((f) => !f.isHidden)
    .map((f): MailFolder => ({
      id: f.id,
      account,
      path: pathOf(f),
      delimiter: '/',
      ...(roles.get(f.id) ? { role: roles.get(f.id) } : {}),
      unread: f.unreadItemCount ?? 0,
      ...(f.totalItemCount !== undefined ? { total: f.totalItemCount } : {}),
      selectable: true
    }))
    .sort((a, b) => order(a.role) - order(b.role) || a.path.localeCompare(b.path))
}

const kql = (v: string): string => v.replace(/["\\]/g, ' ').trim()
const day = (ms: number): string => {
  const d = new Date(ms)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * A search as Graph takes it: words and fields as a KQL search ($search, newest first by itself), or, for
 * read and starred alone, a filter. What neither can say (answered) is checked on each message.
 */
export function graphMailQuery(q: MailQuery): {
  search?: string
  filter?: string
  keep: (m: MailSummary) => boolean
} {
  const terms: string[] = []
  // Words as they are; a phrase quoted (escaped inside the search's own quotes)
  const word = (v: string): string => (/\s/.test(kql(v)) ? `"${kql(v)}"` : kql(v))
  for (const t of q.text) if (kql(t)) terms.push(word(t))
  if (q.from) terms.push(`from:${kql(q.from)}`)
  if (q.to) terms.push(`to:${kql(q.to)}`)
  if (q.cc) terms.push(`cc:${kql(q.cc)}`)
  if (q.subject) terms.push(`subject:${word(q.subject)}`)
  if (q.body) terms.push(`body:${word(q.body)}`)
  // To you: in To (any of your addresses)
  if (q.toAny?.length)
    terms.push(
      q.toAny.length === 1 ? `to:${kql(q.toAny[0])}` : `(${q.toAny.map((a) => `to:${kql(a)}`).join(' OR ')})`
    )
  if (q.label) terms.push(`category:${word(q.label)}`)
  if (q.after !== undefined) terms.push(`received>=${day(q.after)}`)
  if (q.before !== undefined) terms.push(`received<${day(q.before)}`)
  // Invitations can't be asked for: those read are looked at (see keepsInvitations)
  const keep = (m: MailSummary): boolean =>
    (q.unread === undefined || m.seen === !q.unread) &&
    (q.starred === undefined || m.flagged === q.starred) &&
    (q.answered === undefined || m.answered === q.answered) &&
    (!q.invitation || !!m.invitation)
  // With attachments alone is a filter, which keeps the order asked for; with words, part of the search
  if (q.hasAttachment && terms.length) terms.push('hasattachments:true')
  if (terms.length) return { search: `"${terms.join(' ').replace(/"/g, '\\"')}"`, keep }
  const filters = ['receivedDateTime ge 1900-01-01T00:00:00Z']
  if (q.hasAttachment) filters.push('hasAttachments eq true')
  if (q.unread !== undefined) filters.push(`isRead eq ${q.unread ? 'false' : 'true'}`)
  if (q.starred !== undefined) filters.push(`flag/flagStatus ${q.starred ? 'eq' : 'ne'} 'flagged'`)
  return { filter: filters.join(' and '), keep }
}

/** A message's flags changed, as Graph takes them */
export function graphFlagPatch(
  change: Partial<Record<'seen' | 'flagged' | 'answered' | 'forwarded' | 'junk' | 'mdnSent', boolean>>
): Record<string, unknown> | null {
  const patch: Record<string, unknown> = {}
  if (change.seen !== undefined) patch.isRead = change.seen
  if (change.flagged !== undefined) patch.flag = { flagStatus: change.flagged ? 'flagged' : 'notFlagged' }
  // Replied or forwarded from Hubbub: kept as Outlook keeps it (see LAST_VERB)
  if (change.forwarded || change.answered)
    patch.singleValueExtendedProperties = [
      { id: LAST_VERB, value: change.forwarded ? '104' : '102' },
      { id: ICON_INDEX, value: change.forwarded ? '262' : '261' }
    ]
  return Object.keys(patch).length ? patch : null
}

// Calendars and events

export interface GraphCalendar {
  id: string
  name: string
  hexColor?: string
  color?: string
  canEdit?: boolean
  isDefaultCalendar?: boolean
  changeKey?: string
  owner?: { name?: string; address?: string }
}

/** Graph's named colors, for calendars without their own */
const CALENDAR_COLORS: Record<string, string> = {
  lightBlue: '#3a96dd',
  lightGreen: '#5db85c',
  lightOrange: '#e8923a',
  lightGray: '#8e9aaf',
  lightYellow: '#d9b72b',
  lightTeal: '#2fa5a5',
  lightPink: '#d95e9d',
  lightBrown: '#a5734a',
  lightRed: '#d9534f',
  maxColor: '#0f6cbd',
  auto: '#0f6cbd'
}

export function graphCalendar(
  c: GraphCalendar,
  ms: string,
  accountName: string,
  i: number,
  /** The account's own address: a calendar another owner has is shared with the user */
  ownEmail?: string
): CalendarInfo {
  const owner = c.owner?.address?.trim().toLowerCase()
  const others = !!owner && !!ownEmail && owner !== ownEmail.trim().toLowerCase()
  return {
    href: msCalendarHref(ms, c.id),
    name: c.name,
    color:
      (c.hexColor && /^#[0-9a-f]{6}$/i.test(c.hexColor) ? c.hexColor : CALENDAR_COLORS[c.color ?? 'auto']) ??
      '#0f6cbd',
    order: c.isDefaultCalendar ? -1 : i,
    writable: c.canEdit !== false,
    ctag: c.changeKey ?? '',
    source: { id: ms, name: accountName },
    ...(others ? { sharedBy: c.owner?.name || c.owner?.address } : {})
  }
}

export interface GraphDateTime {
  dateTime: string
  timeZone?: string
}

export interface GraphEvent {
  id: string
  iCalUId?: string
  subject?: string | null
  start: GraphDateTime
  end: GraphDateTime
  isAllDay?: boolean
  isCancelled?: boolean
  isOrganizer?: boolean
  showAs?: string
  location?: {
    displayName?: string | null
    coordinates?: { latitude?: number | null; longitude?: number | null } | null
  } | null
  body?: { contentType?: string; content?: string } | null
  bodyPreview?: string
  organizer?: GraphAddress | null
  attendees?: (GraphAddress & { type?: string; status?: { response?: string } })[]
  responseStatus?: { response?: string }
  /** The organizer asks for answers (Graph's default: true) */
  responseRequested?: boolean
  isReminderOn?: boolean
  reminderMinutesBeforeStart?: number
  type?: 'singleInstance' | 'occurrence' | 'exception' | 'seriesMaster'
  seriesMasterId?: string | null
  originalStart?: string | null
  onlineMeeting?: { joinUrl?: string | null } | null
  onlineMeetingProvider?: string
  allowNewTimeProposals?: boolean
  recurrence?: GraphRecurrence | null
  transactionId?: string | null
  singleValueExtendedProperties?: { id: string; value?: string | null }[]
  /** normal, personal, private or confidential (Outlook's Private is private) */
  sensitivity?: string
}

const RESPONSES: Record<string, Answer> = {
  accepted: 'ACCEPTED',
  tentativelyAccepted: 'TENTATIVE',
  declined: 'DECLINED',
  none: 'NEEDS-ACTION',
  notResponded: 'NEEDS-ACTION'
}

/** A time Graph gives (asked for in UTC); an all-day event's day at local midnight */
export function graphTime(t: GraphDateTime, allDay: boolean): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(t.dateTime)
  if (!m) return NaN
  const [, y, mo, d, h = '0', mi = '0', s = '0'] = m
  if (allDay) return new Date(+y, +mo - 1, +d).getTime()
  const utc = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s)
  return !t.timeZone || /^(utc|gmt|etc\/utc)$/i.test(t.timeZone)
    ? utc
    : new Date(+y, +mo - 1, +d, +h, +mi, +s).getTime()
}

/** An event (or one occurrence) of a Microsoft calendar as the calendar shows it */
export function graphEvent(e: GraphEvent, calendarHref: string, myEmails: string[]): CalendarEvent {
  const allDay = !!e.isAllDay
  const start = graphTime(e.start, allDay)
  const end = graphTime(e.end, allDay)
  const mine = new Set(myEmails.map((x) => x.toLowerCase()))
  const org = graphAddress(e.organizer)
  const organizer: EventPerson | undefined = org
    ? { name: org.name ?? org.email, email: org.email, isMe: !!e.isOrganizer }
    : undefined
  const attendees: EventPerson[] = (e.attendees ?? [])
    .map((a) => {
      const who = graphAddress(a)
      if (!who) return null
      const person: EventPerson = {
        name: who.name ?? who.email,
        email: who.email,
        answer: RESPONSES[a.status?.response ?? 'none'] ?? 'NEEDS-ACTION',
        isMe: mine.has(who.email.toLowerCase())
      }
      if (a.type === 'resource') person.resource = true
      return person
    })
    .filter((a): a is EventPerson => !!a)
  // The series' path, and the occurrence's own id after #: a change to "this one" goes to the occurrence
  const href = msEventHref(calendarHref, e.seriesMasterId || e.id)
  const recurrenceId =
    e.type === 'occurrence' || e.type === 'exception' ? (e.originalStart ?? e.start.dateTime) : undefined
  const description = (e.body?.content ?? '').replace(/\r\n/g, '\n').trim() || undefined
  const location = e.location?.displayName?.trim() || undefined
  const geo = geoOf([e.location?.coordinates?.latitude, e.location?.coordinates?.longitude])
  const joinUrl = e.onlineMeeting?.joinUrl
  const answered = RESPONSES[e.responseStatus?.response ?? 'none']
  return {
    id: `${href}#${e.id}`,
    href,
    calendarHref,
    uid: e.iCalUId ?? e.id,
    ...(recurrenceId ? { recurrenceId } : {}),
    title: e.subject?.trim() || 'Untitled event',
    start,
    end: Math.max(end, start),
    allDay,
    ...(location ? { location } : {}),
    ...(description ? { description } : {}),
    ...(e.isCancelled ? { status: 'CANCELLED' } : {}),
    ...(organizer ? { organizer } : {}),
    attendees,
    ...(!e.isOrganizer && organizer && answered ? { myAnswer: answered } : {}),
    ...(!e.isOrganizer && e.responseRequested === false ? { noReplies: true } : {}),
    reminders:
      e.isReminderOn && e.reminderMinutesBeforeStart !== undefined ? [e.reminderMinutesBeforeStart] : [],
    ...(e.showAs === 'free' ? { free: true } : {}),
    // Outlook's Private: who the calendar is shared with sees the time, not the details
    ...(e.sensitivity === 'private' || e.sensitivity === 'confidential' ? { privacy: 'busy' as const } : {}),
    ...(geo ? { geo } : {}),
    ...(joinUrl
      ? { onlineMeeting: { url: joinUrl, service: 'Microsoft Teams' } }
      : (() => {
          const found = onlineMeetingIn(location, description)
          return found ? { onlineMeeting: found } : {}
        })())
  }
}

// Busy time from a Microsoft calendar, copied into Nextcloud (sync/ms-busy.ts). Events Hubbub itself makes
// as busy copies in a Microsoft calendar carry a property of Hubbub's own (read back with the $expand below)
// and a transactionId like their UID, so they're never copied back the other way.

const HUBBUB_COPY = 'String {6c4c83df-5317-4114-a65f-1df103bb652a} Name HubbubBusyCopy'
const COPY_UID = /^hubbub-busy-/

/** Only what busy time needs: times, free or busy, cancelled, my answer, and which occurrence */
export const BUSY_EVENT_FIELDS =
  'id,iCalUId,start,end,isAllDay,isCancelled,isOrganizer,showAs,organizer,responseStatus,type,seriesMasterId,originalStart,transactionId'
/** Reads Hubbub's mark on an event along with it */
export const BUSY_EVENT_EXPAND = `singleValueExtendedProperties($filter=id eq '${HUBBUB_COPY}')`

/**
 * What marks an event Hubbub makes as a busy copy (with the copy's UID). The transactionId differs each
 * time: Graph turns away a POST with one it has seen, and a copy is made again after it was removed
 */
export const hubbubCopyMarks = (
  uid: string,
  now = Date.now()
): Required<Pick<GraphEvent, 'transactionId' | 'singleValueExtendedProperties'>> => ({
  transactionId: `${uid}.${now.toString(36)}`,
  singleValueExtendedProperties: [{ id: HUBBUB_COPY, value: uid }]
})

/** The UID of a busy copy Hubbub made, from its mark (read with BUSY_EVENT_EXPAND) */
export const hubbubCopyUid = (e: GraphEvent): string | undefined =>
  e.singleValueExtendedProperties?.find((p) => p.id.toLowerCase() === HUBBUB_COPY.toLowerCase())?.value ??
  undefined

/** Whether a Microsoft event is a busy copy Hubbub made */
export const isHubbubCopy = (e: GraphEvent): boolean =>
  !!e.singleValueExtendedProperties?.some((p) => p.id.toLowerCase() === HUBBUB_COPY.toLowerCase()) ||
  COPY_UID.test(e.transactionId ?? '') ||
  COPY_UID.test(e.iCalUId ?? '')

/**
 * A Microsoft calendar's events as busy time sees them: Hubbub's own copies left out, and "working
 * elsewhere" free like "free" (you can be booked). Tentative and away (oof) block time, as in Outlook.
 */
export function msBusyEvents(list: GraphEvent[], calendarHref: string): CalendarEvent[] {
  return list
    .filter((g) => !isHubbubCopy(g))
    .map((g) => {
      const e = graphEvent(g, calendarHref, [])
      return g.showAs === 'workingElsewhere' ? { ...e, free: true } : e
    })
}

/** The occurrence's own id, from an event's id ("<series path>#<occurrence id>") */
export const occurrenceIdOf = (e: CalendarEvent): string => e.id.slice(e.id.lastIndexOf('#') + 1)

/** An event's path in Graph, by its calendar and its id there */
export const msEventPathIn = (calendarId: string, eventId: string): string =>
  `/me/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`

/**
 * Where Graph has an event, in the calendar it's in (/me/calendars/{calendar}/events/{id}, which Graph
 * takes for any of the account's calendars, not only the default one): a single event, or one occurrence
 * (also one changed on its own, an "exception") by its own id; with `series`, a repeating event's series
 * (its seriesMaster)
 */
export function msEventPath(
  e: CalendarEvent,
  series: boolean
): { ms: string; calendarId: string; eventId: string; path: string } {
  const ref = parseMsHref(e.href)
  if (!ref?.id || !ref.event) throw new Error('Not a Microsoft event')
  const eventId = series && e.recurrenceId ? ref.event : occurrenceIdOf(e)
  return { ms: ref.ms, calendarId: ref.id, eventId, path: msEventPathIn(ref.id, eventId) }
}

const pad = (n: number): string => String(n).padStart(2, '0')
const localDate = (ms: number): string => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** A time as Graph takes it: UTC, or an all-day event's day in the user's time zone */
export function toGraphTime(ms: number, allDay: boolean): GraphDateTime {
  if (allDay) return { dateTime: `${localDate(ms)}T00:00:00`, timeZone: localTimeZone() }
  return { dateTime: new Date(ms).toISOString().replace(/\.\d{3}Z$/, ''), timeZone: 'UTC' }
}

export interface GraphRecurrence {
  pattern: {
    type: 'daily' | 'weekly' | 'absoluteMonthly' | 'relativeMonthly' | 'absoluteYearly' | 'relativeYearly'
    interval: number
    daysOfWeek?: string[]
    dayOfMonth?: number
    month?: number
    index?: 'first' | 'second' | 'third' | 'fourth' | 'last'
  }
  range: {
    type: 'noEnd' | 'numbered' | 'endDate'
    startDate: string
    endDate?: string
    numberOfOccurrences?: number
  }
}

const DAY_NAMES: Record<Weekday, string> = {
  MO: 'monday',
  TU: 'tuesday',
  WE: 'wednesday',
  TH: 'thursday',
  FR: 'friday',
  SA: 'saturday',
  SU: 'sunday'
}
const INDEX = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', [-1]: 'last' } as const

/** A repeat rule as Graph's recurrence, starting with the event */
export function graphRecurrence(rule: RepeatRule, start: number): GraphRecurrence {
  const date = new Date(start)
  const interval = Math.max(1, rule.interval)
  const index = INDEX[rule.setPos as keyof typeof INDEX] ?? 'first'
  const pattern: GraphRecurrence['pattern'] =
    rule.freq === 'DAILY'
      ? { type: 'daily', interval }
      : rule.freq === 'WEEKLY'
        ? {
            type: 'weekly',
            interval,
            daysOfWeek: (rule.byDay.length
              ? rule.byDay
              : [(['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as Weekday[])[date.getDay()]]
            ).map((d) => DAY_NAMES[d])
          }
        : rule.freq === 'MONTHLY'
          ? rule.monthMode === 'weekday'
            ? { type: 'relativeMonthly', interval, daysOfWeek: [DAY_NAMES[rule.weekday]], index }
            : { type: 'absoluteMonthly', interval, dayOfMonth: rule.byMonthDay[0] ?? date.getDate() }
          : rule.monthMode === 'weekday'
            ? {
                type: 'relativeYearly',
                interval,
                daysOfWeek: [DAY_NAMES[rule.weekday]],
                index,
                month: rule.byMonth[0] ?? date.getMonth() + 1
              }
            : {
                type: 'absoluteYearly',
                interval,
                dayOfMonth: date.getDate(),
                month: rule.byMonth[0] ?? date.getMonth() + 1
              }
  const range: GraphRecurrence['range'] =
    rule.end === 'count'
      ? { type: 'numbered', startDate: localDate(start), numberOfOccurrences: Math.max(1, rule.count) }
      : rule.end === 'until' && rule.until !== null
        ? { type: 'endDate', startDate: localDate(start), endDate: localDate(rule.until) }
        : { type: 'noEnd', startDate: localDate(start) }
  return { pattern, range }
}

const GRAPH_DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

/** A date (YYYY-MM-DD) some days on */
const datePlus = (date: string, days: number): string => {
  const [y, m, d] = date.split('-').map(Number)
  return localDate(new Date(y, m - 1, d + days).getTime())
}

/**
 * A series' recurrence when the whole series moves from one day to another (its first occurrence's days,
 * as YYYY-MM-DD): the weekdays, day of the month and month it names move along, and so do its first and last day
 */
export function shiftedRecurrence(r: GraphRecurrence, from: string, to: string): GraphRecurrence {
  const [fy, fm, fd] = from.split('-').map(Number)
  const [ty, tm, td] = to.split('-').map(Number)
  const days = Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000)
  const round = (n: number, by: number, size: number): number => ((((n - 1 + by) % size) + size) % size) + 1
  const pattern = { ...r.pattern }
  if (days && pattern.daysOfWeek?.length)
    pattern.daysOfWeek = pattern.daysOfWeek.map((d) => {
      const at = GRAPH_DAYS.indexOf(d.toLowerCase())
      return at < 0 ? d : GRAPH_DAYS[(((at + days) % 7) + 7) % 7]
    })
  if (pattern.dayOfMonth && td !== fd) pattern.dayOfMonth = round(pattern.dayOfMonth, td - fd, 31)
  if (pattern.month && tm !== fm) pattern.month = round(pattern.month, tm - fm, 12)
  const range = { ...r.range, startDate: datePlus(r.range.startDate, days) }
  if (range.endDate) range.endDate = datePlus(range.endDate, days)
  return { pattern, range }
}

/** An event as written in the dialog, as Graph takes it (a new event, or the fields of a change) */
export function graphEventBody(draft: EventDraft, isNew: boolean): Record<string, unknown> {
  return {
    subject: draft.title,
    start: toGraphTime(draft.start, draft.allDay),
    end: toGraphTime(draft.end, draft.allDay),
    isAllDay: draft.allDay,
    location: {
      displayName: draft.location,
      // Where it is on the map, when it was looked up (a new place without one leaves none behind)
      ...(draft.geo ? { coordinates: { latitude: draft.geo.lat, longitude: draft.geo.lon } } : {})
    },
    body: { contentType: 'text', content: draft.description },
    isReminderOn: draft.reminder !== null,
    ...(draft.reminder !== null ? { reminderMinutesBeforeStart: draft.reminder } : {}),
    attendees: draft.attendees.map((a) => ({
      emailAddress: { address: a.email, name: a.name || a.email },
      type: a.room ? 'resource' : 'required'
    })),
    ...(draft.proposals !== undefined ? { allowNewTimeProposals: draft.proposals } : {}),
    // Busy only and hidden are both Outlook's Private
    ...(draft.privacy ? { sensitivity: draft.privacy === 'public' ? 'normal' : 'private' } : {}),
    ...(draft.repeat === 'keep'
      ? {}
      : draft.repeat
        ? { recurrence: graphRecurrence(draft.repeat, draft.start) }
        : isNew
          ? {}
          : { recurrence: null })
  }
}

/** Graph's way to answer an invitation */
export const ANSWER_ACTIONS: Partial<Record<Answer, string>> = {
  ACCEPTED: 'accept',
  TENTATIVE: 'tentativelyAccept',
  DECLINED: 'decline'
}

// Contacts

interface GraphPhysicalAddress {
  street?: string | null
  city?: string | null
  state?: string | null
  postalCode?: string | null
  countryOrRegion?: string | null
}

export interface GraphContact {
  id: string
  displayName?: string | null
  givenName?: string | null
  surname?: string | null
  emailAddresses?: { name?: string | null; address?: string | null }[]
  businessPhones?: string[]
  homePhones?: string[]
  mobilePhone?: string | null
  companyName?: string | null
  jobTitle?: string | null
  businessAddress?: GraphPhysicalAddress | null
  homeAddress?: GraphPhysicalAddress | null
  businessHomePage?: string | null
  birthday?: string | null
  personalNotes?: string | null
  categories?: string[]
  changeKey?: string
}

const partsOf = (a: GraphPhysicalAddress | null | undefined): AddressParts | undefined => {
  if (!a) return undefined
  const p = {
    street: a.street ?? '',
    city: a.city ?? '',
    region: a.state ?? '',
    code: a.postalCode ?? '',
    country: a.countryOrRegion ?? ''
  }
  return Object.values(p).some(Boolean) ? p : undefined
}

/** A Microsoft contact as Contacts shows it, in the account's own book (`ms:<account>`) */
export function graphContact(c: GraphContact, ms: string): Contact | null {
  const emails = (c.emailAddresses ?? [])
    .map((e) => e.address?.trim() ?? '')
    .filter(Boolean)
    .map((value) => ({ value }))
  const name =
    c.displayName?.trim() ||
    [c.givenName, c.surname].filter(Boolean).join(' ').trim() ||
    c.companyName?.trim() ||
    emails[0]?.value
  if (!name) return null
  const parts = partsOf(c.businessAddress) ?? partsOf(c.homeAddress)
  const birthday = c.birthday ? /^\d{4}-\d{2}-\d{2}/.exec(c.birthday)?.[0] : undefined
  return {
    uid: c.id,
    name,
    emails,
    phones: [
      ...(c.mobilePhone ? [{ value: c.mobilePhone, type: 'cell' }] : []),
      ...(c.businessPhones ?? []).map((value) => ({ value, type: 'work' })),
      ...(c.homePhones ?? []).map((value) => ({ value, type: 'home' }))
    ].filter((p) => p.value.trim()),
    ...(c.companyName ? { organization: c.companyName } : {}),
    ...(c.jobTitle ? { title: c.jobTitle } : {}),
    ...(parts ? { address: formatAddress(parts), addressParts: parts } : {}),
    ...(c.businessHomePage ? { website: c.businessHomePage } : {}),
    ...(c.personalNotes ? { note: c.personalNotes } : {}),
    book: msBook(ms),
    recent: false,
    href: msContactHref(ms, c.id),
    ...(c.changeKey ? { etag: c.changeKey } : {}),
    ...(c.givenName ? { firstName: c.givenName } : {}),
    ...(c.surname ? { lastName: c.surname } : {}),
    ...(birthday && !birthday.startsWith('0001') ? { birthday } : {}),
    groups: c.categories ?? []
  }
}

/** The contact form as a Microsoft contact (Graph keeps at most three addresses) */
export function graphContactBody(d: ContactDraft): Record<string, unknown> {
  const phones = (type: string): string[] =>
    d.phones.filter((p) => p.value.trim() && (p.type ?? 'other') === type).map((p) => p.value.trim())
  const cell = d.phones.find((p) => p.value.trim() && p.type === 'cell')
  const other = d.phones.filter(
    (p) => p.value.trim() && !['cell', 'work', 'home'].includes(p.type ?? 'other')
  )
  const a = d.address
  return {
    givenName: d.firstName.trim(),
    surname: d.lastName.trim(),
    displayName: draftName(d),
    companyName: d.organization.trim(),
    jobTitle: d.title.trim(),
    emailAddresses: d.emails
      .filter((e) => e.value.trim())
      .slice(0, 3)
      .map((e) => ({ address: e.value.trim(), name: draftName(d) })),
    mobilePhone: cell?.value.trim() ?? '',
    businessPhones: [...phones('work'), ...other.map((p) => p.value.trim())],
    homePhones: phones('home'),
    businessAddress: {
      street: a.street.trim(),
      city: a.city.trim(),
      state: a.region.trim(),
      postalCode: a.code.trim(),
      countryOrRegion: a.country.trim()
    },
    businessHomePage: d.website.trim(),
    personalNotes: d.note,
    birthday: /^\d{4}-\d{2}-\d{2}$/.test(d.birthday) ? `${d.birthday}T00:00:00Z` : null,
    categories: [...new Set(d.groups.map((g) => g.trim()).filter(Boolean))]
  }
}
