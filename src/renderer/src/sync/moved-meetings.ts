import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { CalendarEvent, CalendarInfo } from '@renderer/lib/caldav'
import { unansweredIcs } from '@renderer/lib/ical-edit'
import {
  meetingOver,
  movedOccurrences,
  seenMeetings,
  unanswered,
  type SeenMeeting
} from '@renderer/lib/moved-meetings'
import { putQuietly } from './quiet-save'

// Meetings someone else moved to another time, waiting for the user's answer again
// (lib/moved-meetings.ts): noticed in the coming 90 days' events as the calendars are read, and saved
// in the user's calendar as unanswered, without Nextcloud telling the organizer anything.

interface SeenState {
  /** By server and event path */
  meetings: Record<string, SeenMeeting>
}

export const useSeenMeetings = create<SeenState>()(
  persist((): SeenState => ({ meetings: {} }), { name: 'hubbub-seen-meetings', version: 1 })
)

/**
 * The events read from one of the user's calendars, with the answer taken back in the meetings that
 * moved since they were last read (also in the calendar itself)
 */
export function withMovedUnanswered(
  accountId: string,
  calendar: CalendarInfo,
  events: CalendarEvent[],
  from: number,
  to: number,
  myEmails: string[]
): CalendarEvent[] {
  // A calendar shared with the user is someone else's to answer in
  if (calendar.sharedBy || calendar.subscription || !calendar.writable) return events
  const before = useSeenMeetings.getState().meetings
  const next = { ...before }
  const moved = new Map<string, string[]>()
  for (const [href, seen] of seenMeetings(events, from, to)) {
    const key = `${accountId} ${href}`
    const ids = movedOccurrences(before[key], seen)
    next[key] = ids.length ? unanswered(seen, ids) : seen
    if (ids.length) moved.set(href, ids)
  }
  const now = Date.now()
  for (const [key, seen] of Object.entries(next)) if (meetingOver(seen, now)) delete next[key]
  useSeenMeetings.setState({ meetings: next })
  if (!moved.size) return events
  for (const [href, ids] of moved) void askAgain(accountId, href, ids, myEmails)
  return events.map((e) =>
    moved.get(e.href)?.includes(e.recurrenceId ?? '') ? { ...e, myAnswer: 'NEEDS-ACTION' } : e
  )
}

async function askAgain(accountId: string, href: string, ids: string[], myEmails: string[]): Promise<void> {
  try {
    const got = await window.hubbub.calendarObject(accountId, { method: 'GET', href })
    if (got.status !== 200) return
    await putQuietly(accountId, href, unansweredIcs(got.body, myEmails, ids), got.etag, false)
  } catch {
    // Left as the organizer's calendar passed it on: it waits for an answer in Hubbub until read again
  }
}
