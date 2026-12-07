import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { talk } from '@renderer/api/talk'
import { parseCalendars, type Calendar } from '@renderer/lib/calendars'
import { dateLocale } from '@renderer/lib/locale'
import { formatAt } from '@renderer/lib/time'
import { passwordProblem, withAskForPassword, withInvitePassword } from '@renderer/lib/meeting-password'
import { setApp, showToast, useApp, type ModalState } from '@renderer/store/app'
import { keptPassword, setGuestPassword, setKeptInvite, useKept } from '@renderer/sync/meeting-password'
import { canModerate } from '@renderer/sync/moderation'
import { RoomType } from '@shared/talk-types'
import { Modal } from '../common/Modal'
import { PasswordField } from '../calls/MeetingPassword'

// Schedule a meeting for a conversation: Talk puts an event with the conversation's link into one of
// our calendars and invites the participants.

const close = (): void => setApp({ modal: null })
const DURATIONS = [15, 30, 45, 60, 90, 120]

/** Talk's reasons for refusing a meeting, explained in modals:meeting.errors.<reason> */
const ERRORS = ['calendar', 'email', 'start', 'end', 'conversation'] as const
const isTalkError = (message: string): message is (typeof ERRORS)[number] =>
  (ERRORS as readonly string[]).includes(message)

const pad = (n: number): string => String(n).padStart(2, '0')

function nextFullHour(): Date {
  const d = new Date()
  d.setHours(d.getHours() + 1, 0, 0, 0)
  return d
}

export function MeetingModal({ modal }: { modal: Extract<ModalState, { type: 'meeting' }> }) {
  const { t } = useTranslation(['modals', 'common'])
  const room = useApp((s) => s.accounts[modal.accountId]?.rooms[modal.token])
  const start0 = nextFullHour()
  const [title, setTitle] = useState(room?.displayName ?? '')
  const [date, setDate] = useState(
    `${start0.getFullYear()}-${pad(start0.getMonth() + 1)}-${pad(start0.getDate())}`
  )
  const [time, setTime] = useState(`${pad(start0.getHours())}:00`)
  const [minutes, setMinutes] = useState(60)
  const [calendars, setCalendars] = useState<Calendar[] | null>(null)
  const [calendar, setCalendar] = useState('')
  const [everyone, setEveryone] = useState(true)
  const [description, setDescription] = useState(room?.description ?? '')
  // A password guests need to join by the link, set on the conversation first; empty keeps it as it is
  const [password, setPassword] = useState('')
  const [passwordInInvite, setPasswordInInvite] = useState(false)
  // The password Hubbub kept for the conversation, to start with (and not to set again)
  const [keptPw, setKeptPw] = useState<string | null>(null)
  const kept = useKept(modal.accountId, modal.token)
  useEffect(() => {
    if (!kept || !room?.hasPassword) return
    let alive = true
    void keptPassword(modal.accountId, modal.token).then((pw) => {
      if (!alive || !pw) return
      setKeptPw(pw)
      setPassword((p) => p || pw)
      setPasswordInInvite(kept.invite)
    })
    return () => {
      alive = false
    }
    // Once the kept password is known
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!kept])
  const guestsPossible =
    canModerate(room) && (room?.type === RoomType.Group || room?.type === RoomType.Public)
  const passwordIssue = password ? passwordProblem(password) : null
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    window.hubbub
      .calendars(modal.accountId)
      .then((xml) => {
        const list = parseCalendars(xml)
        setCalendars(list)
        setCalendar((list.find((c) => c.uri === 'personal') ?? list[0])?.uri ?? '')
      })
      .catch((err) => {
        setCalendars([])
        setError(t('meeting.loadFailed', { error: err instanceof Error ? err.message : String(err) }))
      })
    // Loaded once per server, not again when the language changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modal.accountId])

  const start = Math.floor(new Date(`${date}T${time}`).getTime() / 1000)
  const valid = !!calendar && !Number.isNaN(start) && start > Date.now() / 1000 - 60 && !passwordIssue

  const save = async (): Promise<void> => {
    if (!valid || busy) return
    setBusy(true)
    try {
      if (password && password === keptPw) await setKeptInvite(modal.accountId, modal.token, passwordInInvite)
      else if (password) {
        await setGuestPassword(modal.accountId, modal.token, password, passwordInInvite).catch(
          (err: unknown) => {
            throw new Error(
              t('meeting.passwordRefused', { error: err instanceof Error ? err.message : String(err) })
            )
          }
        )
      }
      await talk(modal.accountId).scheduleMeeting(modal.token, {
        calendarUri: calendar,
        start,
        end: start + minutes * 60,
        title: title.trim() || undefined,
        // The invitation gives the password, or says to ask for it, when guests need one
        description:
          (password
            ? withInvitePassword(description, password, passwordInInvite)
            : room?.type === RoomType.Public && room.hasPassword
              ? withAskForPassword(description)
              : description.trim()) || undefined,
        attendeeIds: everyone ? null : []
      })
      const name = calendars?.find((c) => c.uri === calendar)?.name ?? calendar
      showToast(t('meeting.scheduled', { when: formatAt(start), calendar: name }))
      close()
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setError(isTalkError(message) ? t(`meeting.errors.${message}`) : message)
      setBusy(false)
    }
  }

  return (
    <Modal
      title={t('meeting.title')}
      onClose={close}
      footer={
        <>
          <button className="btn btn-tertiary" onClick={close}>
            {t('common:actions.cancel')}
          </button>
          <button className="btn btn-primary" disabled={!valid || busy} onClick={() => void save()}>
            {t('meeting.schedule')}
          </button>
        </>
      }
    >
      {error && <div className="error-box">{error}</div>}
      <label className="field-label">{t('meeting.titleField')}</label>
      <input className="input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} />
      <div className="meeting-when">
        <div>
          <label className="field-label">{t('meeting.date')}</label>
          <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div>
          <label className="field-label">{t('meeting.start')}</label>
          <input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
        <div>
          <label className="field-label">{t('meeting.length')}</label>
          <select className="input" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
            {DURATIONS.map((m) => (
              <option key={m} value={m}>
                {m < 60
                  ? t('meeting.minutes', { count: m })
                  : t('meeting.hours', { count: m / 60, hours: (m / 60).toLocaleString(dateLocale()) })}
              </option>
            ))}
          </select>
        </div>
      </div>
      <label className="field-label">{t('meeting.calendar')}</label>
      <select
        className="input"
        value={calendar}
        disabled={!calendars?.length}
        onChange={(e) => setCalendar(e.target.value)}
      >
        {calendars === null && <option>{t('common:status.loading')}</option>}
        {calendars?.length === 0 && <option>{t('meeting.noCalendar')}</option>}
        {calendars?.map((c) => (
          <option key={c.uri} value={c.uri}>
            {c.name}
          </option>
        ))}
      </select>
      <label className="field-label">{t('meeting.invite')}</label>
      <div className="meeting-invite">
        <label>
          <input type="radio" checked={everyone} onChange={() => setEveryone(true)} /> {t('meeting.everyone')}
        </label>
        <label>
          <input type="radio" checked={!everyone} onChange={() => setEveryone(false)} /> {t('meeting.onlyMe')}
        </label>
      </div>
      {guestsPossible && (
        <>
          <label className="field-label">{t('meeting.guestPassword')}</label>
          <PasswordField
            accountId={modal.accountId}
            value={password}
            onChange={setPassword}
            placeholder={room?.hasPassword ? t('meeting.keepPassword') : t('meeting.optional')}
          />
          <p className="help">
            {room?.type === RoomType.Public ? t('meeting.guestsPublic') : t('meeting.guestsGroup')}
          </p>
          {passwordIssue && <p className="error-text">{passwordIssue}</p>}
          {password && (
            <label className="perm-row pw-in-invite">
              <input
                type="checkbox"
                checked={passwordInInvite}
                onChange={(e) => setPasswordInInvite(e.target.checked)}
              />
              {t('meeting.passwordInInvite')}
            </label>
          )}
        </>
      )}
      <label className="field-label">{t('meeting.description')}</label>
      <textarea
        className="input"
        rows={3}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
      />
      <p className="help">{t('meeting.linkHelp')}</p>
    </Modal>
  )
}
