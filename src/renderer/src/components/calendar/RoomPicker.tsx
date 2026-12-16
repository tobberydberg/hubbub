import { useTranslation } from 'react-i18next'
import { useEffect, useMemo, useState } from 'react'
import { Building2, ChevronDown, DoorOpen } from 'lucide-react'
import {
  filterRooms,
  parseRooms,
  roomFeatures,
  roomsByBuilding,
  roomSizes,
  type BookableRoom
} from '@renderer/lib/booking'
import { utcStamp } from '@renderer/lib/caldav'
import { parseFreeBusy } from '@renderer/lib/freebusy'
import { anchorFrom, Popover, type Anchor } from '../common/Menu'

// Booking a room for a meeting, when the server has rooms (Nextcloud's room and resource backends): the
// room is invited like a person and Nextcloud accepts or declines for it, so it can't be double-booked.
// The rooms are listed by office (their building), can be narrowed down by size and by what they have
// (video, a screen, …), and those busy at the chosen time are marked.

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

/** The words for the features Nextcloud's Calendar Resource Management knows; others as the server says */
const FEATURE_LABEL = {
  'VIDEO-CONFERENCING': 'rooms.features.video',
  TV: 'rooms.features.tv',
  PROJECTOR: 'rooms.features.projector',
  WHITEBOARD: 'rooms.features.whiteboard',
  PHONE: 'rooms.features.phone',
  'WHEELCHAIR-ACCESSIBLE': 'rooms.features.wheelchair'
} as const

/** More rooms than this get a field to find one by name */
const FIND_FROM = 6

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
  const [open, setOpen] = useState<Anchor | null>(null)
  const [query, setQuery] = useState('')
  const [seats, setSeats] = useState(0)
  const [features, setFeatures] = useState<string[]>([])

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

  const sizes = useMemo(() => roomSizes(rooms), [rooms])
  const kinds = useMemo(() => roomFeatures(rooms), [rooms])
  const groups = useMemo(
    () => roomsByBuilding(filterRooms(rooms, { query, seats, features })),
    [rooms, query, seats, features]
  )
  const added = (r: BookableRoom): boolean => booked.includes(r.email.toLowerCase())
  const free = rooms.filter((r) => !added(r))
  if (!rooms.length) return null

  const featureName = (f: string): string =>
    f in FEATURE_LABEL
      ? t(FEATURE_LABEL[f as keyof typeof FEATURE_LABEL])
      : f.charAt(0) + f.slice(1).toLowerCase().replace(/-/g, ' ')
  const detail = (r: BookableRoom): string =>
    [
      r.capacity ? t('rooms.seats', { count: r.capacity }) : '',
      [r.number, r.story].filter(Boolean).join(', '),
      r.features.map((f) => featureName(f.toUpperCase())).join(', ')
    ]
      .filter(Boolean)
      .join(' · ')

  return (
    <div className="room-picker">
      <DoorOpen size={16} className="ev-line-icon" aria-hidden />
      <button
        type="button"
        className="ev-chip room-picker-open"
        aria-haspopup="dialog"
        aria-expanded={!!open}
        disabled={!organizer || !free.length}
        title={organizer ? undefined : t('rooms.needsEmail')}
        onClick={(e) => setOpen(open ? null : anchorFrom(e.currentTarget))}
      >
        <span className="ev-chip-label">{free.length ? t('rooms.book') : t('rooms.allAdded')}</span>
        <ChevronDown size={14} aria-hidden />
      </button>
      {open && (
        <Popover anchor={open} onClose={() => setOpen(null)} className="popover room-list" role="dialog">
          <div className="room-filters">
            {rooms.length > FIND_FROM && (
              <input
                className="input room-find"
                autoFocus
                placeholder={t('rooms.find')}
                aria-label={t('rooms.find')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            )}
            {sizes.length > 1 && (
              <select
                className="input room-size"
                aria-label={t('rooms.size')}
                value={seats}
                onChange={(e) => setSeats(Number(e.target.value))}
              >
                <option value={0}>{t('rooms.anySize')}</option>
                {sizes.map((n) => (
                  <option key={n} value={n}>
                    {t('rooms.atLeast', { count: n })}
                  </option>
                ))}
              </select>
            )}
            {kinds.map((f) => (
              <button
                key={f}
                type="button"
                className="room-feature"
                aria-pressed={features.includes(f)}
                onClick={() =>
                  setFeatures((all) => (all.includes(f) ? all.filter((x) => x !== f) : [...all, f]))
                }
              >
                {featureName(f)}
              </button>
            ))}
          </div>
          <div className="room-groups">
            {!groups.length && <p className="room-none">{t('rooms.noMatch')}</p>}
            {groups.map((g) => (
              <section
                key={g.building ?? ''}
                className="room-group"
                aria-label={g.building ?? t('rooms.other')}
              >
                <h4 className="room-group-title">
                  <Building2 size={13} aria-hidden />
                  <span>{g.building ?? t('rooms.other')}</span>
                  {g.address && <span className="room-group-address">{g.address}</span>}
                </h4>
                {g.rooms.map((r) => {
                  const taken = busy.has(r.email.toLowerCase())
                  const isAdded = added(r)
                  return (
                    <button
                      key={r.email}
                      type="button"
                      className={`room-row${taken ? ' busy' : ''}`}
                      disabled={taken || isAdded}
                      onClick={() => {
                        onBook(r)
                        setOpen(null)
                      }}
                    >
                      <span className="room-row-text">
                        <span className="room-row-name">{r.name}</span>
                        {detail(r) && <span className="room-row-detail">{detail(r)}</span>}
                      </span>
                      {(taken || isAdded) && (
                        <span className={`room-row-state${taken ? ' busy' : ''}`}>
                          {isAdded ? t('rooms.added') : t('rooms.busyLabel')}
                        </span>
                      )}
                    </button>
                  )
                })}
              </section>
            ))}
          </div>
        </Popover>
      )}
    </div>
  )
}
