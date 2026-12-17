import { t } from '@renderer/i18n'
import { isMsHref } from '@renderer/lib/graph-map'
import { answerMsEvent, removeMsEvent, writeMsEvent } from './ms-calendar'
import { msErrorText } from './microsoft'
import { talk } from '@renderer/api/talk'
import type { Answer, CalendarEvent } from '@renderer/lib/caldav'
import {
  editDescriptionIcs,
  excludeOccurrenceIcs,
  foldDrafts,
  inviteMoreIcs,
  newEventIcs,
  newUid,
  setAnswerIcs,
  updateEventIcs,
  type EventDraft,
  type Invitee,
  type Organizer
} from '@renderer/lib/ical-edit'
import { RoomType } from '@shared/talk-types'
import { formatDate } from '@renderer/lib/calendar-time'
import { setApp, showToast, useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { useCalendar } from '@renderer/store/calendar'
import { myAddresses, refreshCalendars, showPendingEvents } from './calendar'
import { allowed, calendarAccess, mayChange } from './calendar-access'
import { occurrenceOf, setNoteLinkIcs } from '@renderer/lib/meeting-notes'
import { errorText } from '@renderer/lib/connection'
import { refusedOrRetry, shouldRetry } from '@renderer/lib/replay-status'
import {
  movedHref,
  type EventAnswerData,
  type EventDeleteData,
  type EventMoveData,
  type EventSaveData
} from '@renderer/lib/calendar-offline'
import type { ReplayOutcome } from '@renderer/lib/offline-queue'
import { keptEtag } from './calendar-offline'
import { nowOrLater, registerReplay, serverReachable, type PendingChange } from './offline'
import { createWithPassword } from './meeting-password'
import { withInvitePassword } from '@renderer/lib/meeting-password'
import {
  calendarUriOf,
  davFailure,
  davReason,
  isTrashConflict,
  trashedWithUid
} from '@renderer/lib/caldav-trash'

// Changing events on the server: answering invitations, creating, editing and deleting. Every
// change starts from the event as the server has it now and is saved with its ETag, so nothing
// changed elsewhere in the meantime is lost; Nextcloud then sends invitations and answers.

class Conflict extends Error {}

async function read(accountId: string, href: string): Promise<{ ics: string; etag: string | null }> {
  const res = await window.hubbub.calendarObject(accountId, { method: 'GET', href })
  if (res.status !== 200) throw new Error(t('notices:events.readFailed', { status: res.status }))
  return { ics: res.body, etag: res.etag }
}

/** What went wrong, with the server's own reason after it when it gave one */
const withReason = (text: string, body: string): string => {
  const why = davReason(body)
  return why ? `${text} (${why})` : text
}

async function write(
  accountId: string,
  href: string,
  ics: string,
  etag: string | null,
  noReply = false
): Promise<void> {
  const res = await window.hubbub.calendarObject(accountId, {
    method: 'PUT',
    href,
    body: ics,
    etag,
    ...(noReply ? { noReply } : {})
  })
  if (res.status === 412) throw new Conflict(t('notices:events.changedElsewhere'))
  if (res.status === 403) throw new Error(withReason(t('notices:events.mayNotChange'), res.body))
  if (res.status < 200 || res.status >= 300)
    throw new Error(withReason(t('notices:events.saveFailedHttp', { status: res.status }), res.body))
}

/** Reads, changes and saves an event, once more if it changed in between. */
async function change(
  accountId: string,
  href: string,
  edit: (ics: string) => string,
  /** Nextcloud sends the organizer no reply for the change (Schedule-Reply: F) */
  noReply = false
): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const { ics, etag } = await read(accountId, href)
    try {
      await write(accountId, href, edit(ics), etag, noReply)
      return
    } catch (err) {
      if (!(err instanceof Conflict) || attempt > 0) throw err
    }
  }
}

function account(accountId: string) {
  const a = useApp.getState().accounts[accountId]
  if (!a) throw new Error('Unknown account')
  return a
}

/** The user as organizer of invitations; null without an email address, which invitations need */
export function organizerFor(accountId: string): Organizer | null {
  const a = useApp.getState().accounts[accountId]
  const email = a?.user?.email
  return email ? { name: a.user?.displayname ?? a.info.displayName, email } : null
}

const ANSWER_KEY = {
  ACCEPTED: 'accepted',
  TENTATIVE: 'tentative',
  DECLINED: 'declined',
  'NEEDS-ACTION': 'needsAction',
  DELEGATED: 'delegated'
} as const satisfies Record<Answer, string>

/**
 * Answers an invitation; for a repeating event with `onlyThis` for this occurrence only. false when it
 * couldn't (a toast says why); else whether the answer was kept to send when back online (`queued`)
 */
export async function answerInvitation(
  accountId: string,
  event: CalendarEvent,
  answer: Answer,
  onlyThis = false
): Promise<false | { queued: boolean }> {
  if (!allowed(accountId, 'answer')) return false
  if (isMsHref(event.href))
    return (await answerMsEvent(accountId, event, answer, onlyThis)) && { queued: false }
  const emails = myAddresses(accountId)
  const occurrence = onlyThis ? event.recurrenceId : undefined
  try {
    if (!emails.length) throw new Error(t('notices:events.noAddress'))
    const data: EventAnswerData = { event, answer, onlyThis, emails }
    const later = await nowOrLater(accountId, serverReachable(accountId), () => sendAnswer(accountId, data), {
      target: `event:${event.href}`,
      kind: 'event.answer',
      op: 'update',
      label: t(`notices:events.answered.${ANSWER_KEY[answer]}`, { title: event.title }),
      data
    })
    showToast(
      (occurrence
        ? t(`notices:events.answeredOn.${ANSWER_KEY[answer]}`, {
            title: event.title,
            date: formatDate(event.start, { weekday: 'short' })
          })
        : t(`notices:events.answered.${ANSWER_KEY[answer]}`, { title: event.title })) +
        (later ? offlineNote() : '')
    )
    afterChange(accountId, later)
    return { queued: later }
  } catch (err) {
    showToast(t('notices:events.answerFailed', { error: errorText(err) }), 'error')
    return false
  }
}

/** Said after a change kept to send later */
const offlineNote = (): string => t('notices:events.offlineNote')

/** The calendar shown again after a change: from the server, or with the change kept offline */
function afterChange(accountId: string, later: boolean): void {
  if (later) showPendingEvents(accountId)
  else void refreshCalendars(accountId, true)
}

function sendAnswer(accountId: string, data: EventAnswerData): Promise<void> {
  const occurrence = data.onlyThis ? data.event.recurrenceId : undefined
  return change(accountId, data.event.href, (ics) => setAnswerIcs(ics, data.emails, data.answer, occurrence))
}

export interface SaveRequest {
  calendarHref: string
  draft: EventDraft
  /** The event being edited, or none for a new one */
  existing?: CalendarEvent
  /** Create a Talk conversation for the event and link it */
  withTalk?: boolean
  /** User ids of invited people on this server, to add to the Talk conversation */
  talkParticipants?: string[]
  /** Guests join the Talk conversation by its link with this password; none keeps it to its members */
  talkPassword?: string
  /** The invitation gives the password next to the link; else it says to ask the organizer for it */
  passwordInInvite?: boolean
}

/** Creates or changes an event. Resolves with false when it couldn't be saved (a toast says why). */
export async function saveEvent(accountId: string, req: SaveRequest): Promise<boolean> {
  if (!allowed(accountId, 'change')) return false
  const ms = isMsHref(req.calendarHref) || isMsHref(req.existing?.href)
  try {
    const saved = await writeEvent(accountId, await withConversation(accountId, req))
    if (!ms) {
      showToast(savedText(req, saved.queued))
      afterChange(accountId, saved.queued)
    }
    return true
  } catch (err) {
    showToast(
      ms
        ? t('notices:microsoft.eventNotSaved', { error: msErrorText(err) })
        : t('notices:events.saveFailed', { error: errorText(err) }),
      'error'
    )
    return false
  }
}

/** What's said once an event is saved (and kept to send when back online: `queued`) */
export function savedText(req: SaveRequest, queued: boolean): string {
  const ms = isMsHref(req.calendarHref) || isMsHref(req.existing?.href)
  const invited = req.draft.attendees.length > 0
  if (ms)
    return t(
      req.existing
        ? invited
          ? 'notices:microsoft.savedTold'
          : 'notices:microsoft.saved'
        : invited
          ? 'notices:microsoft.createdInvited'
          : 'notices:microsoft.created'
    )
  return (
    (req.existing
      ? invited
        ? t('notices:events.savedAndTold')
        : t('notices:events.saved')
      : invited
        ? t('notices:events.createdAndInvited')
        : t('notices:events.created')) + (queued ? offlineNote() : '')
  )
}

/**
 * The request with its Talk conversation made and linked in the event (the link as its place, or in its
 * description), when one is asked for; it needs the server. As it's then saved: without asking again
 */
export async function withConversation(accountId: string, req: SaveRequest): Promise<SaveRequest> {
  if (!req.withTalk || req.existing?.talkToken) return { ...req, withTalk: false }
  if (!serverReachable(accountId)) throw new Error(t('notices:events.offlineNoTalk'))
  const made = await createEventConversation(
    accountId,
    req.draft,
    req.talkParticipants ?? [],
    req.talkPassword,
    !!req.passwordInInvite
  )
  let draft = linkConversation(req.draft, made.link)
  if (made.password)
    draft = {
      ...draft,
      description: withInvitePassword(draft.description, made.password, !!req.passwordInInvite)
    }
  return { ...req, draft, withTalk: false, talkPassword: undefined }
}

/** An event saved: kept to send when back online, and where it is now */
export interface Saved {
  queued: boolean
  /** The event's path (a Microsoft event's too), when known */
  href?: string
}

/**
 * Creates or changes an event (a Talk conversation asked for is made first, see withConversation). Throws
 * when it can't; says nothing. A change made offline waits to be sent and shows meanwhile.
 */
export async function writeEvent(accountId: string, req: SaveRequest): Promise<Saved> {
  if (!mayChange(calendarAccess(accountId))) throw new Error(t('notices:calendar.changesOff'))
  if (isMsHref(req.calendarHref) || isMsHref(req.existing?.href))
    return { queued: false, href: await writeMsEvent(accountId, req.calendarHref, req.draft, req.existing) }
  if (req.withTalk) req = await withConversation(accountId, req)
  // A meeting you organized from another of your addresses stays organized from that one
  const was = req.existing?.organizer
  const organizer = was?.isMe && was.email ? { name: was.name, email: was.email } : organizerFor(accountId)
  if (req.draft.attendees.length && !organizer) {
    throw new Error(t('notices:events.noAddressForInvitations'))
  }
  const draft = req.draft
  const uid = req.existing ? undefined : newUid()
  const data: EventSaveData = {
    calendarHref: req.calendarHref,
    draft,
    organizer,
    ...(req.existing
      ? { existing: req.existing }
      : { uid, href: `${req.calendarHref.replace(/\/?$/, '/')}${uid}.ics` })
  }
  const base = req.existing ? await keptEtag(accountId, req.existing.calendarHref, req.existing.href) : null
  const later = await nowOrLater(
    accountId,
    serverReachable(accountId),
    () => sendSave(accountId, data),
    {
      target: `event:${req.existing?.href ?? data.href}`,
      kind: 'event.save',
      op: req.existing ? 'update' : 'create',
      label: req.existing
        ? draft.title
          ? t('notices:events.labelChanged', { title: draft.title })
          : t('notices:events.labelChangedUntitled')
        : draft.title
          ? t('notices:events.labelMade', { title: draft.title })
          : t('notices:events.labelMadeUntitled'),
      data,
      base
    },
    // A change to an event made or changed offline: one new event, or one change to the event as it was
    (earlier, next) => {
      const e = earlier as EventSaveData
      const n = next as EventSaveData
      // What the later change left as stored (made without the stored event at hand) is as the
      // earlier one made it
      const draft = foldDrafts(e.draft, n.draft)
      if (e.existing) return { ...n, draft, existing: e.existing }
      const href = movedHref(e.href ?? '', n.calendarHref)
      return {
        ...e,
        draft,
        organizer: n.organizer,
        calendarHref: n.calendarHref,
        href,
        // Moved to another calendar: where it was is kept, since a try before may have made it there
        ...(href !== e.href ? { earlierHrefs: earlierHrefs(e as SaveData, href) } : {})
      } satisfies SaveData
    }
  )
  if (later) showPendingEvents(accountId)
  const href = req.existing
    ? req.calendarHref !== req.existing.calendarHref
      ? movedHref(req.existing.href, req.calendarHref)
      : req.existing.href
    : data.href
  return { queued: later, href }
}

/** A new event made offline and then moved to another calendar: the paths it had before, in order */
type SaveData = EventSaveData & { earlierHrefs?: string[] }

const earlierHrefs = (e: SaveData, now: string): string[] =>
  [...(e.earlierHrefs ?? []), e.href ?? ''].filter((h, i, all) => h && h !== now && all.indexOf(h) === i)

/**
 * A new event that an earlier try made at one of its earlier paths (its answer lost on the way), before it
 * was moved to another calendar offline: moved there now, so no copy stays behind. Gives whether it was.
 */
async function moveEarlierCopy(accountId: string, data: SaveData): Promise<boolean> {
  for (const href of data.earlierHrefs ?? []) {
    const res = await window.hubbub.calendarObject(accountId, { method: 'GET', href })
    if (res.status === 404) continue
    if (res.status !== 200) throw new Error(t('notices:events.readFailed', { status: res.status }))
    await moveObject(accountId, href, data.calendarHref)
    return true
  }
  return false
}

/** Saves a new event or a change to one on the server */
async function sendSave(accountId: string, data: SaveData): Promise<void> {
  const { draft, organizer, existing } = data
  if (existing) {
    const occurrence = existing.recurrenceId ? existing.start : undefined
    await change(accountId, existing.href, (ics) => updateEventIcs(ics, draft, organizer, occurrence))
    if (data.calendarHref !== existing.calendarHref) {
      const { href } = existing
      await moveObject(accountId, href, data.calendarHref)
      void refreshCalendars(accountId, true).then(() => followMove(href, data.calendarHref))
    }
  } else if (data.uid && data.href) {
    // Made already in the calendar it was in: moved here, and what was changed since goes on it
    if (await moveEarlierCopy(accountId, data)) {
      await change(accountId, data.href, (ics) => updateEventIcs(ics, draft, organizer))
      return
    }
    try {
      await write(accountId, data.href, newEventIcs(draft, data.uid, organizer), null)
    } catch (err) {
      // There already (the path is the event's own): a try before made it, and its answer was lost on the
      // way. What was changed since goes on it
      if (!(err instanceof Conflict)) throw err
      await change(accountId, data.href, (ics) => updateEventIcs(ics, draft, organizer))
    }
  }
}

async function moveObject(accountId: string, href: string, calendarHref: string): Promise<void> {
  const { etag } = await read(accountId, href)
  const res = await window.hubbub.calendarObject(accountId, {
    method: 'MOVE',
    href,
    destination: calendarHref,
    etag
  })
  if (res.status === 412) throw new Error(t('notices:events.alreadyThere'))
  if (res.status === 403) throw new Error(t('notices:events.mayNotMove'))
  if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`)
}

/** Once the calendars have reloaded: the side panel shows the event by its path, which a move changed */
function followMove(href: string, calendarHref: string): void {
  const rhs = useApp.getState().rhs
  if (rhs?.type === 'event' && rhs.eventId.startsWith(`${href}#`)) {
    const moved = `${calendarHref.replace(/\/?$/, '/')}${href.split('/').pop()}`
    setApp({ rhs: { ...rhs, eventId: moved + rhs.eventId.slice(href.length) } })
  }
}

/**
 * Moves an event (the whole series for a repeating one) to another of the user's calendars. It
 * stays the same event: invited people and the organizer aren't told, and answers are kept.
 */
export async function moveEvent(
  accountId: string,
  event: CalendarEvent,
  calendarHref: string
): Promise<boolean> {
  if (!allowed(accountId, 'change')) return false
  if (isMsHref(event.href) || isMsHref(calendarHref)) {
    showToast(t('notices:events.noMoveMicrosoft'), 'error')
    return false
  }
  try {
    const name = useCalendar
      .getState()
      .accounts[accountId]?.calendars?.find((c) => c.href === calendarHref)?.name
    const later = await nowOrLater(
      accountId,
      serverReachable(accountId),
      () => moveObject(accountId, event.href, calendarHref),
      {
        target: `event:${event.href}`,
        kind: 'event.move',
        op: 'move',
        label: name
          ? t('notices:events.labelMovedTo', { title: event.title, name })
          : t('notices:events.labelMoved', { title: event.title }),
        data: { event, calendarHref } satisfies EventMoveData,
        base: await keptEtag(accountId, event.calendarHref, event.href)
      }
    )
    showToast(
      (name ? t('notices:events.movedTo', { name }) : t('notices:events.moved')) +
        (later ? offlineNote() : '')
    )
    if (later) showPendingEvents(accountId)
    else {
      await refreshCalendars(accountId, true)
      followMove(event.href, calendarHref)
    }
    return true
  } catch (err) {
    showToast(t('notices:events.moveFailed', { error: errorText(err) }), 'error')
    return false
  }
}

/**
 * Deletes an event, or one occurrence of a repeating event; throws when it can't, says nothing. Offline
 * it waits to be sent (`queued`), and the calendar shows it gone meanwhile.
 */
export async function removeEvent(
  accountId: string,
  event: CalendarEvent,
  onlyThis: boolean,
  /**
   * Someone else's meeting: whether its organizer is told you declined, where that would happen (see
   * removalTells); false removes it without a word to them
   */
  tell = true
): Promise<{ queued: boolean }> {
  if (!mayChange(calendarAccess(accountId))) throw new Error(t('notices:calendar.changesOff'))
  if (isMsHref(event.href)) {
    await removeMsEvent(accountId, event, onlyThis, tell)
    return { queued: false }
  }
  const data: EventDeleteData = { event, onlyThis, ...(tell ? {} : { tell }) }
  const later = await nowOrLater(accountId, serverReachable(accountId), () => sendDelete(accountId, data), {
    target: `event:${event.href}`,
    kind: 'event.delete',
    // One occurrence taken out is a change to the series
    op: onlyThis && event.recurrenceId ? 'update' : 'delete',
    label: t('notices:events.labelDeleted', { title: event.title }),
    data,
    base: await keptEtag(accountId, event.calendarHref, event.href)
  })
  if (later) showPendingEvents(accountId)
  return { queued: later }
}

async function sendDelete(accountId: string, data: EventDeleteData): Promise<void> {
  const { event, onlyThis } = data
  // Nextcloud tells the organizer of someone else's meeting that you declined, unless asked not to
  const noReply = data.tell === false
  if (onlyThis && event.recurrenceId) {
    const recurrenceId = event.recurrenceId
    // Someone else's meeting keeps its organizer's version: only the organizer counts it up
    const mine = !event.organizer || event.organizer.isMe
    await change(accountId, event.href, (ics) => excludeOccurrenceIcs(ics, recurrenceId, mine), noReply)
  } else {
    const { ics, etag } = await read(accountId, event.href)
    const remove = () =>
      window.hubbub.calendarObject(accountId, {
        method: 'DELETE',
        href: event.href,
        etag,
        ...(noReply ? { noReply } : {})
      })
    let res = await remove()
    // The trash bin has a deleted event of the same name: that older copy goes, then this one is deleted
    if (isTrashConflict(res.status, res.body) && (await purgeTrashedCopy(accountId, event)))
      res = await remove()
    if (res.status === 412) throw new Error(t('notices:events.changedElsewhere'))
    if (res.status < 200 || res.status >= 300) throw new Error(davFailure(res.status, res.body))
    // Settings › Calendar › Deleted events: not kept in the trash bin
    if (usePrefs.getState().deletedEvents === 'forGood' && !(await purgeDeleted(accountId, event, ics)))
      showToast(t('notices:events.keptInTrash', { title: event.title }), 'error')
  }
}

/**
 * Takes an event just deleted out of Nextcloud's calendar trash bin, for good: the deleted event there with
 * its UID, from the same calendar of the user's own, and exactly what was deleted (or the only one with its
 * UID from there). Nextcloud has no way to delete an event without the trash bin (its
 * X-NC-CalDAV-No-Trashbin header is only for whole calendars), so it's two steps. Whether it went.
 */
async function purgeDeleted(accountId: string, event: CalendarEvent, ics: string): Promise<boolean> {
  const calendar = useCalendar
    .getState()
    .accounts[accountId]?.calendars?.find((c) => c.href === event.calendarHref)
  if (!calendar || calendar.sharedBy || !event.uid) return false
  const xml = await window.hubbub.calendarTrashed(accountId, event.uid).catch(() => '')
  // Without a trash bin (before Nextcloud 22, or it's off) the delete was for good already
  if (!xml) return true
  const found = trashedWithUid(xml, event.uid, calendarUriOf(event.calendarHref))
  const same = found.filter((f) => sameText(f.ics, ics))
  const it = same.length === 1 ? same[0] : found.length === 1 ? found[0] : undefined
  if (!it) return false
  const res = await window.hubbub.calendarObject(accountId, { method: 'DELETE', href: it.href })
  return (res.status >= 200 && res.status < 300) || res.status === 404
}

const sameText = (a: string, b: string): boolean =>
  a.replace(/\r\n?/g, '\n').trim() === b.replace(/\r\n?/g, '\n').trim()

/**
 * Deletes for good the copy of an event that's in Nextcloud's calendar trash bin under the name the event
 * would get there, so the event itself can be deleted (see lib/caldav-trash.ts). Only in the user's own
 * calendar, and only when the trash bin has exactly one deleted event with its UID from that calendar:
 * an older deleted version of the same event. Whether it went.
 */
async function purgeTrashedCopy(accountId: string, event: CalendarEvent): Promise<boolean> {
  const calendar = useCalendar
    .getState()
    .accounts[accountId]?.calendars?.find((c) => c.href === event.calendarHref)
  if (!calendar || calendar.sharedBy || !event.uid) return false
  const xml = await window.hubbub.calendarTrashed(accountId, event.uid).catch(() => '')
  const found = trashedWithUid(xml, event.uid, calendarUriOf(event.calendarHref))
  if (found.length !== 1) return false
  const res = await window.hubbub.calendarObject(accountId, { method: 'DELETE', href: found[0].href })
  return (res.status >= 200 && res.status < 300) || res.status === 404
}

/**
 * Sends a calendar change made offline. A change to an event changed elsewhere meanwhile (or deleted)
 * isn't made: that would undo the other change. A new event is made, and an event deleted elsewhere
 * already is fine.
 */
async function replayEvent(accountId: string, c: PendingChange): Promise<ReplayOutcome> {
  const target =
    c.kind === 'event.save'
      ? (c.data as EventSaveData).existing
      : (c.data as EventDeleteData | EventMoveData | EventAnswerData).event
  if (target && c.kind !== 'event.answer') {
    const now = await window.hubbub.calendarObject(accountId, { method: 'GET', href: target.href })
    if (now.status === 404)
      return c.kind === 'event.delete' ? 'gone' : { conflict: t('notices:events.deletedElsewhere') }
    if (now.status !== 200) {
      // Not read for now (busy, maintenance): the change is kept and tried again
      const refused = refusedOrRetry(
        now.status,
        t('notices:events.readFailed', { status: now.status }),
        now.retryAfter?.toString()
      )
      return refused ?? { failed: t('notices:events.readFailed', { status: now.status }) }
    }
    if (c.base && now.etag && c.base !== now.etag)
      return { conflict: t('notices:events.changedWhileOffline') }
  }
  try {
    if (c.kind === 'event.save') await sendSave(accountId, c.data as EventSaveData)
    else if (c.kind === 'event.delete') await sendDelete(accountId, c.data as EventDeleteData)
    else if (c.kind === 'event.move') {
      const data = c.data as EventMoveData
      await moveObject(accountId, data.event.href, data.calendarHref)
    } else if (c.kind === 'event.answer') await sendAnswer(accountId, c.data as EventAnswerData)
    else return { failed: t('notices:events.cantSend') }
  } catch (err) {
    if (shouldRetry(err)) throw err
    if (err instanceof Conflict) return { conflict: err.message }
    return { failed: errorText(err) }
  }
  clearTimeout(refreshTimer)
  refreshTimer = setTimeout(() => void refreshCalendars(accountId, true), 1500)
  return 'done'
}

let refreshTimer: ReturnType<typeof setTimeout> | undefined

registerReplay('event', replayEvent)

/** Invites more people to a meeting you organize; Nextcloud sends them the invitation */
export async function inviteMore(
  accountId: string,
  event: CalendarEvent,
  invitees: Invitee[]
): Promise<void> {
  if (!allowed(accountId, 'change')) throw new Error(t('notices:events.mayNotChangeCalendars'))
  await change(accountId, event.href, (ics) => inviteMoreIcs(ics, invitees))
  void refreshCalendars(accountId, true)
}

/** A user's address for invitations, as their calendar knows it */
export async function inviteeFor(accountId: string, userId: string, name: string): Promise<Invitee | null> {
  const addresses = await window.hubbub.calendarAddresses(accountId, userId).catch(() => [])
  const email = addresses[0]?.replace(/^mailto:/i, '')
  return email ? { name, email } : null
}

/**
 * A Talk conversation for the event, like Nextcloud Calendar's "Add Talk conversation": an event
 * conversation (listed under Meetings) with the invited people of this server in it.
 */
async function createEventConversation(
  accountId: string,
  draft: EventDraft,
  userIds: string[],
  password?: string,
  invite = false
): Promise<{ link: string; password?: string }> {
  const a = account(accountId)
  const api = talk(accountId)
  const body = {
    roomName: (draft.title || t('notices:events.defaultRoomName')).slice(0, 255),
    objectType: 'event',
    objectId: `${Math.floor(draft.start / 1000)}#${Math.floor(draft.end / 1000)}`
  }
  let token: string
  let set = password
  if (password) {
    // Guests join by the link with the password; a password the server refuses stops it all here
    const made = await createWithPassword(accountId, body, password, invite).catch((err: unknown) => {
      throw new Error(t('notices:events.passwordRefused', { error: errorText(err) }))
    })
    token = made.token
    if (made.refused) {
      set = undefined
      showToast(t('notices:events.passwordRefusedInvitedOnly', { reason: made.refused }), 'error')
    }
  } else token = (await api.createRoom({ roomType: RoomType.Group, ...body })).token
  for (const id of userIds) await api.addParticipant(token, id).catch(() => undefined)
  return { link: `${a.info.serverUrl.replace(/\/+$/, '')}/index.php/call/${token}`, password: set }
}

/** The conversation's link as the place, or added to the description when there is a place already */
function linkConversation(draft: EventDraft, link: string): EventDraft {
  if (!draft.location.trim()) return { ...draft, location: link }
  const description = draft.description.trim()
  return { ...draft, description: `${description ? `${description}\n\n` : ''}Talk conversation: ${link}` }
}

/**
 * Names the user's meeting notes for an occurrence on the event, so other computers find them too.
 * Quietly does nothing where the event can't be changed (a read-only calendar, or Hubbub may not change
 * events): the notes are found by their title there.
 */
export async function linkMeetingNote(
  accountId: string,
  event: CalendarEvent,
  noteId: number,
  writable: boolean
): Promise<boolean> {
  const user = useApp.getState().accounts[accountId]?.user?.id
  if (!user || !writable || !mayChange(calendarAccess(accountId))) return false
  try {
    await change(accountId, event.href, (ics) =>
      setNoteLinkIcs(ics, { user, occurrence: occurrenceOf(event), noteId })
    )
    void refreshCalendars(accountId, true)
    return true
  } catch {
    return false
  }
}

/**
 * Says the meeting's new password (or that guests ask for it, or nothing once it's removed) in the
 * invitation of a meeting you organize, and Nextcloud sends the update to everyone invited. Resolves
 * with false when it couldn't (a toast says why).
 */
export async function updateInvitationPassword(
  accountId: string,
  event: CalendarEvent,
  password: string | null,
  include: boolean
): Promise<boolean> {
  if (!allowed(accountId, 'change')) return false
  try {
    if (!serverReachable(accountId)) throw new Error(t('notices:events.offline'))
    await change(accountId, event.href, (ics) =>
      editDescriptionIcs(ics, (d) => withInvitePassword(d, password, include))
    )
    showToast(
      event.attendees.some((a) => !a.isMe)
        ? t('notices:events.invitationUpdatedAndTold')
        : t('notices:events.invitationUpdated')
    )
    void refreshCalendars(accountId, true)
    return true
  } catch (err) {
    showToast(t('notices:events.invitationUpdateFailed', { error: errorText(err) }), 'error')
    return false
  }
}
