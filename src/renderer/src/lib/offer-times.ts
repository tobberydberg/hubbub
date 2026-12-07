import { t } from '@renderer/i18n'
import { nextFreeSlot, type Period } from './freebusy'
import { dateLocale } from './locale'

// Offering times: a few free times in the coming days (from free/busy), spread over the days rather than
// all on the first, and written so anyone can read them: the weekday and date in words, the time with
// its time zone, nothing that depends on the reader's calendar app.

export interface OfferOptions {
  /** Working hours, local */
  dayStart: number
  dayEnd: number
  /** How many times to offer */
  count: number
  /** At most this many on one day */
  perDay?: number
  /** Monday to Friday only */
  weekdays?: boolean
  /** How far ahead to look */
  days?: number
}

const DAY = 86_400_000

/** Free times of `minutes` from `from` on, at most `perDay` a day, the earliest first */
export function offerSlots(busy: Period[], from: number, minutes: number, opts: OfferOptions): number[] {
  const length = minutes * 60_000
  const perDay = opts.perDay ?? 2
  const taken: Period[] = [...busy]
  const out: number[] = []
  let at = from
  const limit = from + (opts.days ?? 14) * DAY
  while (out.length < opts.count && at < limit) {
    const slot = nextFreeSlot(taken, at, length, {
      dayStart: opts.dayStart,
      dayEnd: opts.dayEnd,
      weekdays: opts.weekdays ?? true,
      stepMinutes: 30,
      days: Math.max(1, Math.ceil((limit - at) / DAY))
    })
    if (slot === null) break
    out.push(slot)
    // Not right after the last one: an hour later at the earliest, so the times spread out
    taken.push([slot, slot + Math.max(length, 3_600_000)])
    const sameDay = out.filter((t) => new Date(t).toDateString() === new Date(slot).toDateString()).length
    at = sameDay >= perDay ? new Date(new Date(slot).setHours(24, 0, 0, 0)).getTime() : slot + length
  }
  return out
}

/** The local time zone as people read it: "Central European Standard Time (UTC+01:00)" */
export function zoneLabel(at: number, locale = dateLocale()): string {
  const part = (style: 'long' | 'longOffset'): string =>
    new Intl.DateTimeFormat(locale, { timeZoneName: style })
      .formatToParts(new Date(at))
      .find((p) => p.type === 'timeZoneName')?.value ?? ''
  const name = part('long')
  const offset = part('longOffset').replace(/^GMT/, 'UTC') || 'UTC'
  return name && name !== offset ? `${name} (${offset})` : offset
}

/** "Thursday 3 December, 10:00–10:30" */
export function slotText(start: number, minutes: number, locale = dateLocale()): string {
  const day = new Date(start).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })
  const time = (t: number): string =>
    new Date(t).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false })
  return `${day}, ${time(start)}–${time(start + minutes * 60_000)}`
}

const length = (minutes: number): string =>
  minutes % 60 === 0
    ? t('calendar:offer.hours', { count: minutes / 60 })
    : t('calendar:offer.minutes', { count: minutes })

/** The text to send: the times, one a line, with the length and time zone; and a booking link */
export function offerText(slots: number[], minutes: number, booking?: { name: string; url: string }): string {
  const lines: string[] = []
  if (slots.length) {
    lines.push(
      t('calendar:offer.intro', { length: length(minutes), zone: zoneLabel(slots[0]) }),
      ...[...slots].sort((a, b) => a - b).map((s) => `- ${slotText(s, minutes)}`)
    )
  }
  if (booking) {
    if (lines.length) lines.push('')
    lines.push(t(slots.length ? 'calendar:offer.orBook' : 'calendar:offer.book', { url: booking.url }))
  }
  return lines.join('\n')
}
