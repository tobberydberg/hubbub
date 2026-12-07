import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { dateLocale } from '@renderer/lib/locale'
import { utcStamp } from '@renderer/lib/caldav'
import { bookingUrl, type BookingPage } from '@renderer/lib/booking-pages'
import { parseFreeBusy, type Period } from '@renderer/lib/freebusy'
import { offerSlots, offerText, slotText, zoneLabel } from '@renderer/lib/offer-times'
import { showToast, useApp } from '@renderer/store/app'
import { ownBookingPages } from '@renderer/sync/booking-pages'
import { calendarOn } from '@renderer/sync/calendar-access'
import { myAddresses } from '@renderer/sync/calendar'
import { holdTimes } from '@renderer/sync/offer-holds'
import { Modal } from './Modal'

// "Offer times": a few free times in the coming days, from your calendar's free/busy (and the others',
// when the server knows them), to choose from and change before they go into the message as plain text
// anyone can read. A booking page's link can go along, and the times can be held in your calendar.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))
const DAY = 86_400_000

/** A time for a datetime-local input, and back */
const local = (ms: number): string => {
  const d = new Date(ms)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

export function OfferTimes({
  accountId,
  people = [],
  onInsert,
  onClose
}: {
  accountId: string
  /** Who the times are for (their addresses), when known: their free/busy counts too */
  people?: string[]
  onInsert: (text: string) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const serverUrl = useApp((s) => s.accounts[accountId]?.info.serverUrl ?? '')
  const me = myAddresses(accountId)[0]
  const [minutes, setMinutes] = useState(30)
  const [days, setDays] = useState(7)
  const [dayStart, setDayStart] = useState(9)
  const [dayEnd, setDayEnd] = useState(17)
  const [count, setCount] = useState(4)
  const [busy, setBusy] = useState<Period[] | null>(null)
  const [error, setError] = useState('')
  const [slots, setSlots] = useState<{ at: number; on: boolean }[]>([])
  const [pages, setPages] = useState<BookingPage[]>([])
  const [page, setPage] = useState('')
  const [hold, setHold] = useState(false)
  const [holdDays, setHoldDays] = useState(3)
  const [busyInserting, setBusyInserting] = useState(false)
  const key = people.join(',')

  useEffect(() => {
    void ownBookingPages(accountId).then(setPages)
  }, [accountId])

  useEffect(() => {
    if (!me) {
      setBusy([])
      setError(t('offer.noAddress'))
      return
    }
    let current = true
    setBusy(null)
    const start = Date.now()
    window.hubbub
      .freeBusy(
        accountId,
        me,
        [me, ...key.split(',').filter(Boolean)],
        utcStamp(start),
        utcStamp(start + days * DAY)
      )
      .then((xml) => {
        if (!current) return
        const all = Object.values(parseFreeBusy(xml)).flatMap((p) => p ?? [])
        setBusy(all)
      })
      .catch((err: unknown) => {
        if (!current) return
        setBusy([])
        setError(t('offer.busyFailed', { error: errorText(err) }))
      })
    return () => {
      current = false
    }
  }, [accountId, me, key, days, t])

  const found = useMemo(
    () =>
      busy
        ? offerSlots(busy, Date.now() + 3_600_000, minutes, { dayStart, dayEnd, count, days, perDay: 2 })
        : null,
    [busy, minutes, dayStart, dayEnd, count, days]
  )
  useEffect(() => setSlots((found ?? []).map((at) => ({ at, on: true }))), [found])

  const chosen = slots.filter((s) => s.on).map((s) => s.at)
  const booking = pages.find((p) => p.token === page)
  const text = offerText(
    chosen,
    minutes,
    booking ? { name: booking.name, url: bookingUrl(serverUrl, booking.token) } : undefined
  )

  const insert = async (): Promise<void> => {
    if (!text) return
    setBusyInserting(true)
    if (hold && chosen.length) {
      try {
        await holdTimes(accountId, chosen, minutes, t('offer.holdTitle'), holdDays)
      } catch (err) {
        showToast(t('offer.holdFailed', { error: errorText(err) }), 'error')
      }
    }
    setBusyInserting(false)
    onInsert(text)
    onClose()
  }

  const hours = Array.from({ length: 24 }, (_, h) => h)
  return (
    <Modal
      title={t('offer.title')}
      size="large"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-tertiary" onClick={onClose}>
            {t('actions.cancel')}
          </button>
          <button className="btn btn-primary" disabled={!text || busyInserting} onClick={() => void insert()}>
            {t('offer.insert')}
          </button>
        </>
      }
    >
      <div className="offer-options">
        <label>
          <span>{t('offer.length')}</span>
          <select className="input" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
            {[15, 30, 45, 60, 90, 120].map((m) => (
              <option key={m} value={m}>
                {m < 60
                  ? t('offer.minutes', { count: m })
                  : t('offer.hours', { count: m / 60, hours: (m / 60).toLocaleString(dateLocale()) })}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>{t('offer.within')}</span>
          <select className="input" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={3}>{t('offer.within3Days')}</option>
            <option value={7}>{t('offer.withinWeek')}</option>
            <option value={14}>{t('offer.within2Weeks')}</option>
          </select>
        </label>
        <label>
          <span>{t('offer.between')}</span>
          <span className="offer-hours">
            <select className="input" value={dayStart} onChange={(e) => setDayStart(Number(e.target.value))}>
              {hours.slice(5, 14).map((h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, '0')}:00
                </option>
              ))}
            </select>
            –
            <select className="input" value={dayEnd} onChange={(e) => setDayEnd(Number(e.target.value))}>
              {hours.slice(12, 22).map((h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, '0')}:00
                </option>
              ))}
            </select>
          </span>
        </label>
        <label>
          <span>{t('offer.times')}</span>
          <select className="input" value={count} onChange={(e) => setCount(Number(e.target.value))}>
            {[2, 3, 4, 5, 6].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error && <p className="imap-note error">{error}</p>}
      <div className="offer-slots">
        {!found ? (
          <div className="spinner small" />
        ) : !slots.length ? (
          <p className="imap-note">{t('offer.noFreeTime')}</p>
        ) : (
          slots.map((s, i) => (
            <div key={i} className="offer-slot">
              <input
                type="checkbox"
                checked={s.on}
                onChange={(e) =>
                  setSlots(slots.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))
                }
              />
              <span className="offer-slot-text">{slotText(s.at, minutes)}</span>
              <input
                className="input offer-slot-edit"
                type="datetime-local"
                title={t('offer.changeTime')}
                value={local(s.at)}
                onChange={(e) => {
                  const at = new Date(e.target.value).getTime()
                  if (Number.isFinite(at)) setSlots(slots.map((x, j) => (j === i ? { ...x, at } : x)))
                }}
              />
            </div>
          ))
        )}
      </div>
      {pages.length > 0 && (
        <label className="offer-line">
          <span>{t('offer.bookingPage')}</span>
          <select className="input" value={page} onChange={(e) => setPage(e.target.value)}>
            <option value="">{t('offer.none')}</option>
            {pages.map((p) => (
              <option key={p.token} value={p.token}>
                {t('offer.pageOption', { name: p.name, minutes: p.minutes })}
              </option>
            ))}
          </select>
        </label>
      )}
      {calendarOn(accountId) && (
        <label className="offer-line offer-hold">
          <input type="checkbox" checked={hold} onChange={(e) => setHold(e.target.checked)} />
          <span>{t('offer.hold')}</span>
          <select className="input" value={holdDays} onChange={(e) => setHoldDays(Number(e.target.value))}>
            <option value={1}>{t('offer.hold1Day')}</option>
            <option value={3}>{t('offer.hold3Days')}</option>
            <option value={7}>{t('offer.holdWeek')}</option>
          </select>
        </label>
      )}
      <div className="offer-preview">
        <div className="field-label">{t('offer.text')}</div>
        <pre>{text || t('offer.chooseOne')}</pre>
        {!!chosen.length && <p className="imap-note">{t('offer.zone', { zone: zoneLabel(chosen[0]) })}</p>}
      </div>
    </Modal>
  )
}
