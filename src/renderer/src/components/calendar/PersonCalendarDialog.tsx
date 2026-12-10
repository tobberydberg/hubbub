import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CalendarPlus, Check, Info, MessageSquare } from 'lucide-react'
import { ShareType } from '@renderer/api/nextcloud'
import { utcStamp } from '@renderer/lib/caldav'
import { calendarsSharedBy } from '@renderer/lib/caldav-shares'
import { addDays, formatDate, formatTime, isWeekend, startOfDay } from '@renderer/lib/calendar-time'
import { parseFreeBusy, type Period } from '@renderer/lib/freebusy'
import { setApp, showToast } from '@renderer/store/app'
import { useCalendar } from '@renderer/store/calendar'
import { usePrefs } from '@renderer/store/prefs'
import { openDirectMessage } from '@renderer/sync/actions'
import { useHasTalk } from '@renderer/sync/features'
import { calendarAddresses, showCalendar } from '@renderer/sync/calendar'
import { mayChange, useCalendarAccess } from '@renderer/sync/calendar-access'
import { inviteeFor } from '@renderer/sync/calendar-edit'
import { Modal } from '../common/Modal'
import { ShareIcon, ShareSearch } from '../files/SharePanel'

// "Add calendar of a person…": Nextcloud shows someone's calendar only when they share it with you, so
// this finds what a person shares with you already (and shows it), says how they can share when they
// haven't, and shows what's possible without a share: when they're busy (free/busy, as "Find a time"),
// and planning a meeting with them.

const FROM_HOUR = 8
const TO_HOUR = 18
const DAYS = 5

const NONE: string[] = []

interface Person {
  id: string
  name: string
}

/** The next working days from today */
function workingDays(from: number, count: number): number[] {
  const out: number[] = []
  for (let d = startOfDay(from); out.length < count; d = addDays(d, 1)) if (!isWeekend(d)) out.push(d)
  return out
}

export function PersonCalendarDialog({ accountId, onClose }: { accountId: string; onClose: () => void }) {
  const { t } = useTranslation(['calendar', 'common'])
  const [person, setPerson] = useState<Person | null>(null)
  return (
    <Modal title={t('calendar.person.title')} onClose={onClose}>
      <p className="modal-text help">{t('calendar.person.intro')}</p>
      <ShareSearch
        accountId={accountId}
        itemType="principals"
        shareTypes={[ShareType.User]}
        exclude={person ? [`${ShareType.User}/${person.id}`] : NONE}
        placeholder={t('calendar.person.search')}
        onPick={(s) => setPerson({ id: s.shareWith, name: s.label })}
      />
      {person && <PersonCalendars key={person.id} accountId={accountId} person={person} onClose={onClose} />}
    </Modal>
  )
}

function PersonCalendars({
  accountId,
  person,
  onClose
}: {
  accountId: string
  person: Person
  onClose: () => void
}) {
  const { t } = useTranslation(['calendar', 'common'])
  const talk = useHasTalk(accountId)
  const calendars = useCalendar((s) => s.accounts[accountId]?.calendars)
  const hidden = usePrefs((s) => s.hiddenCalendars[accountId]) ?? NONE
  const changes = mayChange(useCalendarAccess(accountId))
  const shared = calendarsSharedBy(calendars ?? [], person.id)
  const show = (href: string, on: boolean): void => {
    const all = usePrefs.getState().hiddenCalendars
    const now = on ? hidden.filter((h) => h !== href) : [...hidden.filter((h) => h !== href), href]
    usePrefs.getState().set({ hiddenCalendars: { ...all, [accountId]: now } })
  }
  const message = async (): Promise<void> => {
    onClose()
    showCalendar(accountId, false)
    await openDirectMessage(accountId, person.id).catch((err: unknown) =>
      showToast(err instanceof Error ? err.message : String(err), 'error')
    )
  }
  const plan = async (): Promise<void> => {
    const invitee = await inviteeFor(accountId, person.id, person.name)
    if (!invitee) {
      showToast(t('calendar.person.noAddress', { name: person.name }), 'error')
      return
    }
    onClose()
    setApp({
      modal: {
        type: 'event-edit',
        accountId,
        template: { title: '', location: '', description: '', reminder: null, attendees: [invitee] }
      }
    })
  }

  return (
    <div className="cal-person">
      <div className="share-row">
        <div className="share-row-main">
          <ShareIcon accountId={accountId} shareType={ShareType.User} who={person.id} />
          <span className="share-row-text">
            <span className="share-row-name">{person.name}</span>
            <span className="share-row-sub">
              {shared.length
                ? t('calendar.person.sharesCount', { count: shared.length })
                : t('calendar.person.sharesNone')}
            </span>
          </span>
        </div>
      </div>

      {shared.length > 0 ? (
        <>
          <p className="share-note">{t('calendar.person.alreadyShared', { name: person.name })}</p>
          {shared.map((c) => {
            const on = !hidden.includes(c.href)
            return (
              <button
                key={c.href}
                className="cal-item"
                role="checkbox"
                aria-checked={on}
                onClick={() => show(c.href, !on)}
              >
                <span
                  className="cal-swatch"
                  style={on ? { background: c.color, borderColor: c.color } : { borderColor: c.color }}
                >
                  {on && <Check size={11} strokeWidth={3.5} />}
                </span>
                <span className="cal-item-name">{c.name}</span>
                <span className="cal-item-note">
                  {c.writable ? t('calendar.manage.canEdit') : t('calendar.manage.viewOnly')}
                </span>
              </button>
            )
          })}
        </>
      ) : (
        <div className="cal-person-explain">
          <Info size={16} />
          <div>
            <p>{t('calendar.person.notShared', { name: person.name })}</p>
            <p>{t('calendar.person.howToShare', { name: person.name })}</p>
            {talk && (
              <button className="btn btn-secondary small" onClick={() => void message()}>
                <MessageSquare size={14} /> {t('calendar.person.message', { name: person.name })}
              </button>
            )}
          </div>
        </div>
      )}

      <div className="share-section-title">{t('calendar.person.busyTitle', { name: person.name })}</div>
      <BusyWeek accountId={accountId} person={person} />
      {changes && (
        <button className="btn btn-secondary small cal-person-plan" onClick={() => void plan()}>
          <CalendarPlus size={14} /> {t('calendar.person.plan', { name: person.name })}
        </button>
      )}
    </div>
  )
}

/** When a person is busy on the next working days, as the server's scheduling knows it (no details) */
function BusyWeek({ accountId, person }: { accountId: string; person: Person }) {
  const { t } = useTranslation('calendar')
  const [days] = useState(() => workingDays(Date.now(), DAYS))
  const [busy, setBusy] = useState<Period[] | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let current = true
    void (async () => {
      const me = calendarAddresses(accountId)[0]
      const invitee = await inviteeFor(accountId, person.id, person.name)
      if (!me || !invitee) {
        if (current) setBusy(null)
        return
      }
      const xml = await window.hubbub.freeBusy(
        accountId,
        me,
        [invitee.email],
        utcStamp(days[0]),
        utcStamp(addDays(days[days.length - 1], 1))
      )
      if (current) setBusy(parseFreeBusy(xml)[invitee.email.toLowerCase()] ?? null)
    })().catch((err: unknown) => current && setError(err instanceof Error ? err.message : String(err)))
    return () => {
      current = false
    }
  }, [accountId, person, days])

  if (error) return <p className="share-note error">{t('findTime.failed', { error })}</p>
  if (busy === undefined) return <p className="share-note">{t('calendar.person.busyLoading')}</p>
  if (busy === null)
    return <p className="share-note">{t('calendar.person.busyUnknown', { name: person.name })}</p>
  const span = (TO_HOUR - FROM_HOUR) * 3_600_000
  return (
    <div className="find-time-rows cal-person-busy">
      {days.map((d) => {
        const from = d + FROM_HOUR * 3_600_000
        const pct = (ms: number): number => Math.max(0, Math.min(100, ((ms - from) / span) * 100))
        const periods = busy.filter(([s, e]) => e > from && s < from + span)
        return (
          <div key={d} className="find-time-row">
            <span className="find-time-name">{formatDate(d, { weekday: 'short' })}</span>
            <span
              className="find-time-track"
              role="img"
              aria-label={
                periods.length
                  ? t('calendar.person.busyCount', { count: periods.length })
                  : t('calendar.person.freeDay')
              }
            >
              {periods.map(([s, e], i) => (
                <span
                  key={i}
                  className="find-time-busy"
                  style={{ left: `${pct(s)}%`, width: `${pct(e) - pct(s)}%` }}
                />
              ))}
            </span>
          </div>
        )
      })}
      <div className="find-time-row cal-person-hours" aria-hidden="true">
        <span className="find-time-name" />
        <span className="cal-person-scale">
          <span>{formatTime(new Date(2000, 0, 1, FROM_HOUR).getTime())}</span>
          <span>{formatTime(new Date(2000, 0, 1, 12).getTime())}</span>
          <span>{formatTime(new Date(2000, 0, 1, TO_HOUR).getTime())}</span>
        </span>
      </div>
    </div>
  )
}
