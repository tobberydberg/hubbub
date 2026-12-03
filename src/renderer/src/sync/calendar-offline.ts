import type { CalendarInfo } from '@renderer/lib/caldav'
import {
  OFFLINE_DAYS_AHEAD,
  OFFLINE_DAYS_BACK,
  etagsIn,
  type KeptEvents
} from '@renderer/lib/calendar-offline'
import { addDays, startOfDay } from '@renderer/lib/calendar-time'
import { utcStamp } from '@renderer/lib/caldav'
import { isConnectionError } from '@renderer/lib/connection'
import { cacheGet, cachePut, pendingChanges, showingCached, type PendingChange } from './offline'

// Calendars and task lists kept on this computer to read offline: the list of calendars (which Tasks
// reads too), and each calendar's events from a month back to three months ahead, read again when the
// calendar changes.

const BUCKET = 'calendar'

/** The calendars (CalDAV's list, events and tasks both), from the server or as kept */
export async function calendarListXml(accountId: string, part: 'calendar' | 'tasks'): Promise<string> {
  try {
    const xml = await window.hubbub.calendars(accountId)
    showingCached(accountId, part, false)
    void cachePut(accountId, BUCKET, 'list', xml)
    return xml
  } catch (err) {
    if (!isConnectionError(err)) throw err
    const kept = await cacheGet<string>(accountId, BUCKET, 'list')
    if (!kept) throw err
    showingCached(accountId, part, true)
    return kept
  }
}

const eventsKey = (href: string): string => `events/${href}`

/** A calendar's events as kept */
export const keptEvents = (accountId: string, href: string): Promise<KeptEvents | null> =>
  cacheGet<KeptEvents>(accountId, BUCKET, eventsKey(href))

/** The version of an event as last read (to tell, when sending a change, if it changed elsewhere) */
export async function keptEtag(
  accountId: string,
  calendarHref: string,
  href: string
): Promise<string | null> {
  const kept = await keptEvents(accountId, calendarHref)
  return kept ? (etagsIn(kept.xml).get(href) ?? null) : null
}

export const offlineRange = (): [number, number] => {
  const today = startOfDay(Date.now())
  return [addDays(today, -OFFLINE_DAYS_BACK), addDays(today, OFFLINE_DAYS_AHEAD)]
}

const running = new Set<string>()

/**
 * Keeps each calendar's events around today on this computer: read again when a calendar changed (its
 * change tag) or the days moved on, one calendar at a time
 */
export async function keepCalendarsAhead(accountId: string, calendars: CalendarInfo[]): Promise<void> {
  if (running.has(accountId)) return
  running.add(accountId)
  try {
    const [start, end] = offlineRange()
    for (const c of calendars) {
      const kept = await keptEvents(accountId, c.href)
      if (kept && kept.ctag === c.ctag && kept.start === start) continue
      try {
        const xml = await window.hubbub.calendarEvents(
          accountId,
          c.href,
          utcStamp(start),
          utcStamp(end),
          false
        )
        await cachePut(accountId, BUCKET, eventsKey(c.href), {
          ctag: c.ctag,
          start,
          end,
          xml
        } satisfies KeptEvents)
      } catch (err) {
        if (isConnectionError(err)) return
      }
    }
  } finally {
    running.delete(accountId)
  }
}

/** The calendar changes waiting to be sent */
export const pendingEvents = (accountId: string): PendingChange[] =>
  pendingChanges(accountId).filter((c) => c.kind.startsWith('event.'))
