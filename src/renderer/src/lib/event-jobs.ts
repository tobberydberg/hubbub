import type { CalendarEvent, EventAttachment, Geo, Privacy } from './caldav'
import { fromDraft } from './calendar-offline'
import type { EventDraft, Invitee, Organizer, Repeat } from './ical-edit'

// Saving and deleting events in the background (sync/event-jobs.ts): what the calendar shows meanwhile. A
// saved event shows at once as it will be (in its place when it's changed, else as a new one), pending
// while it's saved and marked when that failed; a deleted one is gone while it can still be undone and
// while it's deleted. When the work is done the calendar's own events take over.

/** running: being saved or deleted; waiting: deleted, while it can be undone; failed: not saved */
export type JobState = 'running' | 'waiting' | 'failed'

/** What a save is doing: sharing the files with the people invited, making the Talk conversation, saving */
export type JobStep = 'files' | 'talk' | 'save'

export interface EventJob {
  id: string
  accountId: string
  kind: 'save' | 'delete'
  state: JobState
  step?: JobStep
  /**
   * A save: the event as it will be (with the changed event's own id, or a new id of the job's own); a
   * delete: the event taken away
   */
  event: CalendarEvent
  /** A delete of one occurrence of a series only */
  onlyThis?: boolean
  /** A delete of someone else's meeting without telling its organizer you declined */
  tell?: false
  /** Why it failed */
  error?: string
}

/** The ids of new events not saved yet start with this */
export const PENDING_ID = 'pending:'

export const isPendingId = (id: string): boolean => id.startsWith(PENDING_ID)

/**
 * The event form as it was filled in, to open again as it was (Edit, after saving failed): everything typed
 * stays
 */
export interface EventForm {
  title: string
  allDay: boolean
  startDate: string
  startTime: string
  endDate: string
  endTime: string
  repeat: Repeat
  calendarHref: string
  location: string
  description: string
  reminder: number | null
  guests: (Invitee & { userId?: string })[]
  withTalk: boolean
  talkPassword: string
  passwordInInvite: boolean
  forwarding: boolean
  proposals: boolean
  attachments: EventAttachment[] | null
  shareFiles: boolean
  unread: boolean
  privacy: Privacy
  /** Where the place is on the map, when it was picked from a search */
  geo: Geo | null
}

/** A new or changed event as the form made it, as the calendar shows it while it's saved */
export function pendingEvent(
  jobId: string,
  draft: EventDraft,
  calendarHref: string,
  existing?: CalendarEvent,
  organizer?: Organizer | null
): CalendarEvent {
  if (existing) return { ...fromDraft(existing, draft), calendarHref }
  const id = `${PENDING_ID}${jobId}`
  return fromDraft(
    {
      id,
      href: id,
      calendarHref,
      uid: id,
      title: '',
      start: draft.start,
      end: draft.end,
      allDay: draft.allDay,
      attendees: [],
      reminders: [],
      ...(draft.attendees.length && organizer
        ? { organizer: { name: organizer.name, email: organizer.email, isMe: true } }
        : {})
    },
    draft
  )
}

/** Whether a delete takes this event away: the occurrence, or all of the event */
const deletes = (job: EventJob, e: CalendarEvent): boolean =>
  job.onlyThis && job.event.recurrenceId ? e.id === job.event.id : e.href === job.event.href

/** A server's events as the work on them makes them: saved ones as they will be, deleted ones gone */
export function withJobs(events: CalendarEvent[], jobs: EventJob[], accountId: string): CalendarEvent[] {
  let list = events
  for (const job of jobs) {
    if (job.accountId !== accountId) continue
    if (job.kind === 'delete') list = list.filter((e) => !deletes(job, e))
    else if (list.some((e) => e.id === job.event.id))
      list = list.map((e) => (e.id === job.event.id ? job.event : e))
    else list = [...list, job.event]
  }
  return list
}

/** The save under way for an event shown (by its id), if any */
export const saveFor = (jobs: EventJob[], id: string): EventJob | undefined =>
  jobs.find((j) => j.kind === 'save' && j.event.id === id)

/** Whether an event is already being deleted (or waits to be): it isn't deleted twice */
export const deleting = (jobs: EventJob[], accountId: string, event: CalendarEvent): boolean =>
  jobs.some((j) => j.kind === 'delete' && j.accountId === accountId && deletes(j, event))

/** How many saves and deletes are under way, and how many saves failed: for the top bar */
export function jobCounts(jobs: EventJob[]): { saving: number; deleting: number; failed: number } {
  let saving = 0
  let deleted = 0
  let failed = 0
  for (const j of jobs) {
    if (j.state === 'failed') failed++
    else if (j.state === 'running') {
      if (j.kind === 'save') saving++
      else deleted++
    }
  }
  return { saving, deleting: deleted, failed }
}
