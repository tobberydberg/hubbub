import type { BusyBlocking } from '@shared/ipc'
import type { MsAccountInfo, MsAccountPatch } from '@shared/microsoft'
import { t } from '@renderer/i18n'
import { msBusySourceId } from '@renderer/lib/busy'
import type { CalendarEvent } from '@renderer/lib/caldav'
import {
  BUSY_EVENT_EXPAND,
  BUSY_EVENT_FIELDS,
  msBusyEvents,
  msCalendarHref,
  type GraphEvent
} from '@renderer/lib/graph-map'
import { useMicrosoft } from '@renderer/store/microsoft'
import type { BusyStatus } from '@renderer/store/external'
import { clearBusy, copyBusy } from './busy-time'
import { clearAccountInto } from './ms-busy-into'
import { GraphError, graphAll, msAccount, msErrorText, setAccounts } from './microsoft'

// Busy time from a Microsoft 365 calendar, copied into a Nextcloud calendar of the server the account shows
// with, like a calendar from elsewhere's (sync/busy-time.ts): only the times and a title such as "Busy".
// Its events from today on are read from Graph on their own, whatever the calendar shows, when the
// Microsoft calendars are read (every five minutes at most); Nextcloud is only asked when they changed,
// or after an hour. Hubbub's own copies in a Microsoft calendar are never copied back.

/** A calendar's events are read from Graph at most this often */
const READ_EVERY = 5 * 60_000
/** When Graph throttled without saying how long to wait */
const THROTTLE_WAIT = 60

const HEADERS = { Prefer: 'outlook.timezone="UTC"' }

const lastRun = new Map<string, number>()
const running = new Map<string, Promise<void>>()
const pausedUntil = new Map<string, number>()

export interface MsBusyCalendar {
  account: MsAccountInfo
  calendarId: string
  sourceId: string
  busy: BusyBlocking
}

/** The calendars of a server's Microsoft accounts whose busy time is copied (their calendars turned on) */
export function msBusyOf(serverId: string): MsBusyCalendar[] {
  return useMicrosoft
    .getState()
    .accounts.filter((a) => a.serverId === serverId && a.parts.calendar)
    .flatMap((account) =>
      Object.entries(account.busy ?? {}).map(([calendarId, busy]) => ({
        account,
        calendarId,
        sourceId: msBusySourceId(account.id, calendarId),
        busy
      }))
    )
}

/**
 * Whether a server's busy copy comes from a Microsoft calendar shown with it: the calendar's own event
 * shows instead. An account shown as its own hub keeps its calendars out of the server's, so its copies show
 */
export function knownMsBusy(serverId: string, sourceId: string): boolean {
  return msBusyOf(serverId).some((c) => c.sourceId === sourceId && c.account.mode === 'integrated')
}

const report = (sourceId: string, status: BusyStatus | undefined): void =>
  useMicrosoft.setState((s) => {
    if (status) s.busy[sourceId] = status
    else delete s.busy[sourceId]
  })

/** A calendar's events from Graph between two times, as busy time sees them */
async function readEvents(
  ms: string,
  calendarId: string,
  from: number,
  to: number
): Promise<CalendarEvent[]> {
  // Graph throttled: nothing is asked until it said
  if ((pausedUntil.get(ms) ?? 0) > Date.now()) throw new Error(t('notices:busyTime.throttled'))
  try {
    const list = await graphAll<GraphEvent>(
      ms,
      `/me/calendars/${encodeURIComponent(calendarId)}/calendarView`,
      {
        startDateTime: new Date(from).toISOString(),
        endDateTime: new Date(to).toISOString(),
        $top: 250,
        $select: BUSY_EVENT_FIELDS,
        $expand: BUSY_EVENT_EXPAND
      },
      5000,
      HEADERS
    )
    return msBusyEvents(list, msCalendarHref(ms, calendarId))
  } catch (err) {
    if (err instanceof GraphError && err.status === 429) {
      pausedUntil.set(ms, Date.now() + (err.retryAfter ?? THROTTLE_WAIT) * 1000)
      throw new Error(t('notices:busyTime.throttled'))
    }
    throw new Error(msErrorText(err))
  }
}

/** Brings the busy copies of a server's Microsoft calendars up to date; `force` reads them now */
export async function syncMsBusy(serverId: string, force = false): Promise<void> {
  await Promise.all(
    msBusyOf(serverId).map(async (c) => {
      // One run at a time; a setting just changed runs again after it
      const had = running.get(c.sourceId)
      if (had && !force) return had
      await had
      if (!force && Date.now() - (lastRun.get(c.sourceId) ?? 0) < READ_EVERY) return
      lastRun.set(c.sourceId, Date.now())
      const run = copyBusy({
        accountId: serverId,
        sourceId: c.sourceId,
        busy: c.busy,
        events: (from, to) => readEvents(c.account.id, c.calendarId, from, to),
        report: (status) => report(c.sourceId, status)
      }).finally(() => {
        if (running.get(c.sourceId) === run) running.delete(c.sourceId)
      })
      running.set(c.sourceId, run)
      await run
    })
  )
}

/** Removes a Microsoft calendar's copies from Nextcloud; false when some couldn't be */
async function clear(serverId: string, sourceId: string, busy: BusyBlocking): Promise<boolean> {
  lastRun.delete(sourceId)
  report(sourceId, undefined)
  return clearBusy(serverId, busy.calendarHref, sourceId)
    .then(() => true)
    .catch(() => false)
}

/**
 * Turns a Microsoft calendar's busy time on, changes it or turns it off. Turned off, or going into
 * another calendar, the copies made so far are removed. `busyLeft`: some couldn't be
 */
export async function setMsBusy(
  ms: string,
  calendarId: string,
  busy: BusyBlocking | null
): Promise<{ busyLeft: boolean }> {
  const account = msAccount(ms)
  if (!account) return { busyLeft: false }
  const before = account.busy?.[calendarId]
  const sourceId = msBusySourceId(ms, calendarId)
  setAccounts(await window.hubbub.microsoft.update(ms, { busy: { [calendarId]: busy } }))
  let busyLeft = false
  if (before && before.calendarHref !== busy?.calendarHref)
    busyLeft = !(await clear(account.serverId, sourceId, before))
  if (busy) await syncMsBusy(account.serverId, true)
  return { busyLeft }
}

const forgetting = new Set<string>()

/**
 * After an account's calendars were all read: the busy time of a calendar that's gone (deleted in Outlook,
 * or no longer shared) is removed from Nextcloud, and its setting with it. One whose copies couldn't all be
 * removed keeps its setting, to try again the next time
 */
export async function forgetGoneCalendars(ms: string, calendarIds: string[]): Promise<void> {
  const account = msAccount(ms)
  const gone = Object.keys(account?.busy ?? {}).filter((id) => !calendarIds.includes(id))
  if (!account || !gone.length || forgetting.has(ms)) return
  forgetting.add(ms)
  try {
    const cleared: string[] = []
    for (const id of gone)
      if (await clear(account.serverId, msBusySourceId(ms, id), account.busy![id])) cleared.push(id)
    if (cleared.length)
      setAccounts(
        await window.hubbub.microsoft.update(ms, {
          busy: Object.fromEntries(cleared.map((id) => [id, null]))
        })
      )
  } finally {
    forgetting.delete(ms)
  }
}

/** Removes all of an account's copies (it's going, or not showing its calendars any more) */
async function clearAccount(account: MsAccountInfo): Promise<boolean> {
  const results = await Promise.all([
    ...Object.entries(account.busy ?? {}).map(([calendarId, busy]) =>
      clear(account.serverId, msBusySourceId(account.id, calendarId), busy)
    ),
    // And the busy time it was given in its own calendars
    clearAccountInto(account)
  ])
  return results.every(Boolean)
}

/**
 * Changes a Microsoft account. Moved to another server, or its calendars turned off, the busy time it put
 * into Nextcloud is removed (moved, its settings go too; turned off, they stay for when it's back on)
 */
export async function updateMsAccount(ms: string, patch: MsAccountPatch): Promise<{ busyLeft: boolean }> {
  const before = msAccount(ms)
  const moved = !!patch.serverId && patch.serverId !== before?.serverId
  const calendarOff = patch.parts?.calendar === false && !!before?.parts.calendar
  const busyLeft = before && (moved || calendarOff) ? !(await clearAccount(before)) : false
  setAccounts(await window.hubbub.microsoft.update(ms, patch))
  return { busyLeft }
}

/** Signs out of a Microsoft account, removing the busy time it put into Nextcloud first */
export async function removeMsAccount(ms: string): Promise<{ busyLeft: boolean }> {
  const before = msAccount(ms)
  const busyLeft = before ? !(await clearAccount(before)) : false
  setAccounts(await window.hubbub.microsoft.remove(ms))
  return { busyLeft }
}
