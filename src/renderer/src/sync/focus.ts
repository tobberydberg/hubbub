import { t } from '@renderer/i18n'
import { create } from 'zustand'
import { focusReason, hold, missedOf, missedSummary, type Held } from '@renderer/lib/focus'
import { useApp } from '@renderer/store/app'
import { useCall } from '@renderer/store/call'
import { usePrefs } from '@renderer/store/prefs'
import { busyEventIn } from '@renderer/lib/focus-calendars'
import { upcomingByCalendar } from './calendar'
import { focusCounts } from './focus-calendars'
import { desktopNotify, kindLabel } from './desktop-notify'
import { isVip } from './vip'

// Focus time (Settings → Notifications): during a busy meeting, a call, Do not disturb or your quiet hours,
// only VIPs and calls notify (and mentions, if you like). What's held back is kept in memory (never saved)
// for the list under the Focus chip in the top bar, and summed up in one notification when focus time ends.

export const useFocus = create<{
  reason: string | null
  /** Since when it is focus time for this reason (ms) */
  since: number | null
  /** What was held back, newest first (lib/focus.ts hold) */
  held: Held[]
}>(() => ({
  reason: null,
  since: null,
  held: []
}))

/**
 * A meeting going on now that blocks your time, in any server's calendars that turn on focus time (shown
 * ones: those hidden in Calendar don't)
 */
export function busyEvent(now: number): string | undefined {
  for (const id of useApp.getState().accountOrder) {
    const e = busyEventIn(upcomingByCalendar(id), now, (href) => focusCounts(id, href))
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
    const text = missedSummary(missedOf(before.held))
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
    useFocus.setState({ reason: null, since: null, held: [] })
  } else useFocus.setState({ reason, since: Date.now() })
}

/** What the list shows of a notification held back, and how to open it */
export type HeldInfo = Omit<Held, 'kind' | 'accountId' | 'count' | 'at'> & { at?: number; count?: number }

/**
 * Whether a notification may show now. During focus time only VIPs (and mentions, when that's allowed) get
 * through; the others are kept for the list and the summary.
 */
export function focusAllows(n: {
  accountId: string
  kind: 'chat' | 'mail'
  userId?: string
  email?: string
  mention?: boolean
  /** What the list shows of it */
  held: HeldInfo
}): boolean {
  if (!useFocus.getState().reason) return true
  if (isVip(n.accountId, { userId: n.userId, email: n.email })) return true
  if (n.mention && usePrefs.getState().focusMentions) return true
  keep(n.kind, n.accountId, n.held)
  return false
}

/**
 * An invitation or a notification from Nextcloud during focus time: kept for the list and the summary
 * instead of shown (no one gets through, as they come from no one in particular). False when it isn't
 * focus time.
 */
export function holdBack(kind: 'invitation' | 'nextcloud', accountId: string, held: HeldInfo): boolean {
  if (!useFocus.getState().reason) return false
  keep(kind, accountId, held)
  return true
}

function keep(kind: Held['kind'], accountId: string, held: HeldInfo): void {
  const title = held.title || (kind === 'chat' ? t('notices:focus.aConversation') : '')
  useFocus.setState((s) => ({
    held: hold(s.held, { ...held, title, kind, accountId, at: held.at ?? Date.now() })
  }))
}

/** Opens what was held back, as its notification would have, and takes it off the list */
export function openHeld(item: Held): void {
  useFocus.setState((s) => ({ held: s.held.filter((h) => h !== item) }))
  item.open()
}

/** Empties the list (and so the count): Clear under the Focus chip */
export function clearHeld(): void {
  useFocus.setState({ held: [] })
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
