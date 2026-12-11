import { create } from 'zustand'
import { t } from '@renderer/i18n'
import type { ServerNotification } from '@renderer/api/talk'
import type { CalendarEvent } from '@renderer/lib/caldav'
import { formatEventTime } from '@renderer/lib/calendar-time'
import {
  dueAlarms,
  itemFor,
  matchServerReminder,
  nextAlarm,
  occurrenceOf,
  pruneHandled,
  reminderKey,
  rememberUntil,
  snoozeUntil,
  titleOfServerReminder,
  whenOf,
  type ReminderItem,
  type SnoozeChoice
} from '@renderer/lib/event-reminders'
import { useApp } from '@renderer/store/app'
import { useCalendar } from '@renderer/store/calendar'
import { usePrefs } from '@renderer/store/prefs'
import { useReminders } from '@renderer/store/reminders'
import { selectAccount, openRoom } from './actions'
import {
  findEvent,
  joinEventCall,
  nextcloudCalendarUrl,
  openEvent,
  remindsOf,
  showCalendar,
  upcomingEvents
} from './calendar'
import { calendarOn } from './calendar-access'
import { desktopNotify, kindLabel } from './desktop-notify'
import { dismissNotification } from './notifications'

// Event reminders that stay until handled (Settings → Notifications → Event reminders). Due reminders come
// from the events' own reminders (Nextcloud's calendars and Microsoft 365's, read by Hubbub) and from
// Nextcloud's reminder notifications; the same reminder from both is one. Each shows a notification and
// goes into the Reminders window (components/reminders/RemindersWindow.tsx), where it stays until it is
// snoozed (it comes back) or dismissed (it never does, and Nextcloud's notification about it is dismissed
// too). Set to "notification only", a reminder shows as a notification and is done.

/** How often due reminders are looked for */
const CHECK = 15_000

/** Asks the Reminders window to come forward (a reminder's notification was clicked) */
export const useRevealReminders = create<{ at: number }>(() => ({ at: 0 }))

const windowStyle = (): boolean => usePrefs.getState().eventReminderStyle === 'window'

const tagOf = (item: ReminderItem): string => `event-reminder/${occurrenceOf(item.key)}`

/** The event's calendar's name, for the notification */
function calendarName(accountId: string, href: string): string | undefined {
  const a = useCalendar.getState().accounts[accountId]
  return [...(a?.calendars ?? []), ...(a?.microsoft ?? [])].find((c) => c.href === href)?.name
}

/** "In 5 minutes", "Now", "Started 3 minutes ago", "Today" */
export function whenText(item: ReminderItem, now = Date.now()): string {
  const w = whenOf(item, now)
  if (!w) return ''
  switch (w.kind) {
    case 'now':
      return t('notices:notify.when.now')
    case 'today':
      return t('notices:notify.when.today')
    case 'tomorrow':
      return t('notices:notify.when.tomorrow')
    default:
      return 'minutes' in w
        ? t(w.kind === 'in' ? 'notices:notify.when.inMinutes' : 'notices:notify.when.minutesAgo', {
            count: w.minutes
          })
        : t(w.kind === 'in' ? 'notices:notify.when.inHours' : 'notices:notify.when.hoursAgo', {
            count: w.hours
          })
  }
}

/** The event's time and place, as one line; a meeting elsewhere by its service ("Microsoft Teams"), not its link */
export function placeText(item: ReminderItem): string {
  if (item.start === undefined) return item.detail ?? ''
  const link = !!item.location && /^https?:\/\//i.test(item.location)
  return [
    formatEventTime({ start: item.start, end: item.end ?? item.start, allDay: !!item.allDay }),
    link && item.meetingService ? undefined : item.location,
    item.meetingService
  ]
    .filter(Boolean)
    .join(' · ')
}

// --- What is due -------------------------------------------------------------------------------------

/** A reminder that is due: into the window (or shown once, as a notification only) */
function offer(item: ReminderItem): void {
  const s = useReminders.getState()
  if (s.handled[item.key]) return
  const occ = occurrenceOf(item.key)
  // Snoozed, or in the window already: only a later reminder of the same occurrence takes its place
  const snoozed = s.snoozed.find((x) => occurrenceOf(x.item.key) === occ)
  if (snoozed && snoozed.item.alarmAt >= item.alarmAt) return
  const shown = s.items.find((x) => occurrenceOf(x.key) === occ)
  if (shown && shown.alarmAt >= item.alarmAt) return
  const merged: ReminderItem = {
    ...item,
    serverIds: [
      ...new Set([...(shown?.serverIds ?? []), ...(snoozed?.item.serverIds ?? []), ...item.serverIds])
    ]
  }
  useReminders.setState((st) => ({
    items: windowStyle()
      ? [...st.items.filter((x) => occurrenceOf(x.key) !== occ), merged]
      : st.items.filter((x) => occurrenceOf(x.key) !== occ),
    snoozed: st.snoozed.filter((x) => occurrenceOf(x.item.key) !== occ),
    // As a notification only, it's done once shown (unless snoozed from the notification)
    handled: windowStyle()
      ? st.handled
      : { ...st.handled, [merged.key]: { until: rememberUntil(merged), dismissed: false } }
  }))
  tell(merged)
}

/** The notification of a due reminder, with Snooze and Dismiss where the system shows buttons */
function tell(item: ReminderItem): void {
  const prefs = usePrefs.getState()
  if (!prefs.notificationsEnabled) return
  const when = whenText(item)
  void desktopNotify(
    {
      title: item.title,
      kind: kindLabel('event'),
      body: [when, placeText(item)].filter(Boolean).join(' · '),
      silent: !prefs.notifySound,
      tag: tagOf(item),
      actions: [t('notices:notify.reminders.snooze5'), t('notices:notify.reminders.dismiss')]
    },
    () => {
      if (windowStyle() && useReminders.getState().items.some((x) => x.key === item.key)) {
        useRevealReminders.setState({ at: Date.now() })
      } else {
        openReminder(item)
        dismissReminder(item)
      }
    },
    (index) => (index === 0 ? snoozeReminder(item, 5) : dismissReminder(item))
  )
}

function check(): void {
  if (!usePrefs.getState().eventReminders) return
  const now = Date.now()
  // Snoozed ones whose time has come
  const back = useReminders.getState().snoozed.filter((x) => x.until <= now)
  if (back.length) {
    useReminders.setState((s) => ({ snoozed: s.snoozed.filter((x) => x.until > now) }))
    for (const { item } of back) {
      if (windowStyle()) useReminders.setState((s) => ({ items: [...s.items, item] }))
      else
        useReminders.setState((s) => ({
          handled: { ...s.handled, [item.key]: { until: rememberUntil(item), dismissed: false } }
        }))
      tell(item)
    }
  }
  const events: CalendarEvent[] = []
  for (const id of useApp.getState().accountOrder) {
    const upcoming = upcomingEvents(id)
    events.push(...upcoming)
    for (const { event, alarmAt } of dueAlarms(upcoming, now))
      offer(itemFor(id, event, alarmAt, calendarName(id, event.calendarHref)))
  }
  // A reminder due before the next regular look: looked for on the minute
  const soonest = Math.min(
    nextAlarm(events, now) ?? Infinity,
    ...useReminders.getState().snoozed.map((x) => x.until)
  )
  if (exact) clearTimeout(exact)
  exact = soonest - now < CHECK ? setTimeout(check, Math.max(soonest - now, 0)) : null
}

let exact: ReturnType<typeof setTimeout> | null = null

let started = false

/** Starts looking for due reminders (once) */
export function startEventReminders(): void {
  if (started) return
  started = true
  useReminders.setState((s) => ({ handled: pruneHandled(s.handled, Date.now()) }))
  setInterval(check, CHECK)
  setTimeout(check, 3_000)
  // New events read, or the setting turned on: at once
  let soon: ReturnType<typeof setTimeout> | null = null
  const later = (): void => {
    soon ??= setTimeout(() => {
      soon = null
      check()
    }, 500)
  }
  useCalendar.subscribe(later)
  usePrefs.subscribe((s, before) => {
    if (s.eventReminders !== before.eventReminders || s.eventReminderStyle !== before.eventReminderStyle)
      settle()
  })
}

/** The setting changed: turned off or to notifications only, the window empties */
function settle(): void {
  const p = usePrefs.getState()
  if (p.eventReminders && p.eventReminderStyle === 'window') return void check()
  useReminders.setState((s) => {
    const handled = { ...s.handled }
    for (const x of s.items) handled[x.key] = { until: rememberUntil(x), dismissed: false }
    return { items: [], handled }
  })
}

// --- Nextcloud's reminder notifications -------------------------------------------------------------

/** SHA-256 of event UIDs, as Nextcloud names events in its reminder notifications */
const hashes = new Map<string, string>()

async function hashUids(uids: string[]): Promise<void> {
  await Promise.all(
    uids
      .filter((uid) => !hashes.has(uid))
      .map(async (uid) => {
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(uid))
        hashes.set(uid, [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join(''))
      })
  )
}

/** A reminder only Nextcloud knows of (the event isn't in a calendar Hubbub shows) */
function serverOnly(accountId: string, n: ServerNotification): ReminderItem {
  const sent = n.datetime ? Date.parse(n.datetime) : Date.now()
  return {
    key: reminderKey(accountId, `nc:${n.object_id}`, 0, Number.isNaN(sent) ? Date.now() : sent),
    accountId,
    title: titleOfServerReminder(n.subject) || t('notices:notifications.reminder'),
    alarmAt: Number.isNaN(sent) ? Date.now() : sent,
    detail: (n.message ?? '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 2)
      .join(' · '),
    serverIds: []
  }
}

/**
 * Nextcloud's reminder notification (app "dav"): the same reminder as one Hubbub shows is joined to it
 * (dismissing one dismisses both); one already dismissed in Hubbub is dismissed on the server too. A new
 * one (`fresh`) that Hubbub hasn't shown is shown.
 */
export async function serverReminder(
  accountId: string,
  n: ServerNotification,
  fresh: boolean
): Promise<void> {
  if (!usePrefs.getState().eventReminders) return
  // Matched against every calendar, so that Nextcloud's reminder of an event in someone else's shared
  // calendar is known as such: it isn't shown (Nextcloud sends those to the people it's shared with too)
  const events = upcomingEvents(accountId, true)
  await hashUids(events.map((e) => e.uid))
  const match = matchServerReminder(n, events, (uid) => hashes.get(uid))
  if (match && !remindsOf(accountId, match.event.calendarHref)) return
  const item = match
    ? itemFor(accountId, match.event, match.alarmAt, calendarName(accountId, match.event.calendarHref))
    : serverOnly(accountId, n)
  item.serverIds = [n.notification_id]
  const s = useReminders.getState()
  const handled = s.handled[item.key]
  if (handled) {
    if (handled.dismissed) void dismissNotification(accountId, n.notification_id)
    return
  }
  const occ = occurrenceOf(item.key)
  const join = (x: ReminderItem): ReminderItem =>
    occurrenceOf(x.key) === occ && !x.serverIds.includes(n.notification_id)
      ? { ...x, serverIds: [...x.serverIds, n.notification_id] }
      : x
  const known =
    s.items.some((x) => occurrenceOf(x.key) === occ && x.alarmAt >= item.alarmAt) ||
    s.snoozed.some((x) => occurrenceOf(x.item.key) === occ && x.item.alarmAt >= item.alarmAt)
  if (known) {
    useReminders.setState((st) => ({
      items: st.items.map(join),
      snoozed: st.snoozed.map((x) => ({ ...x, item: join(x.item) }))
    }))
    return
  }
  if (fresh) offer(item)
}

/**
 * The server's notifications now: a reminder whose Nextcloud notifications were all dismissed elsewhere
 * (in the browser, on the phone, in Hubbub's notification list) is dismissed here too
 */
export function serverRemindersLeft(accountId: string, ids: Set<number>): void {
  const gone = (x: ReminderItem): boolean =>
    x.accountId === accountId && x.serverIds.length > 0 && !x.serverIds.some((id) => ids.has(id))
  const s = useReminders.getState()
  const done = [...s.items.filter(gone), ...s.snoozed.map((x) => x.item).filter(gone)]
  if (!done.length) return
  useReminders.setState((st) => {
    const handled = { ...st.handled }
    for (const x of done) handled[x.key] = { until: rememberUntil(x), dismissed: true }
    return {
      items: st.items.filter((x) => !gone(x)),
      snoozed: st.snoozed.filter((x) => !gone(x.item)),
      handled
    }
  })
  for (const x of done) void window.hubbub.notify.close(tagOf(x))
}

// --- Snooze, dismiss, open, join ---------------------------------------------------------------------

export function snoozeReminder(item: ReminderItem, choice: SnoozeChoice): void {
  const until = snoozeUntil(choice, item, Date.now())
  useReminders.setState((s) => {
    const handled = { ...s.handled }
    delete handled[item.key]
    return {
      items: s.items.filter((x) => x.key !== item.key),
      snoozed: [...s.snoozed.filter((x) => x.item.key !== item.key), { item, until }],
      handled
    }
  })
  void window.hubbub.notify.close(tagOf(item))
}

export function dismissReminder(item: ReminderItem): void {
  useReminders.setState((s) => ({
    items: s.items.filter((x) => x.key !== item.key),
    snoozed: s.snoozed.filter((x) => x.item.key !== item.key),
    handled: { ...s.handled, [item.key]: { until: rememberUntil(item), dismissed: true } }
  }))
  void window.hubbub.notify.close(tagOf(item))
  // Gone from Nextcloud's notifications too: in the browser and on the phone
  for (const id of item.serverIds) void dismissNotification(item.accountId, id)
}

export function dismissAllReminders(): void {
  for (const item of useReminders.getState().items) dismissReminder(item)
}

/** The event in Hubbub's calendar (or in Nextcloud Calendar on the web, when Hubbub's is off) */
export function openReminder(item: ReminderItem): void {
  const { accountId } = item
  if (!calendarOn(accountId)) {
    void window.hubbub.app.openExternal(nextcloudCalendarUrl(accountId, item.start ?? Date.now()))
    return
  }
  void window.hubbub.app.focusWindow()
  selectAccount(accountId)
  showCalendar(accountId, true)
  const event = item.eventId
    ? (findEvent(accountId, item.eventId) ?? upcomingEvents(accountId).find((e) => e.id === item.eventId))
    : undefined
  if (event) openEvent(accountId, event)
}

/** Joins the event's call: Talk in Hubbub, a meeting elsewhere (Teams, Zoom, …) in its app or browser */
export function joinReminder(item: ReminderItem): void {
  if (item.talkToken) {
    const event = item.eventId
      ? (findEvent(item.accountId, item.eventId) ??
        upcomingEvents(item.accountId).find((e) => e.id === item.eventId))
      : undefined
    void window.hubbub.app.focusWindow()
    selectAccount(item.accountId)
    if (event) joinEventCall(item.accountId, event)
    else openRoom(item.accountId, item.talkToken)
  } else if (item.meetingUrl) {
    void window.hubbub.app.openExternal(item.meetingUrl)
  }
}
