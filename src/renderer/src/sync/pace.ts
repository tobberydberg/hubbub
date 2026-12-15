import { useCall } from '@renderer/store/call'

// How often Hubbub asks a Nextcloud server for what's new, all in one place. With the server's push server
// (notify_push) connected, the server says when there is a new notification, so notifications are only
// checked now and then to be safe; the conversation list is still read, as Talk doesn't push new messages.
// While nobody looks (the window hidden or minimised, or the computer not used for 5 minutes), everything
// slows down to once every 5 minutes; a push, showing the window or coming back checks at once. Without
// the push server the conversation lists are still read every 30 seconds then: an incoming call is only
// found there, and it should ring within half a minute.

/** In ms */
export const PACE = {
  /** Notifications, with the push server connected: only a safety check, as it tells of new ones */
  notificationsPushed: 5 * 60_000,
  /** Notifications without the push server, while the window is in use */
  notificationsInUse: 30_000,
  /** Notifications without the push server, while the window shows but another app is in use */
  notificationsVisible: 60_000,
  /** The conversation list of the server on screen */
  roomsOnScreen: 15_000,
  /** The conversation list of the server on screen, without the push server, while another app is in use */
  roomsVisible: 30_000,
  /** The conversation lists of the other servers */
  roomsOther: 30_000,
  /** Everything, while the window is hidden or the computer isn't used */
  away: 5 * 60_000,
  /** The conversation lists without the push server, while nobody looks: incoming calls still ring soon */
  roomsAwayUnpushed: 30_000,
  /** A server's conversation list while one of its calls rings, so the ringing stops soon after the call ends */
  ringing: 5_000,
  /** A check that finished this recently isn't repeated when the window is shown or gets the focus */
  fresh: 5_000
} as const

/** Whether the window is in use, shows while another app is in use, or nobody looks */
export type Attention = 'focused' | 'visible' | 'away'

/** How long until a server's notifications are checked again */
export function notificationsInterval(push: boolean, attention: Attention): number {
  if (attention === 'away') return PACE.away
  if (push) return PACE.notificationsPushed
  return attention === 'focused' ? PACE.notificationsInUse : PACE.notificationsVisible
}

/** How long until a server's conversation list is read again; `onScreen` for the server on screen */
export function roomsInterval(push: boolean, attention: Attention, onScreen: boolean): number {
  if (attention === 'away') return push ? PACE.away : PACE.roomsAwayUnpushed
  if (!onScreen) return PACE.roomsOther
  return push || attention === 'focused' ? PACE.roomsOnScreen : PACE.roomsVisible
}

let idle = false
const listeners = new Set<() => void>()

/** The computer isn't used (no keyboard or mouse for 5 minutes, see the heartbeat in status.ts), or is again */
export function setComputerIdle(value: boolean): void {
  if (value === idle) return
  idle = value
  for (const fn of listeners) fn()
}

/** Being in a call counts as using the computer: you may just listen and watch */
export function attention(): Attention {
  if (document.visibilityState !== 'visible') return 'away'
  if (idle && !useCall.getState().active) return 'away'
  return document.hasFocus() ? 'focused' : 'visible'
}

/**
 * Calls `onChange` whenever attention() changes: the window shown, hidden, focused or left, the computer
 * left alone or used again, a call started or ended. Returns how to stop.
 */
export function watchAttention(onChange: (now: Attention, before: Attention) => void): () => void {
  let last = attention()
  const check = (): void => {
    const now = attention()
    if (now === last) return
    const before = last
    last = now
    onChange(now, before)
  }
  window.addEventListener('focus', check)
  window.addEventListener('blur', check)
  document.addEventListener('visibilitychange', check)
  listeners.add(check)
  const unsubscribe = useCall.subscribe((s, prev) => {
    if (!!s.active !== !!prev.active) check()
  })
  return () => {
    window.removeEventListener('focus', check)
    window.removeEventListener('blur', check)
    document.removeEventListener('visibilitychange', check)
    listeners.delete(check)
    unsubscribe()
  }
}

/**
 * A timer's job that runs every time while someone looks, and at most once every 5 minutes while nobody
 * does (PACE.away): for the checks that repeat every minute or more often.
 */
export function paced(job: () => void): () => void {
  let last = 0
  return () => {
    if (attention() === 'away' && Date.now() - last < PACE.away) return
    last = Date.now()
    job()
  }
}
