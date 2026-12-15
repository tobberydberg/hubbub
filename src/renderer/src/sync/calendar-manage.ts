import { create } from 'zustand'
import { t } from '@renderer/i18n'
import type { CalendarInfo, CalendarShare } from '@renderer/lib/caldav'
import { parsePendingShares, type PendingCalendarShare } from '@renderer/lib/caldav-shares'
import { showToast } from '@renderer/store/app'
import { updateCalendars, useCalendar } from '@renderer/store/calendar'
import { usePrefs } from '@renderer/store/prefs'
import { allowed, calendarOn } from './calendar-access'
import { loadCalendarList, refreshCalendars } from './calendar'
import { forgetFocusChoices } from './focus-calendars'
import { serverReachable } from './offline'

// Your own calendars, as Nextcloud Calendar keeps them: making one, renaming, deleting, sharing it with
// people, groups and teams (to view or to edit), and a public link to it. And the calendars others share
// with you: their color for you alone, leaving one, and accepting or declining one shared from another
// Nextcloud server (the only shares Nextcloud asks about; see lib/caldav-shares.ts).

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** Runs a change to the calendars on the server, then shows the calendar list as it is now */
async function change(accountId: string, failed: string, fn: () => Promise<unknown>): Promise<boolean> {
  if (!allowed(accountId, 'change')) return false
  if (!serverReachable(accountId)) {
    showToast(t('calendar:calendar.toast.offline'), 'error')
    return false
  }
  try {
    await fn()
    return true
  } catch (err) {
    showToast(`${failed} ${errorText(err)}`, 'error')
    return false
  } finally {
    await loadCalendarList(accountId)
  }
}

/** Makes a calendar for events; its path, or null when that failed (a toast says why) */
export async function createCalendar(accountId: string, name: string, color: string): Promise<string | null> {
  let href: string | null = null
  const ok = await change(accountId, t('calendar:calendar.toast.createFailed', { name }), async () => {
    href = await window.hubbub.makeCalendar(accountId, name.trim(), color)
  })
  if (ok) showToast(t('calendar:calendar.toast.created', { name: name.trim() }))
  return ok ? href : null
}

export const renameCalendar = (accountId: string, calendar: CalendarInfo, name: string): Promise<boolean> =>
  change(accountId, t('calendar:calendar.toast.renameFailed'), () =>
    window.hubbub.renameCalendar(accountId, calendar.href, name.trim())
  )

/**
 * Forgets what Hubbub kept about a calendar that's gone: shown or hidden, new events going into it, and
 * whether it turns on focus time
 */
function forget(accountId: string, href: string): void {
  forgetFocusChoices(accountId, (h) => h === href)
  const prefs = usePrefs.getState()
  const hidden = prefs.hiddenCalendars[accountId]
  const defaults = { ...prefs.defaultCalendars }
  if (defaults[accountId] === href) delete defaults[accountId]
  prefs.set({
    defaultCalendars: defaults,
    ...(hidden?.includes(href)
      ? { hiddenCalendars: { ...prefs.hiddenCalendars, [accountId]: hidden.filter((h) => h !== href) } }
      : {})
  })
  updateCalendars(accountId, (a) => {
    for (const set of [a.view, a.upcoming, a.invitations]) if (set) delete set.byCalendar[href]
  })
}

/**
 * Deletes one of your calendars with all its events (into Nextcloud's trash bin, where it can be restored
 * for a while), or leaves one shared with you: then it's gone for you alone, and its owner keeps it
 */
export async function deleteCalendar(accountId: string, calendar: CalendarInfo): Promise<boolean> {
  const ok = await change(
    accountId,
    calendar.sharedBy ? t('calendar:calendar.toast.leaveFailed') : t('calendar:calendar.toast.deleteFailed'),
    () => window.hubbub.deleteCalendar(accountId, calendar.href)
  )
  if (!ok) return false
  forget(accountId, calendar.href)
  showToast(
    calendar.sharedBy
      ? t('calendar:calendar.toast.left', { name: calendar.name, owner: calendar.sharedBy })
      : t('calendar:calendar.toast.deleted', { name: calendar.name })
  )
  return true
}

/** Shares your calendar with a person, group or team (by principal); to view only unless `readOnly` is false */
export const shareCalendar = (
  accountId: string,
  calendar: CalendarInfo,
  principal: string,
  name: string,
  readOnly = true
): Promise<boolean> =>
  change(accountId, t('calendar:calendar.toast.shareFailed', { name: calendar.name, person: name }), () =>
    window.hubbub.shareCalendar(accountId, calendar.href, { set: [{ principal, readOnly }] })
  )

/** Lets someone your calendar is shared with edit its events, or only see them */
export const setCalendarShareAccess = (
  accountId: string,
  calendar: CalendarInfo,
  share: CalendarShare,
  readOnly: boolean
): Promise<boolean> =>
  change(accountId, t('calendar:calendar.toast.accessFailed'), () =>
    window.hubbub.shareCalendar(accountId, calendar.href, { set: [{ principal: share.principal, readOnly }] })
  )

export const unshareCalendar = (
  accountId: string,
  calendar: CalendarInfo,
  share: CalendarShare
): Promise<boolean> =>
  change(accountId, t('calendar:calendar.toast.unshareFailed', { name: share.name }), () =>
    window.hubbub.shareCalendar(accountId, calendar.href, { remove: [share.principal] })
  )

/** Publishes your calendar by a link anyone can see it with (not change it), or takes the link away */
export const publishCalendar = (
  accountId: string,
  calendar: CalendarInfo,
  publish: boolean
): Promise<boolean> =>
  change(
    accountId,
    publish ? t('calendar:calendar.toast.linkFailed') : t('calendar:calendar.toast.unlinkFailed'),
    () => window.hubbub.publishCalendar(accountId, calendar.href, publish)
  )

/** A calendar shared with you shows its owner's color again, instead of the one you chose */
export async function restoreOwnerColor(accountId: string, calendar: CalendarInfo): Promise<boolean> {
  return change(accountId, t('calendar:calendar.toast.colorFailed'), () =>
    window.hubbub.setCalendarColor(accountId, calendar.href, '')
  )
}

/** The calendar as now listed, by path */
export const calendarByHref = (accountId: string, href: string): CalendarInfo | undefined =>
  useCalendar.getState().accounts[accountId]?.calendars?.find((c) => c.href === href)

// Shares from other servers, waiting for an answer

interface PendingState {
  /** Per server: the shares waiting, and when they were last asked for */
  byAccount: Record<string, { list: PendingCalendarShare[]; at: number; unsupported?: boolean }>
}

export const usePendingShares = create<PendingState>(() => ({ byAccount: {} }))

const PENDING = '/ocs/v2.php/apps/dav/api/v1/federated_calendars/pending'
/** Asked for again at most this often (they're rare; Nextcloud also notifies about them) */
const PENDING_EVERY = 5 * 60_000

const setPending = (accountId: string, next: PendingState['byAccount'][string]): void =>
  usePendingShares.setState((s) => ({ byAccount: { ...s.byAccount, [accountId]: next } }))

/** Asks the server which calendars from other servers wait for an answer (once in a while, or `force`) */
export async function loadPendingShares(accountId: string, force = false): Promise<void> {
  const known = usePendingShares.getState().byAccount[accountId]
  if (!calendarOn(accountId) || known?.unsupported) return
  if (!force && known && Date.now() - known.at < PENDING_EVERY) return
  if (!serverReachable(accountId)) return
  try {
    const res = await window.hubbub.ocs<unknown>({ accountId, method: 'GET', path: PENDING })
    // Before Nextcloud 32 there's no calendar federation: nothing to ask about there
    if (res.status === 404) return setPending(accountId, { list: [], at: Date.now(), unsupported: true })
    if (!res.ok) return
    setPending(accountId, { list: parsePendingShares(res.data), at: Date.now() })
  } catch {
    // Asked again later
  }
}

/** Accepts or declines a calendar shared from another server */
export async function answerPendingShare(
  accountId: string,
  share: PendingCalendarShare,
  accept: boolean
): Promise<boolean> {
  if (!allowed(accountId, 'change')) return false
  try {
    const res = await window.hubbub.ocs({
      accountId,
      method: accept ? 'POST' : 'DELETE',
      path: `${PENDING}/${share.id}`
    })
    // Answered elsewhere meanwhile (in Nextcloud's notification): it's gone either way
    if (!res.ok && res.status !== 404) throw new Error(res.error || `HTTP ${res.status}`)
    showToast(
      accept
        ? t('calendar:calendar.toast.accepted', { name: share.name, owner: share.ownerName })
        : t('calendar:calendar.toast.declined', { name: share.name })
    )
    return true
  } catch (err) {
    showToast(`${t('calendar:calendar.toast.answerFailed')} ${errorText(err)}`, 'error')
    return false
  } finally {
    await loadPendingShares(accountId, true)
    if (accept) void refreshCalendars(accountId, true)
  }
}
