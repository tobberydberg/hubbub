import type { CalendarEvent } from './caldav'

// Meetings someone else moved to another time while the user's answer stayed. Outlook and Apple
// Calendar ask the invitees again when a meeting moves, but Nextcloud passes on the answers as the
// organizer's calendar app left them, and Nextcloud Calendar leaves them. So Hubbub remembers when the
// user's invitations take place, and an answered one that has moved since waits for an answer again.

/** One meeting as last seen: its occurrences' start, end and the user's answer, by recurrence id */
export interface SeenMeeting {
  /** The range it was read for */
  from: number
  to: number
  occurrences: Record<string, [start: number, end: number, answer: string]>
}

/** Answers that a move takes back */
const ANSWERED = new Set(['ACCEPTED', 'TENTATIVE', 'DECLINED'])

/** The user's invitations among the events read for a range, by the event's path */
export function seenMeetings(events: CalendarEvent[], from: number, to: number): Map<string, SeenMeeting> {
  const out = new Map<string, SeenMeeting>()
  for (const e of events) {
    if (!e.myAnswer) continue
    const seen = out.get(e.href) ?? { from, to, occurrences: {} }
    seen.occurrences[e.recurrenceId ?? ''] = [e.start, e.end, e.myAnswer]
    out.set(e.href, seen)
  }
  return out
}

/**
 * The occurrences (by recurrence id; '' for a single event) that moved since the meeting was last seen
 * and still have the answer the user gave before. A repeating meeting moved as a whole has occurrences
 * of new ids: those within both ranges count as moved.
 */
export function movedOccurrences(before: SeenMeeting | undefined, now: SeenMeeting): string[] {
  if (!before) return []
  const from = Math.max(before.from, now.from)
  const to = Math.min(before.to, now.to)
  const moved: string[] = []
  for (const [id, [start, end, answer]] of Object.entries(now.occurrences)) {
    if (!ANSWERED.has(answer)) continue
    const was = before.occurrences[id]
    if (was ? (was[0] !== start || was[1] !== end) && was[2] === answer : start >= from && start < to)
      moved.push(id)
  }
  return moved
}

/** The meeting as it is once the moved occurrences wait for an answer */
export function unanswered(seen: SeenMeeting, moved: string[]): SeenMeeting {
  const occurrences = { ...seen.occurrences }
  for (const id of moved) occurrences[id] = [occurrences[id][0], occurrences[id][1], 'NEEDS-ACTION']
  return { ...seen, occurrences }
}

/** Whether a meeting seen is over, and no longer needs remembering */
export const meetingOver = (seen: SeenMeeting, now: number): boolean =>
  Object.values(seen.occurrences).every(([, end]) => end < now) || seen.to < now
