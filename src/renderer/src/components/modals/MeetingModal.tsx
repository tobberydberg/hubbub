import { useEffect, useState } from 'react'
import { talk } from '@renderer/api/talk'
import { parseCalendars, type Calendar } from '@renderer/lib/calendars'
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

/** Talk's reasons for refusing a meeting */
const ERRORS: Record<string, string> = {
  calendar: 'That calendar was not found. Pick another one.',
  email:
    'Your account has no email address. Add one in your Nextcloud personal settings, the invitations are sent from it.',
  start: 'The meeting has to start in the future.',
  end: 'The meeting has to end after it starts.',
  conversation: 'Meetings can’t be scheduled for this conversation.'
}

const pad = (n: number): string => String(n).padStart(2, '0')

function nextFullHour(): Date {
  const d = new Date()
  d.setHours(d.getHours() + 1, 0, 0, 0)
  return d
}

export function MeetingModal({ modal }: { modal: Extract<ModalState, { type: 'meeting' }> }) {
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
        setError(`Could not load your calendars: ${err instanceof Error ? err.message : String(err)}`)
      })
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
              `The password wasn’t accepted: ${err instanceof Error ? err.message : String(err)}`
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
      showToast(`Meeting scheduled for ${formatAt(start)} in ${name}`)
      close()
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setError(ERRORS[message] ?? message)
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Schedule a meeting"
      onClose={close}
      footer={
        <>
          <button className="btn btn-tertiary" onClick={close}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={!valid || busy} onClick={() => void save()}>
            Schedule
          </button>
        </>
      }
    >
      {error && <div className="error-box">{error}</div>}
      <label className="field-label">Title</label>
      <input className="input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} />
      <div className="meeting-when">
        <div>
          <label className="field-label">Date</label>
          <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div>
          <label className="field-label">Start</label>
          <input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
        <div>
          <label className="field-label">Length</label>
          <select className="input" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
            {DURATIONS.map((m) => (
              <option key={m} value={m}>
                {m < 60 ? `${m} minutes` : m === 60 ? '1 hour' : `${m / 60} hours`}
              </option>
            ))}
          </select>
        </div>
      </div>
      <label className="field-label">Calendar</label>
      <select
        className="input"
        value={calendar}
        disabled={!calendars?.length}
        onChange={(e) => setCalendar(e.target.value)}
      >
        {calendars === null && <option>Loading…</option>}
        {calendars?.length === 0 && <option>No calendar you can add events to</option>}
        {calendars?.map((c) => (
          <option key={c.uri} value={c.uri}>
            {c.name}
          </option>
        ))}
      </select>
      <label className="field-label">Invite</label>
      <div className="meeting-invite">
        <label>
          <input type="radio" checked={everyone} onChange={() => setEveryone(true)} /> Everyone in the
          conversation
        </label>
        <label>
          <input type="radio" checked={!everyone} onChange={() => setEveryone(false)} /> Only me
        </label>
      </div>
      {guestsPossible && (
        <>
          <label className="field-label">Password for guests</label>
          <PasswordField
            accountId={modal.accountId}
            value={password}
            onChange={setPassword}
            placeholder={room?.hasPassword ? 'Leave empty to keep the current one' : 'Optional'}
          />
          <p className="help">
            {room?.type === RoomType.Public
              ? 'Guests without an account join by the conversation’s link with this password.'
              : 'With a password, guests without an account can join by the conversation’s link too.'}
          </p>
          {passwordIssue && <p className="error-text">{passwordIssue}</p>}
          {password && (
            <label className="perm-row pw-in-invite">
              <input
                type="checkbox"
                checked={passwordInInvite}
                onChange={(e) => setPasswordInInvite(e.target.checked)}
              />
              Include the password in the invitation
            </label>
          )}
        </>
      )}
      <label className="field-label">Description</label>
      <textarea
        className="input"
        rows={3}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
      />
      <p className="help">The event links to this conversation, so everyone can join the call from it.</p>
    </Modal>
  )
}
