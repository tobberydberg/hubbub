import { formatDate, formatTime, isSameDay } from './calendar-time'

// Booking pages of Nextcloud Calendar ("appointments"): pages where others pick a free time with you.

/** A booking page as Nextcloud Calendar describes it */
export interface BookingPage {
  token: string
  name: string
  description?: string
  /** Length of a meeting, in minutes */
  minutes: number
  /** Whose page it is, when known */
  owner?: { id: string; name: string }
}

const PATH = /^(?:index\.php\/)?apps\/calendar\/appointment\/([A-Za-z0-9]{4,64})\/?$/

/** The booking page's token in a link to it on this server, e.g. {server}/apps/calendar/appointment/abc123 */
export function bookingTokenIn(link: string, serverUrl: string): string | null {
  let url: URL
  let base: URL
  try {
    url = new URL(link)
    base = new URL(serverUrl.replace(/\/*$/, '/'))
  } catch {
    return null
  }
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return null
  return PATH.exec(url.pathname.slice(base.pathname.length))?.[1] ?? null
}

export function bookingUrl(serverUrl: string, token: string): string {
  return `${serverUrl.replace(/\/+$/, '')}/index.php/apps/calendar/appointment/${token}`
}

/** A day as Nextcloud Calendar asks for it (YYYY-MM-DD, in the local time zone) */
export function bookingDay(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Free times by day, e.g. "Mon, Nov 30 9:00, 9:30 · Tue, Dec 1 10:00" */
export function formatFreeTimes(starts: number[]): string {
  const days: number[][] = []
  for (const t of [...starts].sort((a, b) => a - b)) {
    const day = days[days.length - 1]
    if (day && isSameDay(day[0], t)) day.push(t)
    else days.push([t])
  }
  return days.map((day) => `${formatDate(day[0])} ${day.map((t) => formatTime(t)).join(', ')}`).join(' · ')
}
