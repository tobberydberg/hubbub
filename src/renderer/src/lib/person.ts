import type { FileShare } from '@renderer/api/nextcloud'
import type { CalendarEvent } from './caldav'

// What the person view shows of someone: the meetings you share with them, and the files shared between
// you, picked from what was read (each list capped, newest or nearest first).

const lower = (s: string): string => s.trim().toLowerCase()

/** Whether an event is with this person: they're its organizer or invited */
export function withPerson(e: CalendarEvent, emails: string[]): boolean {
  const set = new Set(emails.map(lower))
  return [e.organizer, ...e.attendees].some((p) => !!p?.email && !p.isMe && set.has(lower(p.email)))
}

/** The next meetings with someone (soonest first) and the recent ones (latest first) */
export function meetingsWith(
  events: CalendarEvent[],
  emails: string[],
  now: number,
  cap = 3
): { next: CalendarEvent[]; recent: CalendarEvent[] } {
  const seen = new Set<string>()
  const mine = events
    .filter((e) => withPerson(e, emails))
    .filter((e) => (seen.has(e.id) ? false : (seen.add(e.id), true)))
  return {
    next: mine
      .filter((e) => e.end > now)
      .sort((a, b) => a.start - b.start)
      .slice(0, cap),
    recent: mine
      .filter((e) => e.end <= now)
      .sort((a, b) => b.start - a.start)
      .slice(0, cap)
  }
}

export interface SharedBetween {
  share: FileShare
  /** Shared with you by them, or by you with them */
  byThem: boolean
}

/** Files and folders shared between you and someone (person shares only), newest first */
export function sharedBetween(
  withMe: FileShare[],
  byMe: FileShare[],
  userId: string,
  cap = 8
): SharedBetween[] {
  return [
    ...withMe.filter((s) => s.uid_owner === userId).map((share) => ({ share, byThem: true })),
    ...byMe
      .filter((s) => s.share_type === 0 && s.share_with === userId)
      .map((share) => ({ share, byThem: false }))
  ]
    .sort((a, b) => b.share.stime - a.share.stime)
    .slice(0, cap)
}
