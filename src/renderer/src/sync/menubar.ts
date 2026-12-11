import { t } from '@renderer/i18n'
import type { MenuBarAction, MenuBarState } from '@shared/ipc'
import { NotificationLevel } from '@shared/talk-types'
import type { CalendarEvent } from '@renderer/lib/caldav'
import { formatEventTime } from '@renderer/lib/calendar-time'
import { STATUS_LABEL } from '@renderer/lib/status'
import { chatRooms, setApp, useApp } from '@renderer/store/app'
import { serverHasTalk, serverHasUserStatus } from '@renderer/lib/server-parts'
import { useCalendar } from '@renderer/store/calendar'
import { useMail } from '@renderer/store/mail'
import { usePrefs } from '@renderer/store/prefs'
import { openRoom, setUserStatus } from './actions'
import { findEvent, joinEventCall, upcomingEvents } from './calendar'
import { calendarOn } from './calendar-access'
import { featureOn } from './features'
import { showMail } from './mail'
import { openMeetingHub } from './meeting-hub'
import { dateLocale } from '@renderer/lib/locale'

// The menu bar icon (macOS; the tray on Windows and Linux): the next meeting with how long until it
// starts, Join and its hub, the rest of today, what's unread in the chat and in Mail, and your status.
// The window works out what it shows and tells it again when that changes, at least every half minute.

const clock = (ms: number): string =>
  new Date(ms).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })

const endOfToday = (now: number): number => {
  const d = new Date(now)
  d.setHours(24, 0, 0, 0)
  return d.getTime()
}

/** Today's meetings still to come or going on, across servers, soonest first */
function todaysMeetings(now: number): { accountId: string; e: CalendarEvent }[] {
  const s = useApp.getState()
  return s.accountOrder
    .filter((id) => calendarOn(id))
    .flatMap((accountId) => upcomingEvents(accountId).map((e) => ({ accountId, e })))
    .filter(
      ({ e }) =>
        !e.allDay &&
        e.end - e.start < 20 * 3_600_000 &&
        e.status !== 'CANCELLED' &&
        e.end > now &&
        e.start < endOfToday(now)
    )
    .sort((a, b) => a.e.start - b.e.start)
}

/** What the menu bar shows now */
export function menuBarState(now = Date.now()): MenuBarState {
  const s = useApp.getState()
  const active = s.activeAccountId && s.accounts[s.activeAccountId] ? s.activeAccountId : s.accountOrder[0]
  const meetings = featureOn('calendar') ? todaysMeetings(now) : []
  const first = meetings[0]
  let next: MenuBarState['next'] = null
  let title = ''
  if (first) {
    const { accountId, e } = first
    const mins = Math.max(0, Math.ceil((e.start - now) / 60_000))
    const going = e.start <= now
    title = going
      ? t('notices:menubar.now')
      : mins <= 60
        ? t('notices:menubar.minutes', { mins })
        : clock(e.start)
    const unread = e.talkToken ? (s.accounts[accountId]?.rooms[e.talkToken]?.unreadMessages ?? 0) : 0
    next = {
      accountId,
      eventId: e.id,
      when: going
        ? t('notices:menubar.nextNow')
        : mins <= 60
          ? t('notices:menubar.nextIn', { mins })
          : t('notices:menubar.nextAt', { time: clock(e.start) }),
      title: e.title,
      sub: [formatEventTime(e), unread ? t('notices:menubar.newInChat', { count: unread }) : '']
        .filter(Boolean)
        .join(' · '),
      joinable: !!e.talkToken || !!e.onlineMeeting
    }
  }
  const later = meetings.slice(1, 6).map(({ accountId, e }) => ({
    accountId,
    eventId: e.id,
    time: clock(e.start),
    title: e.title
  }))

  let chatUnread = 0
  for (const a of Object.values(s.accounts))
    for (const r of chatRooms(a))
      if (r.unreadMessages > 0 && !r.isArchived && r.notificationLevel !== NotificationLevel.Never)
        chatUnread++
  const mailOn = featureOn('mail')
  const unreadMail = useMail.getState().unread
  const mailAccount = s.accountOrder.find((id) => unreadMail[id] !== undefined)
  const mailUnread = Object.values(unreadMail).reduce((n, x) => n + (x ?? 0), 0)
  const own = active ? s.accounts[active] : undefined
  const status = serverHasUserStatus(own) ? (own?.userStatus ?? own?.ownStatus?.status) : undefined
  // The chat of the server shown, or else of the first with Talk; none when no server has Talk
  const chatAccount =
    active && serverHasTalk(own) ? active : s.accountOrder.find((id) => serverHasTalk(s.accounts[id]))
  return {
    title,
    next,
    later,
    chat: chatAccount ? { unread: chatUnread, accountId: chatAccount } : null,
    mail: mailOn && mailAccount ? { unread: mailUnread, accountId: mailAccount } : null,
    status: active && status ? { accountId: active, status, label: STATUS_LABEL[status] ?? status } : null
  }
}

/** Something chosen in the menu */
export function menuBarAction(action: MenuBarAction): void {
  switch (action.kind) {
    case 'join':
    case 'hub': {
      const event =
        findEvent(action.accountId, action.eventId) ??
        upcomingEvents(action.accountId).find((e) => e.id === action.eventId)
      if (!event) return
      setApp((s) => void (s.activeAccountId = action.accountId))
      if (action.kind === 'join') joinEventCall(action.accountId, event)
      else openMeetingHub(action.accountId, event)
      return
    }
    case 'chat': {
      const a = useApp.getState().accounts[action.accountId]
      const token = a?.activeToken ?? usePrefs.getState().lastRooms[action.accountId]
      if (token && a?.rooms[token]) openRoom(action.accountId, token)
      else
        setApp((s) => {
          s.activeAccountId = action.accountId
          const shown = s.accounts[action.accountId]
          if (shown && serverHasTalk(shown)) shown.view = 'room'
        })
      return
    }
    case 'mail':
      showMail(action.accountId)
      return
    case 'status':
      void setUserStatus(action.accountId, action.status)
  }
}

let started = false

/** Keeps the menu bar icon up to date while it's switched on */
export function startMenuBar(): void {
  if (started) return
  started = true
  let last = ''
  let timer: ReturnType<typeof setTimeout> | null = null
  const update = (): void => {
    timer = null
    const state = featureOn('menubar') ? menuBarState() : null
    const sig = JSON.stringify(state)
    if (sig === last) return
    last = sig
    void window.hubbub.app.setMenuBar(state)
  }
  const soon = (): void => {
    timer ??= setTimeout(update, 1000)
  }
  useApp.subscribe(soon)
  useCalendar.subscribe(soon)
  useMail.subscribe(soon)
  usePrefs.subscribe(soon)
  setInterval(update, 30_000)
  window.hubbub.app.onMenuBarAction(menuBarAction)
  update()
}
