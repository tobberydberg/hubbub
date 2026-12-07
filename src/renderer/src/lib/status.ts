// Your status as Nextcloud keeps it (online, away, …, with a message such as "🏡 Working remotely"
// that can clear itself), and how other people's status and last activity read.
import { dateLocale } from '@renderer/lib/locale'
import { t } from '@renderer/i18n'

export type StatusType = 'online' | 'away' | 'busy' | 'dnd' | 'invisible'

/** When a status message clears itself */
export type ClearAfter = 'never' | '15m' | '30m' | '1h' | '4h' | 'today' | 'week' | 'custom'

/** The choices, with their labels in the window's language (read when shown) */
export const CLEAR_AFTER: { value: ClearAfter; readonly label: string }[] = (
  [
    ['never', 'never'],
    ['15m', 'minutes15'],
    ['30m', 'minutes30'],
    ['1h', 'hour1'],
    ['4h', 'hours4'],
    ['today', 'today'],
    ['week', 'week'],
    ['custom', 'custom']
  ] as const
).map(([value, key]) => ({
  value,
  get label() {
    return t(`presence.clearAfter.${key}`)
  }
}))

const PERIODS: Partial<Record<ClearAfter, number>> = { '15m': 900, '30m': 1800, '1h': 3600, '4h': 14_400 }

/** Nextcloud's suggestion for when a predefined message clears */
export interface PredefinedClearAt {
  type: 'period' | 'end-of'
  time: number | string
}

/** A status message to pick: Nextcloud's own (with an id) or one Hubbub adds */
export interface StatusSuggestion {
  /** Nextcloud's id for its predefined messages, which other apps translate */
  id?: string
  icon: string
  message: string
  clearAfter: ClearAfter
}

/** Suggestions Nextcloud doesn't have */
export const EXTRA_SUGGESTIONS: StatusSuggestion[] = [
  {
    icon: '✈️',
    get message() {
      return t('presence.suggestions.traveling')
    },
    clearAfter: 'never'
  },
  {
    icon: '🍽️',
    get message() {
      return t('presence.suggestions.outForLunch')
    },
    clearAfter: '1h'
  }
]

/** The choice that matches a predefined message's own clearing */
export function clearAfterOf(clearAt: PredefinedClearAt | null | undefined): ClearAfter {
  if (!clearAt) return 'never'
  if (clearAt.type === 'end-of') return clearAt.time === 'week' ? 'week' : 'today'
  const match = Object.entries(PERIODS).find(([, s]) => s === Number(clearAt.time))
  return (match?.[0] as ClearAfter | undefined) ?? 'today'
}

/** When the message clears (unix seconds), or null for never; `custom` is the chosen time */
export function clearAtFor(choice: ClearAfter, now = new Date(), custom?: number | null): number | null {
  const base = Math.floor(now.getTime() / 1000)
  const period = PERIODS[choice]
  if (period) return base + period
  if (choice === 'today') {
    return Math.floor(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() / 1000)
  }
  if (choice === 'week') {
    // Weeks start on Monday, as in the calendar
    const toMonday = (8 - now.getDay()) % 7 || 7
    return Math.floor(new Date(now.getFullYear(), now.getMonth(), now.getDate() + toMonday).getTime() / 1000)
  }
  if (choice === 'custom') return custom ?? null
  return null
}

const time = (d: Date): string => d.toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit' })
const dayDiff = (a: Date, b: Date): number =>
  Math.round(
    (new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime() -
      new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime()) /
      86_400_000
  )

/** "until 17:00", "until tomorrow 09:00", "until Mon 1 Dec" (clearAt in unix seconds) */
export function formatUntil(clearAt: number, now = new Date()): string {
  const d = new Date(clearAt * 1000)
  const days = dayDiff(d, now)
  // Midnight is the end of the day before
  if (d.getHours() === 0 && d.getMinutes() === 0) {
    if (days === 1) return t('presence.until.endOfToday')
    const before = new Date(d.getTime() - 1000)
    return t('presence.until.endOf', {
      date: before.toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' })
    })
  }
  if (days === 0) return t('presence.until.time', { time: time(d) })
  if (days === 1) return t('presence.until.tomorrow', { time: time(d) })
  return t('presence.until.date', {
    date: d.toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' }),
    time: time(d)
  })
}

/** "Online now", or how long ago someone was last active (ms) */
export function formatLastSeen(at: number, now = new Date()): string {
  const minutes = Math.floor((now.getTime() - at) / 60_000)
  if (minutes < 2) return t('presence.lastSeen.justNow')
  if (minutes < 60) return t('presence.lastSeen.minutes', { count: minutes })
  const hours = Math.floor(minutes / 60)
  const d = new Date(at)
  if (hours < 6) return t('presence.lastSeen.hours', { count: hours })
  const days = dayDiff(now, d)
  if (days === 0) return t('presence.lastSeen.todayAt', { time: time(d) })
  if (days === 1) return t('presence.lastSeen.yesterdayAt', { time: time(d) })
  if (days < 7)
    return t('presence.lastSeen.weekday', { day: d.toLocaleDateString(dateLocale(), { weekday: 'long' }) })
  return t('presence.lastSeen.date', {
    date: d.toLocaleDateString(dateLocale(), {
      day: 'numeric',
      month: 'short',
      year: days > 300 ? 'numeric' : undefined
    })
  })
}

/** A status in words, in the window's language (read when shown): STATUS_LABEL[status] ?? status */
export const STATUS_LABEL: Record<string, string> = {
  get online() {
    return t('presence.online')
  },
  get away() {
    return t('presence.away')
  },
  get busy() {
    return t('presence.busy')
  },
  get dnd() {
    return t('presence.dnd')
  },
  get invisible() {
    return t('presence.invisible')
  },
  get offline() {
    return t('presence.offline')
  }
}
