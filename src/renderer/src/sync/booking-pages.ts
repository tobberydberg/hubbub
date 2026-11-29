import { useEffect, useState } from 'react'
import { talk } from '@renderer/api/talk'
import { addDays, startOfDay } from '@renderer/lib/calendar-time'
import { bookingDay, type BookingPage } from '@renderer/lib/booking-pages'

// Booking pages of Nextcloud Calendar: the user's own, to send a link to, and anyone's in a message,
// shown with its next free times.

/** How far ahead free times are looked for */
const DAYS_AHEAD = 14
/** Free times are asked again after this long */
const FRESH_MS = 5 * 60_000

/** The user's booking pages; empty without the Calendar app */
export async function ownBookingPages(accountId: string): Promise<BookingPage[]> {
  try {
    const configs = await talk(accountId).appointmentConfigs()
    return configs.map((c) => ({
      token: c.token,
      name: c.name,
      description: c.description || undefined,
      minutes: Math.round(c.length / 60)
    }))
  } catch {
    return []
  }
}

/** The next `count` free times of a booking page (start times), a week of days at a time */
export async function nextFreeTimes(accountId: string, token: string, count = 3): Promise<number[]> {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const now = Date.now()
  const found: number[] = []
  for (let from = 0; from < DAYS_AHEAD && found.length < count; from += 7) {
    const days = Array.from({ length: Math.min(7, DAYS_AHEAD - from) }, (_, i) =>
      bookingDay(addDays(startOfDay(now), from + i))
    )
    const slots = await Promise.all(days.map((d) => talk(accountId).appointmentSlots(token, d, zone)))
    for (const s of slots.flat()) if (s.start * 1000 > now) found.push(s.start * 1000)
  }
  return found.sort((a, b) => a - b).slice(0, count)
}

export interface BookingCardData {
  page: BookingPage
  /** The next free times; empty when there are none in the next two weeks */
  free: number[]
}

const cache = new Map<string, { at: number; data: Promise<BookingCardData | null> }>()

async function load(accountId: string, token: string): Promise<BookingCardData | null> {
  const info = await window.hubbub.bookingPage(accountId, token)
  if (!info) return null
  const free = await nextFreeTimes(accountId, token).catch(() => [])
  return {
    page: {
      token,
      name: info.name,
      description: info.description || undefined,
      minutes: Math.round(info.length / 60),
      owner: info.userId ? { id: info.userId, name: info.displayName || info.userId } : undefined
    },
    free
  }
}

/** A booking page and its next free times, for a link in a message; null while loading or if it's gone */
export function useBookingPage(accountId: string, token: string | null): BookingCardData | null {
  const [data, setData] = useState<BookingCardData | null>(null)
  useEffect(() => {
    setData(null)
    if (!token) return
    const key = `${accountId}|${token}`
    let entry = cache.get(key)
    if (!entry || Date.now() - entry.at > FRESH_MS) {
      const data = load(accountId, token).catch(() => {
        cache.delete(key)
        return null
      })
      entry = { at: Date.now(), data }
      cache.set(key, entry)
    }
    let alive = true
    void entry.data.then((d) => alive && setData(d))
    return () => {
      alive = false
    }
  }, [accountId, token])
  return data
}
