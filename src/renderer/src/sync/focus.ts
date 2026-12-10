import { t } from '@renderer/i18n'
import { create } from 'zustand'
import { focusReason, missedSummary, type Missed } from '@renderer/lib/focus'
import { useApp } from '@renderer/store/app'
import { useCall } from '@renderer/store/call'
import { usePrefs } from '@renderer/store/prefs'
import { upcomingEvents } from './calendar'
import { desktopNotify, kindLabel } from './desktop-notify'
import { isVip } from './vip'

// Focus time (Settings → Notifications): during a busy meeting, a call, Do not disturb or your quiet hours,
// only VIPs and calls notify (and mentions, if you like). What's held back is counted, and summed up in one
// notification when focus time ends.

export const useFocus = create<{ reason: string | null; missed: Missed }>(() => ({
  reason: null,
  missed: { chat: {}, mail: 0 }
}))

/** A meeting going on now that blocks your time, in any server's calendar */
function busyEvent(now: number): string | undefined {
  for (const id of useApp.getState().accountOrder) {
    const e = upcomingEvents(id).find(
      (x) =>
        x.start <= now &&
        now < x.end &&
        !x.allDay &&
        !x.free &&
        x.status !== 'CANCELLED' &&
        x.myAnswer !== 'DECLINED'
    )
    if (e) return e.title
  }
  return undefined
}

function compute(): void {
  const p = usePrefs.getState()
  const s = useApp.getState()
  const now = Date.now()
  const reason = focusReason(
    {
      busy: p.focusBusy,
      calls: p.focusCalls,
      dnd: p.focusDnd,
      quiet: p.focusQuiet,
      quietFrom: p.focusQuietFrom,
      quietTo: p.focusQuietTo
    },
    {
      busyEvent: busyEvent(now),
      inCall: !!useCall.getState().active,
      dnd: Object.values(s.accounts).some((a) => (a.ownStatus?.status ?? a.userStatus) === 'dnd'),
      now
    }
  )
  const before = useFocus.getState()
  if (reason === before.reason) return
  if (!reason) {
    // Focus time is over: what came meanwhile, at once
    const text = missedSummary(before.missed)
    if (text && p.focusSummary && p.notificationsEnabled)
      void desktopNotify(
        {
          title: t('notices:focus.over'),
          kind: kindLabel('focus'),
          body: text,
          silent: !p.notifySound,
          tag: 'focus-summary'
        },
        () => void window.hubbub.app.focusWindow()
      )
    useFocus.setState({ reason: null, missed: { chat: {}, mail: 0 } })
  } else useFocus.setState({ reason })
}

/**
 * Whether a notification may show now. During focus time only VIPs (and mentions, when that's allowed) get
 * through; the others are counted for the summary.
 */
export function focusAllows(n: {
  accountId: string
  kind: 'chat' | 'mail'
  userId?: string
  email?: string
  mention?: boolean
  /** The conversation, for the summary */
  room?: string
}): boolean {
  if (!useFocus.getState().reason) return true
  if (isVip(n.accountId, { userId: n.userId, email: n.email })) return true
  if (n.mention && usePrefs.getState().focusMentions) return true
  useFocus.setState((s) => ({
    missed:
      n.kind === 'mail'
        ? { ...s.missed, mail: s.missed.mail + 1 }
        : {
            ...s.missed,
            chat: {
              ...s.missed.chat,
              [n.room ?? t('notices:focus.aConversation')]:
                (s.missed.chat[n.room ?? t('notices:focus.aConversation')] ?? 0) + 1
            }
          }
  }))
  return false
}

let started = false

export function startFocus(): void {
  if (started) return
  started = true
  let t: ReturnType<typeof setTimeout> | null = null
  const soon = (): void => {
    t ??= setTimeout(() => {
      t = null
      compute()
    }, 500)
  }
  useCall.subscribe(soon)
  usePrefs.subscribe(soon)
  useApp.subscribe(soon)
  setInterval(compute, 30_000)
  compute()
}
