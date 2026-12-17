import type { Answer, CalendarEvent, CalendarInfo } from '@renderer/lib/caldav'
import type { EventDraft } from '@renderer/lib/ical-edit'
import {
  ANSWER_ACTIONS,
  graphCalendar,
  graphEvent,
  graphEventBody,
  graphTime,
  isMsHref,
  msCalendarHref,
  msEventHref,
  msEventPath,
  msEventPathIn,
  occurrenceIdOf,
  parseMsHref,
  shiftedRecurrence,
  toGraphTime,
  type GraphCalendar,
  type GraphEvent
} from '@renderer/lib/graph-map'
import { addDays, startOfDay, viewRange } from '@renderer/lib/calendar-time'
import { useMemo } from 'react'
import { t } from '@renderer/i18n'
import { showToast } from '@renderer/store/app'
import { useMicrosoft } from '@renderer/store/microsoft'
import { usePrefs } from '@renderer/store/prefs'
import { updateCalendars, useCalendar } from '@renderer/store/calendar'
import {
  GraphError,
  graph,
  graphAll,
  graphErrorDetail,
  msAccount,
  msAccountsOf,
  msErrorText,
  setMsError,
  useMsShown
} from './microsoft'
import { forgetGoneCalendars, syncMsBusy } from './ms-busy'
import { forgetGoneInto, syncMsBusyInto } from './ms-busy-into'
import { forgetFocusChoices } from './focus-calendars'

// A Microsoft account's calendars in Calendar: read from Graph (calendarView, which gives each occurrence
// of a repeating event), kept here by the range read, and put into the server's event sets like the
// calendars from elsewhere; events are made, changed, answered and deleted through Graph.

const EVENT_FIELDS =
  'id,iCalUId,subject,start,end,isAllDay,isCancelled,isOrganizer,showAs,location,body,organizer,attendees,responseStatus,responseRequested,isReminderOn,reminderMinutesBeforeStart,type,seriesMasterId,originalStart,onlineMeeting,allowNewTimeProposals,sensitivity'
const HEADERS = { Prefer: 'outlook.timezone="UTC", outlook.body-content-type="text"' }
/** Read again after this long */
const MAX_AGE = 5 * 60_000

interface Kept {
  /** Ranges read: [start, end, when] */
  ranges: [number, number, number][]
  events: Map<string, CalendarEvent>
}

const kept = new Map<string, Kept>()
const reading = new Map<string, Promise<void>>()

/** The calendars of a server's Microsoft accounts (read with refreshMsCalendars) */
const calendarsOf = (serverId: string): CalendarInfo[] =>
  useCalendar.getState().accounts[serverId]?.microsoft ?? []

/** Reads the Microsoft accounts' calendars of a server, and their events for the ranges on screen */
export async function refreshMsCalendars(serverId: string, force = false): Promise<void> {
  const accounts = msAccountsOf(serverId, 'calendar')
  const lists = await Promise.all(
    accounts.map(async (a) => {
      try {
        const list = await graphAll<GraphCalendar>(a.id, '/me/calendars', { $top: 100 })
        setMsError(`${a.id}/calendar`, undefined)
        // All read: busy time from a calendar that's gone goes too
        void forgetGoneCalendars(
          a.id,
          list.map((c) => c.id)
        )
        void forgetGoneInto(
          a.id,
          list.map((c) => c.id)
        )
        const hrefs = list.map((c) => msCalendarHref(a.id, c.id))
        forgetFocusChoices(
          serverId,
          (href) => href.startsWith(msCalendarHref(a.id, '')) && !hrefs.includes(href)
        )
        return list.map((c, i) => graphCalendar(c, a.id, a.name, i, a.email))
      } catch (err) {
        setMsError(`${a.id}/calendar`, msErrorText(err))
        // What was read before stays
        return calendarsOf(serverId).filter((c) => c.source?.id === a.id)
      }
    })
  )
  const calendars = lists.flat()
  if (force) for (const c of calendars) kept.delete(c.href)
  updateCalendars(serverId, (a) => {
    a.microsoft = calendars
  })
  // Busy time copied into Nextcloud, read on its own (a while apart)
  void syncMsBusy(serverId)
  // And busy time copied into Microsoft
  void syncMsBusyInto(serverId)
  await fillSets(serverId)
}

/** The ranges of a server's event sets, read where they aren't yet, then shown */
export const loadMsRanges = (serverId: string): Promise<void> => fillSets(serverId)

async function fillSets(serverId: string): Promise<void> {
  const a = useCalendar.getState().accounts[serverId]
  const ranges = [a?.view, a?.upcoming, a?.invitations]
    .filter(Boolean)
    .map((s) => [s!.start, s!.end] as const)
  // The range on screen, also before Nextcloud's calendars are read
  if (!a?.view) {
    const shown = onScreen()
    ranges.push([shown.start, shown.end])
  }
  await Promise.all(ranges.map(([s, e]) => ensureRange(serverId, s, e)))
  publish(serverId)
}

const covered = (k: Kept | undefined, start: number, end: number): boolean =>
  !!k?.ranges.some(([s, e, at]) => s <= start && e >= end && Date.now() - at < MAX_AGE)

/** Reads a range (a little wider) of each calendar where it isn't read, or read a while ago */
async function ensureRange(serverId: string, start: number, end: number): Promise<void> {
  const from = addDays(startOfDay(start), -7)
  const to = addDays(startOfDay(end), 8)
  await Promise.all(
    calendarsOf(serverId).map(async (c) => {
      if (covered(kept.get(c.href), start, end)) return
      const key = `${c.href}|${from}|${to}`
      let run = reading.get(key)
      if (!run) {
        run = readRange(c, from, to).finally(() => reading.delete(key))
        reading.set(key, run)
      }
      await run.catch(() => undefined)
    })
  )
}

async function readRange(c: CalendarInfo, from: number, to: number): Promise<void> {
  const ref = parseMsHref(c.href)
  if (!ref?.id) return
  const me = msAccount(ref.ms)?.email
  const list = await graphAll<GraphEvent>(
    ref.ms,
    `/me/calendars/${encodeURIComponent(ref.id)}/calendarView`,
    {
      startDateTime: new Date(from).toISOString(),
      endDateTime: new Date(to).toISOString(),
      $top: 250,
      $select: EVENT_FIELDS
    },
    5000,
    HEADERS
  )
  const k = kept.get(c.href) ?? { ranges: [], events: new Map() }
  // What was in the range is replaced by what's there now
  for (const [id, e] of k.events) if (e.end > from && e.start < to) k.events.delete(id)
  for (const g of list) {
    const e = graphEvent(g, c.href, me ? [me] : [])
    k.events.set(e.id, e)
  }
  k.ranges = [...k.ranges.filter(([s, e]) => s < from || e > to), [from, to, Date.now()]]
  kept.set(c.href, k)
}

/** The events of a server's Microsoft calendars kept between two times, by calendar */
export function msEventsIn(serverId: string, start: number, end: number): Record<string, CalendarEvent[]> {
  const out: Record<string, CalendarEvent[]> = {}
  for (const c of calendarsOf(serverId)) {
    const k = kept.get(c.href)
    if (!k) continue
    out[c.href] = [...k.events.values()].filter(
      (e) => e.end > start && e.start < end && e.status !== 'CANCELLED'
    )
  }
  return out
}

/** Puts the Microsoft events kept into the server's event sets */
function publish(serverId: string): void {
  updateCalendars(serverId, (a) => {
    if (!a.view) {
      const { start, end } = onScreen()
      a.view = { start, end, byCalendar: {}, ctags: {} }
    }
    for (const which of ['view', 'upcoming', 'invitations'] as const) {
      const set = a[which]
      if (!set) continue
      for (const href of Object.keys(set.byCalendar)) if (isMsHref(href)) delete set.byCalendar[href]
      const found = msEventsIn(serverId, set.start, set.end)
      for (const [href, list] of Object.entries(found))
        set.byCalendar[href] =
          which === 'invitations' ? list.filter((e) => e.myAnswer === 'NEEDS-ACTION') : list
    }
  })
}

const onScreen = (): { start: number; end: number } =>
  viewRange(usePrefs.getState().calendarView, useCalendar.getState().date)

/** After a change: read again and shown */
async function changed(serverId: string, calendarHref: string): Promise<void> {
  kept.delete(calendarHref)
  await fillSets(serverId)
}

/** Where Graph has the event: this occurrence (or the single event), or with !onlyThis its whole series */
const eventPath = (e: CalendarEvent, onlyThis: boolean): { ms: string; path: string } =>
  msEventPath(e, !onlyThis)

/**
 * Makes or changes an event in a Microsoft calendar, and reads the calendar again; throws when it can't.
 * Gives the event's path
 */
export async function writeMsEvent(
  serverId: string,
  calendarHref: string,
  draft: EventDraft,
  existing?: CalendarEvent
): Promise<string> {
  if (existing && existing.calendarHref !== calendarHref)
    throw new Error(t('notices:microsoft.noMoveBetweenCalendars'))
  const ref = parseMsHref(calendarHref)
  if (!ref?.id) throw new Error('Unknown calendar')
  // One occurrence changed is that occurrence; its series keeps its repeating
  const body = graphEventBody(existing?.recurrenceId ? { ...draft, repeat: 'keep' } : draft, !existing)
  let href = existing?.href
  if (existing) {
    const { ms, path } = eventPath(existing, true)
    await graph(ms, { method: 'PATCH', path, body })
  } else {
    const made = await graph<GraphEvent | undefined>(ref.ms, {
      method: 'POST',
      path: `/me/calendars/${encodeURIComponent(ref.id)}/events`,
      body
    })
    href = made?.id ? msEventHref(calendarHref, made.id) : undefined
  }
  await changed(serverId, calendarHref)
  return href ?? calendarHref
}

/**
 * Deletes an event (or one occurrence) in a Microsoft calendar, and reads the calendar again; throws when it
 * can't. Graph's DELETE tells the invitees only when the organizer deletes (a cancellation); an invitee's
 * DELETE tells the organizer nothing. So someone else's meeting the organizer wants answers for is
 * declined first (the organizer is told, as when an invitee deletes it in Nextcloud), then deleted.
 */
export async function removeMsEvent(
  serverId: string,
  event: CalendarEvent,
  onlyThis: boolean,
  /** false: deleted without declining (the organizer isn't told) */
  tell = true
): Promise<void> {
  const { ms, path } = eventPath(event, onlyThis)
  // Not told is no reason to keep it: it's deleted anyway, and a notice says the organizer wasn't told
  let notTold: string | undefined
  if (tell && msRemovalDeclines(event, calendarsOf(serverId))) {
    await graph(ms, { method: 'POST', path: `${path}/decline`, body: { sendResponse: true } }).catch(
      (err: unknown) => {
        if ((err as { status?: number }).status !== 404) notTold = graphErrorDetail(err)
      }
    )
  }
  // Declined, Exchange may have taken it out of the calendar already
  await graph(ms, { method: 'DELETE', path }).catch((err: unknown) => {
    if ((err as { status?: number }).status !== 404) throw new Error(graphErrorDetail(err))
  })
  if (notTold) showToast(t('notices:microsoft.declineNotSent', { error: notTold }), 'error')
  await changed(serverId, event.calendarHref)
}

/**
 * Whether removing a Microsoft event declines it first, so its organizer is told: someone else's meeting
 * you're invited to and haven't declined, whose organizer asks for answers, in a calendar of your own
 */
export function msRemovalDeclines(event: CalendarEvent, calendars: CalendarInfo[]): boolean {
  if (!event.organizer || event.organizer.isMe || !event.myAnswer) return false
  if (event.myAnswer === 'DECLINED' || event.noReplies || event.status === 'CANCELLED') return false
  return !calendars.find((c) => c.href === event.calendarHref)?.sharedBy
}

const ANSWERED: Partial<
  Record<
    Answer,
    'notices:microsoft.answered.yes' | 'notices:microsoft.answered.maybe' | 'notices:microsoft.answered.no'
  >
> = {
  ACCEPTED: 'notices:microsoft.answered.yes',
  TENTATIVE: 'notices:microsoft.answered.maybe',
  DECLINED: 'notices:microsoft.answered.no'
}

/**
 * Answers an invitation in a Microsoft calendar: the organizer is told, unless they asked for no answers
 * (as Outlook does then). For a repeating meeting's series the answer goes to its seriesMaster; when Graph
 * doesn't find the series by the id read with the occurrence, the occurrence is asked for its series again
 * (an id can change, e.g. when the item moves) and the answer sent there once more. A failure's notice
 * gives Graph's code and message.
 */
export async function answerMsEvent(
  serverId: string,
  event: CalendarEvent,
  answer: Answer,
  onlyThis: boolean
): Promise<boolean> {
  const action = ANSWER_ACTIONS[answer]
  try {
    const said = ANSWERED[answer]
    if (!action || !said) throw new Error(t('notices:microsoft.answerNotPossible'))
    const where = msEventPath(event, !onlyThis)
    const send = (path: string): Promise<unknown> =>
      graph(where.ms, { method: 'POST', path: `${path}/${action}`, body: { sendResponse: !event.noReplies } })
    try {
      await send(where.path)
    } catch (err) {
      const series = !onlyThis && !!event.recurrenceId
      if (!series || !notFound(err)) throw err
      const master = await seriesOf(where.ms, where.calendarId, occurrenceIdOf(event)).catch(() => undefined)
      if (!master || master === where.eventId) throw err
      await send(msEventPathIn(where.calendarId, master))
    }
    showToast(t(said, { name: event.title }))
    await changed(serverId, event.calendarHref)
    return true
  } catch (err) {
    showToast(t('notices:microsoft.answerNotSent', { error: graphErrorDetail(err) }), 'error')
    return false
  }
}

const notFound = (err: unknown): boolean =>
  err instanceof GraphError && (err.status === 404 || err.code === 'ErrorItemNotFound')

/** The series an occurrence belongs to, as Graph has it now */
async function seriesOf(ms: string, calendarId: string, occurrenceId: string): Promise<string | undefined> {
  const e = await graph<GraphEvent>(ms, {
    method: 'GET',
    path: msEventPathIn(calendarId, occurrenceId),
    query: { $select: 'id,type,seriesMasterId' }
  })
  return e.seriesMasterId ?? undefined
}

/**
 * Moves an event to another time (dragged in the calendar). For one occurrence of a repeating event, with
 * `scope` "all" the whole series moves (and stretches) as much; else only that occurrence
 */
export async function retimeMsEvent(
  serverId: string,
  event: CalendarEvent,
  start: number,
  end: number,
  scope: 'this' | 'all' = 'this'
): Promise<boolean> {
  try {
    if (scope === 'all' && event.recurrenceId) {
      const { ms, path } = eventPath(event, false)
      await graph(ms, { method: 'PATCH', path, body: await seriesRetimed(ms, path, event, start, end) })
    } else {
      const { ms, path } = eventPath(event, true)
      await graph(ms, {
        method: 'PATCH',
        path,
        body: {
          start: toGraphTime(start, event.allDay),
          end: toGraphTime(end, event.allDay),
          isAllDay: event.allDay
        }
      })
    }
    await changed(serverId, event.calendarHref)
    return true
  } catch (err) {
    showToast(t('notices:microsoft.eventNotMoved', { error: msErrorText(err) }), 'error')
    return false
  }
}

/** The series' new times (and recurrence, when it moved to other days), from one occurrence moved */
async function seriesRetimed(
  ms: string,
  path: string,
  event: CalendarEvent,
  start: number,
  end: number
): Promise<Record<string, unknown>> {
  const master = await graph<GraphEvent>(ms, {
    method: 'GET',
    path,
    query: { $select: 'start,end,isAllDay,recurrence' },
    headers: HEADERS
  })
  const allDay = !!master.isAllDay
  const from = graphTime(master.start, allDay)
  const length = graphTime(master.end, allDay) - from + (end - start) - (event.end - event.start)
  const to = from + (start - event.start)
  const day = (ms: number): string => toGraphTime(ms, true).dateTime.slice(0, 10)
  return {
    start: toGraphTime(to, allDay),
    end: toGraphTime(to + length, allDay),
    ...(master.recurrence && day(to) !== day(from)
      ? { recurrence: shiftedRecurrence(master.recurrence, day(from), day(to)) }
      : {})
  }
}

const NO_HREFS: string[] = []

/**
 * The calendars hidden in a server's calendar: those hidden in the sidebar, and what the place shown leaves
 * out. In a Microsoft account's hub everything but its calendars; else the hubs' calendars
 */
export function useCalendarHidden(serverId: string, extra: string[] = NO_HREFS): string[] {
  const hidden = usePrefs((s) => s.hiddenCalendars[serverId]) ?? NO_HREFS
  const data = useCalendar((s) => s.accounts[serverId])
  const shown = useMsShown(serverId, 'calendar')
  const shownKey = shown.accounts.join(',')
  const hubs = useMicrosoft((s) =>
    s.accounts
      .filter((a) => a.serverId === serverId && a.mode === 'hub')
      .map((a) => a.id)
      .join(',')
  )
  return useMemo(() => {
    const ms = data?.microsoft ?? []
    const out = shown.onlyMs
      ? [
          ...(data?.calendars ?? []),
          ...(data?.external ?? []),
          ...ms.filter((c) => !shown.accounts.includes(c.source?.id ?? ''))
        ].map((c) => c.href)
      : ms.filter((c) => hubs.split(',').includes(c.source?.id ?? '')).map((c) => c.href)
    return out.length || (shown.onlyMs && extra.length)
      ? [...hidden, ...out, ...(shown.onlyMs ? extra : [])]
      : hidden
    // `shown` is new each time: what it says is in the key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hidden, data?.calendars, data?.external, data?.microsoft, hubs, shown.onlyMs, shownKey, extra])
}
