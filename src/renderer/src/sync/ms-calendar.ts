import type { Answer, CalendarEvent, CalendarInfo } from '@renderer/lib/caldav'
import type { EventDraft } from '@renderer/lib/ical-edit'
import {
  ANSWER_ACTIONS,
  graphCalendar,
  graphEvent,
  graphEventBody,
  graphTime,
  isMsHref,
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
import { graph, graphAll, msAccount, msAccountsOf, msErrorText, setMsError, useMsShown } from './microsoft'
import { forgetGoneCalendars, syncMsBusy } from './ms-busy'
import { forgetGoneInto, syncMsBusyInto } from './ms-busy-into'

// A Microsoft account's calendars in Calendar: read from Graph (calendarView, which gives each occurrence
// of a repeating event), kept here by the range read, and put into the server's event sets like the
// calendars from elsewhere; events are made, changed, answered and deleted through Graph.

const EVENT_FIELDS =
  'id,iCalUId,subject,start,end,isAllDay,isCancelled,isOrganizer,showAs,location,body,organizer,attendees,responseStatus,isReminderOn,reminderMinutesBeforeStart,type,seriesMasterId,originalStart,onlineMeeting,allowNewTimeProposals'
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

const eventPath = (e: CalendarEvent, onlyThis: boolean): { ms: string; path: string } => {
  const ref = parseMsHref(e.href)
  if (!ref?.event) throw new Error('Not a Microsoft event')
  const id = onlyThis || !e.recurrenceId ? occurrenceIdOf(e) : ref.event
  return { ms: ref.ms, path: `/me/events/${encodeURIComponent(id)}` }
}

/** Makes or changes an event in a Microsoft calendar; false when it couldn't (a toast says why) */
export async function saveMsEvent(
  serverId: string,
  calendarHref: string,
  draft: EventDraft,
  existing?: CalendarEvent
): Promise<boolean> {
  try {
    if (existing && existing.calendarHref !== calendarHref)
      throw new Error(t('notices:microsoft.noMoveBetweenCalendars'))
    const ref = parseMsHref(calendarHref)
    if (!ref?.id) throw new Error('Unknown calendar')
    // One occurrence changed is that occurrence; its series keeps its repeating
    const body = graphEventBody(existing?.recurrenceId ? { ...draft, repeat: 'keep' } : draft, !existing)
    if (existing) {
      const { ms, path } = eventPath(existing, true)
      await graph(ms, { method: 'PATCH', path, body })
    } else
      await graph(ref.ms, {
        method: 'POST',
        path: `/me/calendars/${encodeURIComponent(ref.id)}/events`,
        body
      })
    showToast(
      t(
        existing
          ? draft.attendees.length
            ? 'notices:microsoft.savedTold'
            : 'notices:microsoft.saved'
          : draft.attendees.length
            ? 'notices:microsoft.createdInvited'
            : 'notices:microsoft.created'
      )
    )
    await changed(serverId, calendarHref)
    return true
  } catch (err) {
    showToast(t('notices:microsoft.eventNotSaved', { error: msErrorText(err) }), 'error')
    return false
  }
}

export async function deleteMsEvent(
  serverId: string,
  event: CalendarEvent,
  onlyThis: boolean
): Promise<boolean> {
  try {
    const { ms, path } = eventPath(event, onlyThis)
    await graph(ms, { method: 'DELETE', path }).catch((err: unknown) => {
      if ((err as { status?: number }).status !== 404) throw err
    })
    showToast(t('notices:microsoft.eventDeleted'))
    await changed(serverId, event.calendarHref)
    return true
  } catch (err) {
    showToast(t('notices:microsoft.eventNotDeleted', { error: msErrorText(err) }), 'error')
    return false
  }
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

/** Answers an invitation in a Microsoft calendar (the organizer is told) */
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
    const { ms, path } = eventPath(event, onlyThis)
    await graph(ms, { method: 'POST', path: `${path}/${action}`, body: { sendResponse: true } })
    showToast(t(said, { name: event.title }))
    await changed(serverId, event.calendarHref)
    return true
  } catch (err) {
    showToast(t('notices:microsoft.answerNotSent', { error: msErrorText(err) }), 'error')
    return false
  }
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
