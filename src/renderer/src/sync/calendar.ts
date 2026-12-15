import { t } from '@renderer/i18n'
import { serverHasTalk } from '@renderer/lib/server-parts'
import { loadMsRanges, msEventsIn, refreshMsCalendars } from './ms-calendar'
import {
  parseCalendarList,
  parseEvents,
  utcStamp,
  type CalendarEvent,
  type CalendarInfo
} from '@renderer/lib/caldav'
import { addDays, startOfDay, viewRange } from '@renderer/lib/calendar-time'
import { placeRhsIn, setApp, showToast, useApp } from '@renderer/store/app'
import { emptyCalendars, updateCalendars, useCalendar, type EventSet } from '@renderer/store/calendar'
import { usePrefs, type CalendarAccess } from '@renderer/store/prefs'
import { calendarOn } from './calendar-access'
import { requestCall } from '@renderer/calls/call'
import { talk } from '@renderer/api/talk'
import { openRoom } from './actions'
import { busySourceOf } from '@renderer/lib/busy'
import { externalEventsIn, isExternal, knownSource } from './external'
import { knownMsBusy } from './ms-busy'
import { reopenByLink } from './visited'
import { isConnectionError } from '@renderer/lib/connection'
import { withPendingEvents } from '@renderer/lib/calendar-offline'
import { calendarListXml, keepCalendarsAhead, keptEvents, pendingEvents } from './calendar-offline'
import { showingCached, useOffline } from './offline'
import { withMovedUnanswered } from './moved-meetings'
import { paced } from './pace'
import { forgetFocusChoices } from './focus-calendars'
import { isMsHref } from '@renderer/lib/graph-map'

// Keeps each server's calendars and events current: the calendar list (cheap) every 30 seconds (every 5
// minutes while the window is hidden or the computer isn't used), and events again only for calendars
// whose change tag moved, so edits in Nextcloud Calendar or on a phone show up within half a minute. The
// next day's events are kept for the next-meeting strip.

const POLL = 30_000
const UPCOMING_HOURS = 24

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

const addresses = new Map<string, string[]>()
const mailAliases = new Map<string, string[]>()

/**
 * Your email addresses: the main one, the additional ones from your Nextcloud personal settings, and
 * your aliases in Nextcloud Mail. Invitations to these are yours, and so are meetings organized from
 * them.
 */
export function myAddresses(accountId: string): string[] {
  return [...new Set([...calendarAddresses(accountId), ...(mailAliases.get(accountId) ?? [])])]
}

/**
 * The addresses your calendar knows as yours (the main one and your Nextcloud account's additional
 * ones). Nextcloud emails your answers and your meeting changes only from these: a Nextcloud Mail
 * alias has to be added to your account for that.
 */
export function calendarAddresses(accountId: string): string[] {
  const email = useApp.getState().accounts[accountId]?.user?.email
  const known = addresses.get(accountId) ?? []
  return [...new Set([...(email ? [email.toLowerCase()] : []), ...known])]
}

/** Your Nextcloud Mail aliases that your calendar doesn't know */
export function mailOnlyAddresses(accountId: string): string[] {
  const known = calendarAddresses(accountId)
  return (mailAliases.get(accountId) ?? []).filter((a) => !known.includes(a))
}

/** Loads your addresses (once per server and session, again after a failure) */
async function loadMyAddresses(accountId: string): Promise<void> {
  if (addresses.has(accountId)) return
  const userId = useApp.getState().accounts[accountId]?.info.userId
  if (!userId) return
  const [calendar, mail] = await Promise.all([
    window.hubbub.calendarAddresses(accountId, userId).catch(() => null),
    loadMailAliases(accountId)
  ])
  mailAliases.set(accountId, mail)
  // Without them the main address is enough for now
  if (calendar)
    addresses.set(
      accountId,
      calendar.map((a) => a.replace(/^mailto:/i, '').toLowerCase()).filter((a) => a.includes('@'))
    )
}

/** Your own Nextcloud Mail accounts' addresses and aliases (not mailboxes delegated to you) */
async function loadMailAliases(accountId: string): Promise<string[]> {
  try {
    const accounts = await talk(accountId).mailAccounts()
    return accounts
      .filter((a) => !a.isDelegated)
      .flatMap((a) => [a.emailAddress, ...(a.aliases ?? []).map((x) => x.alias)])
      .filter((a): a is string => !!a && a.includes('@'))
      .map((a) => a.trim().toLowerCase())
  } catch {
    // No Nextcloud Mail on this server
    return []
  }
}

/**
 * Adds an address to your Nextcloud account, then reloads the calendar with it as yours. Nextcloud
 * may want your password confirmed first (needsPassword): then call again with it.
 */
export async function addMyAddress(
  accountId: string,
  email: string,
  password?: string
): Promise<{ ok: boolean; needsPassword?: boolean; error?: string }> {
  const address = email.trim().toLowerCase()
  const added = (already = false): { ok: true } => {
    // The calendars reload in the background: on a big calendar that takes a while
    void refreshCalendars(accountId, true)
    showToast(t(already ? 'notices:calendar.addressAlready' : 'notices:calendar.addressAdded', { address }))
    return { ok: true }
  }
  // Added in Nextcloud's settings meanwhile: nothing to do
  if ((await reloadCalendarAddresses(accountId)).includes(address)) return added(true)
  let res: { ok: boolean; needsPassword?: boolean; error?: string }
  try {
    res = await window.hubbub.accounts.addEmail(accountId, address, password)
  } catch (err) {
    return { ok: false, error: errorText(err) }
  }
  if (res.ok) {
    await reloadCalendarAddresses(accountId)
    return added()
  }
  if (res.needsPassword) return res
  // Nextcloud refuses an address the account already has, or one another account uses, without
  // saying which
  if ((await reloadCalendarAddresses(accountId)).includes(address)) return added(true)
  return /^HTTP 400$/.test(res.error ?? '') ? { ok: false, error: t('notices:calendar.addressRefused') } : res
}

async function reloadCalendarAddresses(accountId: string): Promise<string[]> {
  addresses.delete(accountId)
  await loadMyAddresses(accountId)
  return calendarAddresses(accountId)
}

/** Your addresses, reloaded */
export async function reloadMyAddresses(accountId: string): Promise<string[]> {
  addresses.delete(accountId)
  await loadMyAddresses(accountId)
  return myAddresses(accountId)
}

function context(accountId: string, calendarHref: string): Parameters<typeof parseEvents>[1] {
  const account = useApp.getState().accounts[accountId]
  return {
    calendarHref,
    serverUrl: account?.info.serverUrl ?? '',
    myEmails: myAddresses(accountId),
    talk: serverHasTalk(account)
  }
}

type SetName = 'view' | 'upcoming' | 'invitations'

export async function fetchEvents(
  accountId: string,
  calendar: CalendarInfo,
  start: number,
  end: number,
  /** Only meetings (events with people invited) */
  meetings = false
): Promise<CalendarEvent[]> {
  let events: CalendarEvent[]
  let cached = false
  try {
    const xml = await window.hubbub.calendarEvents(
      accountId,
      calendar.href,
      utcStamp(start),
      utcStamp(end),
      meetings
    )
    events = parseEvents(xml, context(accountId, calendar.href))
  } catch (err) {
    // Offline: the events as kept on this computer
    const kept = isConnectionError(err) ? await keptEvents(accountId, calendar.href) : null
    if (!kept) throw err
    showingCached(accountId, 'calendar', true)
    cached = true
    events = parseEvents(kept.xml, context(accountId, calendar.href)).filter(
      (e) => e.end > start && e.start < end && (!meetings || e.attendees.length > 0)
    )
  }
  // Meetings moved by someone else wait for the user's answer again (not noticed in what's kept, which
  // may be older than what was seen)
  if (meetings && !cached)
    events = withMovedUnanswered(accountId, calendar, events, start, end, myAddresses(accountId))
  // With the changes made offline that wait to be sent
  const pending = pendingEvents(accountId)
  if (pending.length) events = withPendingEvents(events, calendar.href, pending, start, end)
  return events.filter((e) => {
    if (e.status === 'CANCELLED') return false
    // Busy time Hubbub copied from a calendar from elsewhere or a Microsoft calendar: that calendar's own
    // event shows instead
    const busy = busySourceOf(e.uid)
    return !busy || !(knownSource(busy) || knownMsBusy(accountId, busy))
  })
}

/** The events shown, with the changes waiting to be sent (just made offline) */
export function showPendingEvents(accountId: string): void {
  const pending = pendingEvents(accountId)
  updateCalendars(accountId, (a) => {
    for (const which of ['view', 'upcoming', 'invitations'] as const) {
      const set = a[which]
      if (!set) continue
      for (const c of a.calendars ?? []) {
        const list = withPendingEvents(set.byCalendar[c.href] ?? [], c.href, pending, set.start, set.end)
        set.byCalendar[c.href] =
          which === 'invitations' ? list.filter((e) => e.myAnswer === 'NEEDS-ACTION') : list
      }
    }
  })
}

/** Fetches a range for the given calendars (all when omitted), keeping the others as they are. */
async function fill(
  accountId: string,
  which: SetName,
  start: number,
  end: number,
  only?: CalendarInfo[]
): Promise<void> {
  const calendars = (only ?? useCalendar.getState().accounts[accountId]?.calendars ?? []).filter(
    // Subscriptions hold no invitations
    (c) => which !== 'invitations' || !c.subscription
  )
  const results = await Promise.all(
    calendars.map(async (c) => {
      try {
        return [c, await fetchEvents(accountId, c, start, end, which === 'invitations')] as const
      } catch {
        return [c, null] as const
      }
    })
  )
  updateCalendars(accountId, (a) => {
    const prev = a[which]
    const set: EventSet =
      prev && prev.start === start && prev.end === end && only
        ? prev
        : { start, end, byCalendar: {}, ctags: {} }
    for (const [c, events] of results) {
      if (!events) continue
      set.byCalendar[c.href] =
        which === 'invitations' ? events.filter((e) => e.myAnswer === 'NEEDS-ACTION') : events
      set.ctags[c.href] = c.ctag
    }
    if (which !== 'invitations') Object.assign(set.byCalendar, externalEventsIn(accountId, start, end))
    // Microsoft accounts' events, as read (a range not read yet comes when it is)
    for (const [href, list] of Object.entries(msEventsIn(accountId, start, end)))
      set.byCalendar[href] =
        which === 'invitations' ? list.filter((e) => e.myAnswer === 'NEEDS-ACTION') : list
    a[which] = set
  })
}

const colorWrites = new Map<string, { timer: ReturnType<typeof setTimeout>; before: string }>()

/**
 * Changes a calendar's color in Nextcloud. It shows at once; Nextcloud gets it when the user has
 * stopped picking (the system color picker reports every step), and it's put back if Nextcloud refuses.
 */
export function setCalendarColor(accountId: string, href: string, color: string): void {
  const key = `${accountId} ${href}`
  const pending = colorWrites.get(key)
  const before =
    pending?.before ??
    useCalendar.getState().accounts[accountId]?.calendars?.find((c) => c.href === href)?.color
  const paint = (value: string): void =>
    updateCalendars(accountId, (a) => {
      const c = a.calendars?.find((x) => x.href === href)
      if (c) c.color = value
    })
  if (pending) clearTimeout(pending.timer)
  paint(color)
  if (!before) return
  const timer = setTimeout(() => {
    colorWrites.delete(key)
    window.hubbub.setCalendarColor(accountId, href, color).catch((err: unknown) => {
      paint(before)
      showToast(t('notices:calendar.colorFailed', { error: errorText(err) }), 'error')
    })
  }, 600)
  colorWrites.set(key, { timer, before })
}

/** Reloads the calendar list; returns it, or null if that failed. */
export async function loadCalendarList(accountId: string): Promise<CalendarInfo[] | null> {
  const account = useApp.getState().accounts[accountId]
  if (!account) return null
  try {
    const calendars = parseCalendarList(await calendarListXml(accountId, 'calendar'), account.info.userId)
    updateCalendars(accountId, (a) => {
      a.calendars = calendars
      a.error = undefined
    })
    // Whether a calendar that's gone turns on focus time is forgotten (calendars from elsewhere and
    // Microsoft's are listed apart)
    forgetFocusChoices(
      accountId,
      (href) => !isExternal(href) && !isMsHref(href) && !calendars.some((c) => c.href === href)
    )
    return calendars
  } catch (err) {
    updateCalendars(accountId, (a) => void (a.error = errorText(err)))
    return null
  }
}

const upcomingRange = (): [number, number] => {
  const now = Date.now()
  // Whole quarter hours, so the range stays the same between polls
  const start = now - (now % 900_000) - 3_600_000
  return [start, start + UPCOMING_HOURS * 3_600_000]
}

const INVITATION_DAYS = 90

const invitationRange = (): [number, number] => {
  const today = startOfDay(Date.now())
  return [today, addDays(today, INVITATION_DAYS)]
}

/**
 * Invitations the user hasn't answered, from today on: each event once (its next occurrence),
 * whichever calendar it is in, even a hidden one, since they wait for an answer.
 */
export function openInvitations(accountId: string): CalendarEvent[] {
  const set = useCalendar.getState().accounts[accountId]?.invitations
  if (!set || !calendarOn(accountId)) return []
  const now = Date.now()
  const seen = new Set<string>()
  return Object.entries(set.byCalendar)
    .filter(([href]) => remindsOf(accountId, href))
    .flatMap(([, events]) => events)
    .filter((e) => e.myAnswer === 'NEEDS-ACTION' && e.end > now)
    .sort((a, b) => a.start - b.start)
    .filter((e) => (seen.has(e.uid) ? false : (seen.add(e.uid), true)))
}

/** Brings one server's calendars up to date for the date and view on screen. */
export async function refreshCalendars(accountId: string, force = false): Promise<void> {
  if (!calendarOn(accountId)) return
  await loadMyAddresses(accountId)
  const calendars = await loadCalendarList(accountId)
  if (!calendars) return
  const state = useCalendar.getState()
  const a = state.accounts[accountId]
  const showing = calendarShown(accountId)

  const sets: [SetName, number, number][] = [
    ['upcoming', ...upcomingRange()],
    ['invitations', ...invitationRange()]
  ]
  if (showing) {
    const { start, end } = viewRange(usePrefs.getState().calendarView, state.date)
    sets.push(['view', start, end])
  }
  await Promise.all(
    sets.map(([which, start, end]) => {
      const set = a?.[which]
      const sameRange = set && set.start === start && set.end === end
      if (force || !sameRange) return fill(accountId, which, start, end)
      // A calendar without a change tag (one shared from another server) is read again each time
      const changed = calendars.filter((c) => !c.ctag || set.ctags[c.href] !== c.ctag)
      return changed.length ? fill(accountId, which, start, end, changed) : undefined
    })
  )
  void refreshMsCalendars(accountId)
  // Kept on this computer, to read offline (after what's on screen)
  if (!useOffline.getState().cached[accountId]?.includes('calendar'))
    void keepCalendarsAhead(accountId, calendars)
}

/** Whether this server's calendar is on screen */
export function calendarShown(accountId: string): boolean {
  const s = useApp.getState()
  return s.activeAccountId === accountId && s.accounts[accountId]?.view === 'calendar'
}

/** Shows a server's calendar, or its chat again. */
export function showCalendar(accountId: string, on: boolean): void {
  if (on && !calendarOn(accountId)) on = false
  setApp((s) => {
    const a = s.accounts[accountId]
    if (!a) return
    s.activeAccountId = accountId
    a.view = on ? 'calendar' : 'room'
    // The event panel belongs to the calendar, the rest to the chat (put away for later)
    placeRhsIn(s)
    if (s.rhs && (on || s.rhs.type === 'event')) s.rhs = null
  })
  // The calendar comes back as the calendar, not a meeting hub left open
  updateCalendars(accountId, (c) => void (c.hub = null))
  if (on) void loadView(accountId)
}

/** Loads the range on screen, after the date or view changed. */
export async function loadView(accountId: string): Promise<void> {
  if (!calendarOn(accountId)) return
  updateCalendars(accountId, (a) => void (a.loading = true))
  // Microsoft accounts' calendars, apart from Nextcloud's
  void (useCalendar.getState().accounts[accountId]?.microsoft
    ? loadMsRanges(accountId)
    : refreshMsCalendars(accountId))
  try {
    if (!useCalendar.getState().accounts[accountId]?.calendars) await loadCalendarList(accountId)
    const { start, end } = viewRange(usePrefs.getState().calendarView, useCalendar.getState().date)
    await fill(accountId, 'view', start, end)
    void loadMsRanges(accountId)
  } finally {
    updateCalendars(accountId, (a) => void (a.loading = false))
  }
}

export function setCalendarDate(accountId: string, date: number): void {
  useCalendar.setState({ date })
  void loadView(accountId)
}

let timer: ReturnType<typeof setInterval> | null = null

/** Starts keeping every server's calendars current (once). */
export function startCalendarSync(): void {
  if (timer) return
  const tick = (): void => {
    const s = useApp.getState()
    for (const [id, account] of Object.entries(s.accounts)) {
      // Started offline: the calendars as kept on this computer
      if (account.status === 'online' || !useCalendar.getState().accounts[id]?.calendars)
        void refreshCalendars(id)
    }
  }
  timer = setInterval(paced(tick), POLL)
  setTimeout(tick, 3_000)
  // Coming back to the app: check right away, with your addresses again (one may have been added in
  // Nextcloud's settings meanwhile)
  window.addEventListener('focus', () => {
    addresses.clear()
    tick()
  })
}

/** Whether a calendar is someone else's, shared with the user (a Nextcloud share, or a Microsoft calendar of another owner) */
export function sharedWithMe(accountId: string, href: string): boolean {
  const a = useCalendar.getState().accounts[accountId]
  const c = [...(a?.calendars ?? []), ...(a?.microsoft ?? [])].find((x) => x.href === href)
  return !!c?.sharedBy
}

/**
 * Whether a calendar's events remind the user and count in Today, Follow up, the meeting strip, the menu
 * bar and being busy: not those of calendars shared with them, unless they chose so (Settings → Calendar)
 */
export function remindsOf(accountId: string, href: string): boolean {
  return usePrefs.getState().sharedCalendarAlerts || !sharedWithMe(accountId, href)
}

/** The events from now until tomorrow (a little before), by calendar path, of the calendars shown */
export function upcomingByCalendar(accountId: string): Record<string, CalendarEvent[]> {
  const a = useCalendar.getState().accounts[accountId]
  const hidden = usePrefs.getState().hiddenCalendars[accountId] ?? []
  if (!a?.upcoming || !calendarOn(accountId)) return {}
  return Object.fromEntries(Object.entries(a.upcoming.byCalendar).filter(([href]) => !hidden.includes(href)))
}

/** The events of the coming day in shown calendars; with `all`, also those of calendars shared with the user */
export function upcomingEvents(accountId: string, all = false): CalendarEvent[] {
  const now = Date.now()
  return Object.entries(upcomingByCalendar(accountId))
    .filter(([href]) => all || remindsOf(accountId, href))
    .flatMap(([, events]) => events)
    .filter((e) => e.end > now && e.start < addDays(now, 1))
    .sort((x, y) => x.start - y.start)
}

/** An event on screen or coming up, by id */
export function findEvent(accountId: string, id: string): CalendarEvent | undefined {
  const a = useCalendar.getState().accounts[accountId]
  for (const set of [a?.view, a?.upcoming]) {
    for (const events of Object.values(set?.byCalendar ?? {})) {
      const found = events.find((e) => e.id === id)
      if (found) return found
    }
  }
  return undefined
}

export function openEvent(accountId: string, event: CalendarEvent): void {
  setApp({ rhs: { type: 'event', accountId, eventId: event.id } })
}

/** Joins the event's Talk call in Hubbub, or opens it in the browser for a conversation we're not in. */
export function joinEventCall(accountId: string, event: CalendarEvent): void {
  const token = event.talkToken
  const account = useApp.getState().accounts[accountId]
  if (!token || !account || !serverHasTalk(account)) return
  if (account.rooms[token]) void requestCall(accountId, token)
  // Not in it (any more): join it through its link, as the link in the invitation would
  else
    void reopenByLink(accountId, token, event.title).then((ok) => {
      if (ok) void requestCall(accountId, token)
    })
}

/** Opens the event's Talk conversation in the chat. */
export function openEventChat(accountId: string, event: CalendarEvent): void {
  const token = event.talkToken
  if (!token || !serverHasTalk(useApp.getState().accounts[accountId])) return
  showCalendar(accountId, false)
  if (useApp.getState().accounts[accountId]?.rooms[token]) openRoom(accountId, token)
  else void reopenByLink(accountId, token, event.title)
}

/**
 * Changes what Hubbub does with a server's calendars. Turned off, the calendar is put away: its view
 * closes and what was loaded is forgotten, so nothing of it shows until it is turned on again.
 */
export function setCalendarAccess(accountId: string, access: CalendarAccess): void {
  const prefs = usePrefs.getState()
  const next = { ...prefs.calendarAccess }
  if (access === 'full') delete next[accountId]
  else next[accountId] = access
  prefs.set({ calendarAccess: next })
  if (access === 'off') {
    if (useApp.getState().accounts[accountId]?.view === 'calendar') showCalendar(accountId, false)
    useCalendar.setState((s) => {
      if (s.accounts[accountId]) s.accounts[accountId] = emptyCalendars()
      if (s.clipboard?.accountId === accountId) s.clipboard = null
    })
  } else {
    void refreshCalendars(accountId, true)
  }
}

/** The event in Nextcloud Calendar on the web (its day) */
export function nextcloudCalendarUrl(accountId: string, day: number): string {
  const server = useApp.getState().accounts[accountId]?.info.serverUrl.replace(/\/+$/, '') ?? ''
  const d = new Date(day)
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return `${server}/index.php/apps/calendar/timeGridDay/${date}`
}
