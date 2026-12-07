import { useTranslation } from 'react-i18next'
import { useEffect, useMemo, useState } from 'react'
import { CalendarSearch } from 'lucide-react'
import { utcStamp } from '@renderer/lib/caldav'
import { addDays, formatDate, startOfDay } from '@renderer/lib/calendar-time'
import { nextFreeSlot, parseFreeBusy, type Period } from '@renderer/lib/freebusy'

// "Find a time" in the event dialog: when you and the invited people are busy on the meeting's day, as
// the server knows it (people with a Nextcloud calendar on this server; others show as unknown), and the
// next time everyone is free.

const FROM_HOUR = 7
const TO_HOUR = 19
const LOOK_AHEAD_DAYS = 14

export interface FindPerson {
  email: string
  name: string
}

export function FindATime({
  accountId,
  me,
  people,
  start,
  end,
  allDay,
  onPick
}: {
  accountId: string
  me: FindPerson
  people: FindPerson[]
  start: number
  end: number
  allDay: boolean
  onPick: (start: number) => void
}) {
  const { t } = useTranslation('calendar')
  const day = startOfDay(start)
  const everyone = useMemo(
    () => [me, ...people.filter((p) => p.email.toLowerCase() !== me.email.toLowerCase())],
    [me, people]
  )
  const key = everyone.map((p) => p.email.toLowerCase()).join(',')
  const [busy, setBusy] = useState<Record<string, Period[] | null> | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let current = true
    setError(null)
    const timer = setTimeout(() => {
      window.hubbub
        .freeBusy(accountId, me.email, key.split(','), utcStamp(day), utcStamp(addDays(day, LOOK_AHEAD_DAYS)))
        .then((xml) => current && setBusy(parseFreeBusy(xml)))
        .catch((err: unknown) => current && setError(err instanceof Error ? err.message : String(err)))
    }, 300)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [accountId, me.email, key, day])

  if (allDay) return null
  const span = (TO_HOUR - FROM_HOUR) * 3_600_000
  const from = day + FROM_HOUR * 3_600_000
  const pct = (ms: number): number => Math.max(0, Math.min(100, ((ms - from) / span) * 100))
  const all = Object.values(busy ?? {}).flatMap((p) => p ?? [])
  const clashing = everyone.filter((p) =>
    (busy?.[p.email.toLowerCase()] ?? []).some(([s, e]) => s < end && e > start)
  )
  const next = (): void => {
    const length = end - start
    // From the meeting's time on; when that's free already, the next free time after it
    let slot = nextFreeSlot(all, Math.max(Date.now(), start), length)
    if (slot === start) slot = nextFreeSlot(all, end, length)
    if (slot !== null) onPick(slot)
  }

  return (
    <div className="find-time">
      <div className="find-time-head">
        <span>
          {formatDate(day, { weekday: 'long' })}, {String(FROM_HOUR).padStart(2, '0')}–{TO_HOUR}
        </span>
        {busy && (
          <span className={clashing.length ? 'find-time-clash' : 'find-time-ok'}>
            {clashing.length
              ? clashing.length === 1 && clashing[0] === me
                ? t('findTime.youBusy')
                : t('findTime.busy', {
                    count: clashing.length,
                    names: clashing.map((p) => (p === me ? t('findTime.you') : p.name || p.email)).join(', ')
                  })
              : t('findTime.allFree')}
          </span>
        )}
        <button className="btn btn-tertiary small" disabled={!busy} onClick={next}>
          <CalendarSearch size={14} /> {t('findTime.next')}
        </button>
      </div>
      {error && <p className="error-text">{t('findTime.failed', { error })}</p>}
      <div className="find-time-rows">
        {everyone.map((p) => {
          const periods = busy?.[p.email.toLowerCase()]
          return (
            <div key={p.email} className="find-time-row">
              <span className="find-time-name" title={p.email}>
                {p === me ? t('findTime.youName') : p.name || p.email}
              </span>
              <span className={`find-time-track${periods === null ? ' unknown' : ''}`}>
                {periods?.map(([s, e], i) =>
                  e > from && s < from + span ? (
                    <span
                      key={i}
                      className="find-time-busy"
                      style={{ left: `${pct(s)}%`, width: `${pct(e) - pct(s)}%` }}
                    />
                  ) : null
                )}
                {periods === null && <span className="find-time-note">{t('findTime.unknown')}</span>}
                <span
                  className="find-time-slot"
                  style={{ left: `${pct(start)}%`, width: `${Math.max(0.5, pct(end) - pct(start))}%` }}
                />
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
