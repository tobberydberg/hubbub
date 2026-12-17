import { create } from 'zustand'
import { t } from '@renderer/i18n'
import { nextcloud, ShareType } from '@renderer/api/nextcloud'
import type { CalendarEvent, EventAttachment } from '@renderer/lib/caldav'
import { startOfDay } from '@renderer/lib/calendar-time'
import { errorText } from '@renderer/lib/connection'
import { deleting, pendingEvent, type EventForm, type EventJob, type JobStep } from '@renderer/lib/event-jobs'
import { isMsHref } from '@renderer/lib/graph-map'
import { setApp, showToast, useApp } from '@renderer/store/app'
import { useCalendar } from '@renderer/store/calendar'
import { loadView, openEvent, refreshCalendars, setCalendarDate, showCalendar } from './calendar'
import { allowed } from './calendar-access'
import { organizerFor, removeEvent, withConversation, writeEvent, type SaveRequest } from './calendar-edit'

// Saving and deleting events in the background, so the form closes at once: the event shows in the
// calendar straight away, pending, while Hubbub shares the files with the people invited, makes the Talk
// conversation, saves it and (Nextcloud) sends the invitations, which can take a while. When it's done it
// shows as saved and a toast says so; when it fails it stays, marked, with Retry and Edit, so nothing
// typed is lost. A delete takes the event away at once and is sent a few seconds later, so it can be
// undone. Offline, a save or a delete waits to be sent with the other changes (sync/offline.ts).

/** How long a deleted event can be brought back before the delete is sent */
export const UNDO_MS = 5000

interface JobsStore {
  jobs: EventJob[]
}

export const useEventJobs = create<JobsStore>(() => ({ jobs: [] }))

/** What a save still has to do, and the form as it was filled in */
interface SaveWork {
  req: SaveRequest
  /** Files to share with the people invited first, or none */
  share: EventAttachment[] | null
  form: EventForm
}

const work = new Map<string, SaveWork>()
const undoTimers = new Map<string, ReturnType<typeof setTimeout>>()
let seq = 0

const jobOf = (id: string): EventJob | undefined => useEventJobs.getState().jobs.find((j) => j.id === id)

function update(id: string, patch: Partial<EventJob>): void {
  useEventJobs.setState((s) => ({ jobs: s.jobs.map((j) => (j.id === id ? { ...j, ...patch } : j)) }))
}

function drop(id: string): void {
  work.delete(id)
  useEventJobs.setState((s) => ({ jobs: s.jobs.filter((j) => j.id !== id) }))
}

/** The form as it was filled in for a save (to open again as it was), if it's still there */
export const formOf = (jobId: string): EventForm | undefined => work.get(jobId)?.form

/**
 * Saves an event in the background; false when it may not (a toast says why), and the form stays. With
 * `replaces`, a save that failed and was opened again in the form is replaced by this one.
 */
export function saveInBackground(
  accountId: string,
  req: SaveRequest,
  { share, form, replaces }: { share: EventAttachment[] | null; form: EventForm; replaces?: string }
): boolean {
  if (!allowed(accountId, 'change')) return false
  if (replaces) drop(replaces)
  const id = `save-${Date.now().toString(36)}-${++seq}`
  work.set(id, { req, share, form })
  const job: EventJob = {
    id,
    accountId,
    kind: 'save',
    state: 'running',
    event: pendingEvent(id, req.draft, req.calendarHref, req.existing, organizerFor(accountId))
  }
  useEventJobs.setState((s) => ({ jobs: [...s.jobs, job] }))
  void runSave(id)
  return true
}

/** Tries a save that failed again, from where it stopped (files shared and a conversation made stay so) */
export function retrySave(id: string): void {
  if (jobOf(id)?.state === 'failed') void runSave(id)
}

/** Opens a save that failed in the form again, everything as it was typed */
export function editSave(id: string): void {
  const job = jobOf(id)
  const w = work.get(id)
  if (!job || !w) return
  setApp({
    modal: { type: 'event-edit', accountId: job.accountId, eventId: w.req.existing?.id, restore: id }
  })
}

async function runSave(id: string): Promise<void> {
  const w = work.get(id)
  const job = jobOf(id)
  if (!w || !job) return
  const { accountId } = job
  const step = (s: JobStep): void => update(id, { state: 'running', step: s, error: undefined })
  try {
    // Invitees can open the files only when they're shared with them: by link, as Nextcloud Calendar does
    if (w.share) {
      step('files')
      const attachments = await shareWithInvitees(accountId, w.share)
      w.req = { ...w.req, draft: { ...w.req.draft, attachments } }
      w.share = null
    }
    // Made once: tried again, the conversation made already is the one linked
    if (w.req.withTalk) {
      step('talk')
      w.req = await withConversation(accountId, w.req)
    }
    step('save')
    const saved = await writeEvent(accountId, w.req)
    // Shown as saved once the calendar has it (a Microsoft calendar is read again as it's saved)
    if (!saved.queued && !isMsHref(w.req.calendarHref))
      await refreshCalendars(accountId, true).catch(() => undefined)
    drop(id)
    const { draft, existing } = w.req
    const title = draft.title.trim() || t('notices:libCaldav.untitledEvent')
    const people = draft.attendees.filter((a) => !a.room).length
    const text =
      (people
        ? existing
          ? t('notices:events.jobSavedTold', { title })
          : t('notices:events.jobSavedInvited', { title, count: people })
        : t('notices:events.jobSaved', { title })) + (saved.queued ? t('notices:events.offlineNote') : '')
    const href = saved.href
    showToast(
      text,
      'info',
      href
        ? { label: t('common:actions.open'), run: () => void openSaved(accountId, href, draft.start) }
        : undefined
    )
  } catch (err) {
    const error = errorText(err)
    update(id, { state: 'failed', error })
    const title = w.req.draft.title.trim() || t('notices:libCaldav.untitledEvent')
    showToast(t('notices:events.jobNotSaved', { title, error }), 'error', {
      label: t('common:actions.retry'),
      run: () => retrySave(id)
    })
  }
}

/** Shows a saved event in its panel: the occurrence nearest the time it was saved at */
async function openSaved(accountId: string, href: string, start: number): Promise<void> {
  const nearest = (): CalendarEvent | undefined => {
    const a = useCalendar.getState().accounts[accountId]
    return [a?.view, a?.upcoming]
      .flatMap((set) => Object.values(set?.byCalendar ?? {}).flat())
      .filter((e) => e.href === href)
      .sort((x, y) => Math.abs(x.start - start) - Math.abs(y.start - start))[0]
  }
  if (!nearest()) {
    showCalendar(accountId, true)
    setCalendarDate(accountId, startOfDay(start))
    await loadView(accountId)
  } else if (useApp.getState().accounts[accountId]?.view !== 'calendar') showCalendar(accountId, true)
  const event = nearest()
  if (event) openEvent(accountId, event)
}

/**
 * Deletes an event (or one occurrence) in the background: it's gone from the calendar at once, and the
 * delete is sent when it can't be undone any more. On failure it's back, and a toast says why.
 */
export function deleteInBackground(
  accountId: string,
  event: CalendarEvent,
  onlyThis: boolean,
  /** Someone else's meeting: false removes it without telling the organizer you declined */
  tell = true
): void {
  if (deleting(useEventJobs.getState().jobs, accountId, event) || !allowed(accountId, 'change')) return
  const id = `delete-${Date.now().toString(36)}-${++seq}`
  const job: EventJob = {
    id,
    accountId,
    kind: 'delete',
    state: 'waiting',
    event,
    onlyThis,
    ...(tell ? {} : { tell: false as const })
  }
  useEventJobs.setState((s) => ({ jobs: [...s.jobs, job] }))
  // Its panel closes: there's nothing to show
  setApp((s) => {
    if (
      s.rhs?.type === 'event' &&
      s.rhs.accountId === accountId &&
      s.rhs.eventId.startsWith(`${event.href}#`)
    )
      s.rhs = null
  })
  undoTimers.set(
    id,
    setTimeout(() => void sendDelete(id), UNDO_MS)
  )
  const title = event.title || t('notices:libCaldav.untitledEvent')
  showToast(
    t('notices:events.jobDeleted', { title }),
    'info',
    { label: t('common:actions.undo'), run: () => undoDelete(id) },
    UNDO_MS
  )
}

/** Brings a deleted event back, before the delete is sent */
export function undoDelete(id: string): void {
  if (jobOf(id)?.state !== 'waiting') return
  clearTimeout(undoTimers.get(id))
  undoTimers.delete(id)
  drop(id)
}

async function sendDelete(id: string): Promise<void> {
  undoTimers.delete(id)
  const job = jobOf(id)
  if (!job || job.state !== 'waiting') return
  update(id, { state: 'running' })
  try {
    const { queued } = await removeEvent(job.accountId, job.event, !!job.onlyThis, job.tell !== false)
    // Gone from the calendar's own events before it stops being hidden
    if (!queued && !isMsHref(job.event.href))
      await refreshCalendars(job.accountId, true).catch(() => undefined)
    if (queued) showToast(t('notices:events.deleted') + t('notices:events.offlineNote'))
    drop(id)
  } catch (err) {
    drop(id)
    showToast(t('notices:events.deleteFailed', { error: errorText(err) }), 'error')
  }
}

export const isShared = (a: EventAttachment): boolean => !!a.sharedTypes?.split(',').includes('3')

/** The attachments with a public link (view only) for those not shared yet; one that can't be stays as it was */
async function shareWithInvitees(accountId: string, list: EventAttachment[]): Promise<EventAttachment[]> {
  const out: EventAttachment[] = []
  for (const a of list) {
    if (!a.fileId || isShared(a)) {
      out.push(a)
      continue
    }
    try {
      const share = await nextcloud(accountId).share(
        a.name,
        { shareType: ShareType.Link },
        { permissions: 1 }
      )
      out.push(share.url ? { ...a, url: share.url, sharedTypes: '3' } : a)
    } catch (err) {
      showToast(
        t('calendar:dialog.shareFailed', {
          name: a.name.split('/').pop() || a.name,
          error: errorText(err)
        }),
        'error'
      )
      out.push(a)
    }
  }
  return out
}
