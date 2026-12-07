import { useTranslation } from 'react-i18next'
import { useEffect, useState } from 'react'
import { DoorOpen } from 'lucide-react'
import { parseRooms, type BookableRoom } from '@renderer/lib/booking'
import { utcStamp } from '@renderer/lib/caldav'
import { parseFreeBusy } from '@renderer/lib/freebusy'

// Booking a room for a meeting, when the server has rooms (Nextcloud's room and resource backends): the
// room is invited like a person and Nextcloud accepts or declines for it, so it can't be double-booked.
// Rooms busy at the chosen time are marked.

const cache = new Map<string, Promise<BookableRoom[]>>()

const roomsOf = (accountId: string): Promise<BookableRoom[]> => {
  let hit = cache.get(accountId)
  if (!hit) {
    hit = window.hubbub
      .calendarRooms(accountId)
      .then((xml) => (xml ? parseRooms(xml) : []))
      .catch(() => [])
    cache.set(accountId, hit)
  }
  return hit
}

export function RoomPicker({
  accountId,
  organizer,
  start,
  end,
  booked,
  onBook
}: {
  accountId: string
  organizer: string | undefined
  start: number
  end: number
  /** Addresses already invited */
  booked: string[]
  onBook: (room: BookableRoom) => void
}) {
  const { t } = useTranslation('calendar')
  const [rooms, setRooms] = useState<BookableRoom[]>([])
  const [busy, setBusy] = useState<Set<string>>(new Set())

  useEffect(() => {
    let current = true
    void roomsOf(accountId).then((r) => current && setRooms(r))
    return () => {
      current = false
    }
  }, [accountId])

  const key = rooms.map((r) => r.email).join(',')
  useEffect(() => {
    if (!key || !organizer || !(end > start)) return
    let current = true
    const timer = setTimeout(() => {
      window.hubbub
        .freeBusy(accountId, organizer, key.split(','), utcStamp(start), utcStamp(end))
        .then((xml) => {
          if (!current) return
          const fb = parseFreeBusy(xml)
          setBusy(
            new Set(
              Object.entries(fb)
                .filter(([, p]) => p?.some(([s, e]) => s < end && e > start))
                .map(([email]) => email)
            )
          )
        })
        .catch(() => undefined)
    }, 300)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [accountId, organizer, key, start, end])

  const free = rooms.filter((r) => !booked.includes(r.email.toLowerCase()))
  if (!rooms.length) return null
  return (
    <label className="room-picker">
      <DoorOpen size={16} />
      <select
        className="input"
        value=""
        disabled={!organizer || !free.length}
        title={organizer ? undefined : t('rooms.needsEmail')}
        onChange={(e) => {
          const room = rooms.find((r) => r.email === e.target.value)
          if (room) onBook(room)
        }}
      >
        <option value="">{free.length ? t('rooms.book') : t('rooms.allAdded')}</option>
        {free.map((r) => (
          <option key={r.email} value={r.email} disabled={busy.has(r.email.toLowerCase())}>
            {[
              r.name,
              r.capacity ? t('rooms.seats', { count: r.capacity }) : '',
              r.building,
              busy.has(r.email.toLowerCase()) ? t('rooms.busy') : ''
            ]
              .filter(Boolean)
              .join(' · ')}
          </option>
        ))}
      </select>
    </label>
  )
}
