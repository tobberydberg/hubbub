import type { MsAccountInfo, MsBusyInto } from '@shared/microsoft'
import { t } from '@renderer/i18n'
import { planBusy, wantedBlocks, type BusyBlock } from '@renderer/lib/busy'
import { parseEvents, utcStamp, type CalendarEvent } from '@renderer/lib/caldav'
import { addDays, startOfDay } from '@renderer/lib/calendar-time'
import { BUSY_EVENT_EXPAND, hubbubCopyMarks, msCalendarHref, type GraphEvent } from '@renderer/lib/graph-map'
import { eventsToCopy, msBusyIntoId, msCopyBody, msStoredCopies } from '@renderer/lib/ms-busy-into'
import { useApp } from '@renderer/store/app'
import { useCalendar } from '@renderer/store/calendar'
import { useExternal, type BusyStatus } from '@renderer/store/external'
import { useMicrosoft } from '@renderer/store/microsoft'
import { BUSY_DAYS } from './busy-time'
import { myAddresses } from './calendar'
import { calendarAccess, mayChange } from './calendar-access'
import { externalEventsIn, isExternal, sourceCalendars } from './external'
import { GraphError, graph, graphAll, msAccount, msErrorText, setAccounts } from './microsoft'

// Busy time from your Nextcloud calendars and calendars from elsewhere, copied into one of your Microsoft
// 365 calendars ("Block the time in Microsoft 365"), so colleagues booking a meeting in Outlook see you're
// busy: the other way round from sync/ms-busy.ts. The copies have only their times and a title (see
// lib/ms-busy-into.ts). The calendars are read when the Microsoft calendars are (every five minutes at
// most); Graph is only asked when the copies wanted changed, or after an hour. Hubbub's own copies are never
// copied, either way, so the two directions together don't feed each other.

/** Read at most this often */
const READ_EVERY = 5 * 60_000
/** Graph is asked again after this long even when nothing changed */
const RECHECK = 3_600_000
/** When Graph throttled without saying how long to wait */
const THROTTLE_WAIT = 60
/** Copies are looked for over this span when they're removed */
const CLEAR_PAST = 400
const CLEAR_FUTURE = BUSY_DAYS + 7

const SELECT = 'id,iCalUId,subject,start,end,isAllDay,isCancelled,transactionId'
const HEADERS = { Prefer: 'outlook.timezone="UTC"' }

const lastRun = new Map<string, number>()
const running = new Map<string, Promise<void>>()
const done = new Map<string, { signature: string; at: number }>()
const pausedUntil = new Map<string, number>()
/** A Nextcloud calendar's events as last read, by its path; read again when its change tag changes */
const read = new Map<string, { ctag: string; from: number; at: number; events: CalendarEvent[] }>()

/** Not ready to say what's busy (a calendar not read yet): nothing is changed */
class NotReady extends Error {}

export interface MsBusyIntoCalendar {
  account: MsAccountInfo
  calendarId: string
  sourceId: string
  setting: MsBusyInto
}

/** The Microsoft calendars of a server's accounts that busy time is copied into (their calendars on) */
export function msBusyIntoOf(serverId: string): MsBusyIntoCalendar[] {
  return useMicrosoft
    .getState()
    .accounts.filter((a) => a.serverId === serverId && a.parts.calendar)
    .flatMap((account) =>
      Object.entries(account.busyInto ?? {}).map(([calendarId, setting]) => ({
        account,
        calendarId,
        sourceId: msBusyIntoId(account.id, calendarId),
        setting
      }))
    )
}

const report = (sourceId: string, status: BusyStatus | undefined): void =>
  useMicrosoft.setState((s) => {
    if (status) s.busy[sourceId] = status
    else delete s.busy[sourceId]
  })

/** A Graph request, unless Graph said to wait; a 429 makes the account's next ones wait */
async function ask<T>(ms: string, run: () => Promise<T>): Promise<T> {
  if ((pausedUntil.get(ms) ?? 0) > Date.now()) throw new Error(t('notices:busyTime.throttled'))
  try {
    return await run()
  } catch (err) {
    if (err instanceof GraphError && err.status === 429) {
      pausedUntil.set(ms, Date.now() + (err.retryAfter ?? THROTTLE_WAIT) * 1000)
      throw new Error(t('notices:busyTime.throttled'))
    }
    throw new Error(msErrorText(err))
  }
}

/** A Nextcloud calendar's events from..to, read again when it changed (or after an hour) */
async function nextcloudEvents(
  serverId: string,
  href: string,
  from: number,
  to: number
): Promise<CalendarEvent[]> {
  const calendars = useCalendar.getState().accounts[serverId]?.calendars
  if (!calendars) throw new NotReady()
  const calendar = calendars.find((c) => c.href === href)
  // Deleted, or no longer shared: nothing of it blocks time
  if (!calendar) return []
  const had = read.get(href)
  if (had && had.ctag && had.ctag === calendar.ctag && had.from === from && Date.now() - had.at < RECHECK)
    return had.events
  const xml = await window.hubbub.calendarEvents(serverId, href, utcStamp(from), utcStamp(to))
  const events = parseEvents(xml, {
    calendarHref: href,
    serverUrl: useApp.getState().accounts[serverId]?.info.serverUrl ?? '',
    myEmails: myAddresses(serverId)
  })
  read.set(href, { ctag: calendar.ctag, from, at: Date.now(), events })
  return events
}

/** A calendar from elsewhere's events from..to (fetched on this computer) */
function elsewhereEvents(serverId: string, href: string, from: number, to: number): CalendarEvent[] {
  const sourceId = href.split(':')[1] ?? ''
  if (!useExternal.getState().sources.some((s) => s.id === sourceId)) return []
  // Not fetched yet since Hubbub started
  if (!useExternal.getState().status[sourceId]?.checkedAt && !sourceCalendars(sourceId).length)
    throw new NotReady()
  return externalEventsIn(serverId, from, to)[href] ?? []
}

/** The events of the calendars chosen, from..to */
async function chosenEvents(
  serverId: string,
  from: string[],
  start: number,
  end: number
): Promise<CalendarEvent[]> {
  const lists = await Promise.all(
    from.map((href) =>
      isExternal(href)
        ? elsewhereEvents(serverId, href, start, end)
        : nextcloudEvents(serverId, href, start, end)
    )
  )
  return lists.flat()
}

/** The Microsoft calendar's events from..to, with Hubbub's mark */
const msEvents = (
  ms: string,
  calendarId: string,
  from: number,
  to: number,
  max = 5000
): Promise<GraphEvent[]> =>
  ask(ms, () =>
    graphAll<GraphEvent>(
      ms,
      `/me/calendars/${encodeURIComponent(calendarId)}/calendarView`,
      {
        startDateTime: new Date(from).toISOString(),
        endDateTime: new Date(to).toISOString(),
        $top: 250,
        $select: SELECT,
        $expand: BUSY_EVENT_EXPAND
      },
      max,
      HEADERS
    )
  )

const eventPath = (id: string): string => `/me/events/${encodeURIComponent(id)}`

/** Removes a copy; one already gone is fine */
const remove = (ms: string, id: string): Promise<unknown> =>
  ask(ms, () =>
    graph(ms, { method: 'DELETE', path: eventPath(id) }).catch((err: unknown) => {
      if ((err as { status?: number }).status !== 404) throw err
    })
  )

/** Brings the copies in one Microsoft calendar up to date */
async function copyInto(serverId: string, c: MsBusyIntoCalendar): Promise<void> {
  if (!mayChange(calendarAccess(serverId))) return
  const ms = c.account.id
  const target = useCalendar
    .getState()
    .accounts[serverId]?.microsoft?.find((x) => x.href === msCalendarHref(ms, c.calendarId))
  // Not read yet, or gone (its setting goes with forgetGoneInto)
  if (!target) return
  if (!target.writable) {
    report(c.sourceId, { at: Date.now(), count: 0, error: t('calendar:source.msNotWritable') })
    return
  }
  const from = startOfDay(Date.now())
  const to = addDays(from, BUSY_DAYS)
  let count = 0
  try {
    const events = eventsToCopy(await chosenEvents(serverId, c.setting.from, from, to), new Set())
    const candidates = wantedBlocks(c.sourceId, events, c.setting.allDay)
    count = candidates.length
    const signature = JSON.stringify([c.setting, candidates.map((b) => [b.uid, b.start, b.end])])
    const last = done.get(c.sourceId)
    if (last && last.signature === signature && Date.now() - last.at < RECHECK) return
    const stored = msStoredCopies(await msEvents(ms, c.calendarId, from, to), c.sourceId)
    // The same meeting already in the Microsoft calendar (invited there too) blocks its time there
    const wanted = wantedBlocks(c.sourceId, eventsToCopy(events, stored.uids), c.setting.allDay)
    count = wanted.length
    const plan = planBusy(wanted, stored.copies)
    const retitled = stored.copies.filter(
      (s) =>
        s.title !== c.setting.title && !plan.update.some((u) => u.href === s.href) && !plan.remove.includes(s)
    )
    const change = (block: BusyBlock, id: string): Promise<unknown> =>
      ask(ms, () =>
        graph(ms, { method: 'PATCH', path: eventPath(id), body: msCopyBody(block, c.setting.title) })
      )
    for (const block of plan.create)
      await ask(ms, () =>
        graph(ms, {
          method: 'POST',
          path: `/me/calendars/${encodeURIComponent(c.calendarId)}/events`,
          body: msCopyBody(block, c.setting.title, hubbubCopyMarks(block.uid))
        })
      )
    for (const { block, href } of plan.update) await change(block, href)
    for (const s of retitled) await change(s, s.href)
    for (const s of [...plan.remove.map((r) => r.href), ...stored.extra]) await remove(ms, s)
    done.set(c.sourceId, { signature, at: Date.now() })
    report(c.sourceId, { at: Date.now(), count })
  } catch (err) {
    if (err instanceof NotReady) return
    report(c.sourceId, { at: Date.now(), count, error: err instanceof Error ? err.message : String(err) })
  }
}

/** Brings the copies in a server's Microsoft calendars up to date; `force` reads them now */
export async function syncMsBusyInto(serverId: string, force = false): Promise<void> {
  await Promise.all(
    msBusyIntoOf(serverId).map(async (c) => {
      // One run at a time; a setting just changed runs again after it
      const had = running.get(c.sourceId)
      if (had && !force) return had
      await had
      if (!force && Date.now() - (lastRun.get(c.sourceId) ?? 0) < READ_EVERY) return
      lastRun.set(c.sourceId, Date.now())
      const run = copyInto(serverId, c).finally(() => {
        if (running.get(c.sourceId) === run) running.delete(c.sourceId)
      })
      running.set(c.sourceId, run)
      await run
    })
  )
}

/** Removes every copy made in a Microsoft calendar; false when some couldn't be */
async function clearInto(ms: string, calendarId: string): Promise<boolean> {
  const sourceId = msBusyIntoId(ms, calendarId)
  lastRun.delete(sourceId)
  done.delete(sourceId)
  report(sourceId, undefined)
  try {
    const today = startOfDay(Date.now())
    const list = await msEvents(
      ms,
      calendarId,
      addDays(today, -CLEAR_PAST),
      addDays(today, CLEAR_FUTURE),
      50_000
    )
    const { copies, extra } = msStoredCopies(list, sourceId)
    for (const id of [...copies.map((s) => s.href), ...extra]) await remove(ms, id)
    return true
  } catch {
    return false
  }
}

/**
 * Turns copying busy time into a Microsoft calendar on, changes it or turns it off; turned off, the copies
 * made so far are removed. `busyLeft`: some couldn't be
 */
export async function setMsBusyInto(
  ms: string,
  calendarId: string,
  setting: MsBusyInto | null
): Promise<{ busyLeft: boolean }> {
  const account = msAccount(ms)
  if (!account) return { busyLeft: false }
  const before = account.busyInto?.[calendarId]
  setAccounts(await window.hubbub.microsoft.update(ms, { busyInto: { [calendarId]: setting } }))
  if (!setting) return { busyLeft: before ? !(await clearInto(ms, calendarId)) : false }
  await syncMsBusyInto(account.serverId, true)
  return { busyLeft: false }
}

/** Removes all the copies an account made in its calendars (signed out, moved, or its calendars off) */
export async function clearAccountInto(account: MsAccountInfo): Promise<boolean> {
  const results = await Promise.all(
    Object.keys(account.busyInto ?? {}).map((id) => clearInto(account.id, id))
  )
  return results.every(Boolean)
}

/** After an account's calendars were all read: a calendar that's gone took its copies along; its setting goes */
export async function forgetGoneInto(ms: string, calendarIds: string[]): Promise<void> {
  const gone = Object.keys(msAccount(ms)?.busyInto ?? {}).filter((id) => !calendarIds.includes(id))
  if (!gone.length) return
  for (const id of gone) report(msBusyIntoId(ms, id), undefined)
  setAccounts(
    await window.hubbub.microsoft.update(ms, { busyInto: Object.fromEntries(gone.map((id) => [id, null])) })
  )
}
