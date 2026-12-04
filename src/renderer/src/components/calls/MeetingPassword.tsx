import { useEffect, useState, type FormEvent } from 'react'
import { create } from 'zustand'
import { Copy, Eye, EyeOff, Mail, WandSparkles } from 'lucide-react'
import { RoomType } from '@shared/talk-types'
import type { CalendarEvent } from '@renderer/lib/caldav'
import { errorText } from '@renderer/lib/connection'
import {
  invitationOutOfDate,
  invitePasswordIn,
  mentionsPassword,
  passwordProblem
} from '@renderer/lib/meeting-password'
import { showToast, useApp } from '@renderer/store/app'
import { allCalendars, useCalendar } from '@renderer/store/calendar'
import { copyText } from '@renderer/sync/actions'
import { mayChange, useCalendarAccess } from '@renderer/sync/calendar-access'
import { updateInvitationPassword } from '@renderer/sync/calendar-edit'
import { eventOfRoom } from '@renderer/sync/meeting-info'
import {
  generatePassword,
  keptPassword,
  passwordsForced,
  removeGuestPassword,
  setGuestPassword,
  useKept
} from '@renderer/sync/meeting-password'

// The password guests need to join a meeting by its link: typed or made up when the meeting is made;
// shown again to its moderators (Talk keeps only a hash: Hubbub shows the ones it set, kept on this
// computer, or the one the invitation gives); and added, changed or removed later, with the invitation
// brought up to date when it gave the old one. Changing it doesn't drop anyone already in the call.

/** A password to type, shown or hidden, or made up with Generate (shown then, to note it down) */
export function PasswordField({
  accountId,
  value,
  onChange,
  required,
  placeholder,
  autoFocus,
  disabled
}: {
  accountId: string
  value: string
  onChange: (password: string) => void
  required?: boolean
  placeholder?: string
  autoFocus?: boolean
  disabled?: boolean
}) {
  const [shown, setShown] = useState(false)
  const [making, setMaking] = useState(false)
  const generate = async (): Promise<void> => {
    setMaking(true)
    onChange(await generatePassword(accountId))
    setShown(true)
    setMaking(false)
  }
  return (
    <div className="pw-field">
      <input
        className="input"
        type={shown ? 'text' : 'password'}
        autoComplete="new-password"
        spellCheck={false}
        aria-label="Password for guests"
        placeholder={placeholder ?? (required ? 'Required' : 'Optional')}
        autoFocus={autoFocus}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        type="button"
        className="icon-btn pw-eye"
        title={shown ? 'Hide the password' : 'Show the password'}
        aria-pressed={shown}
        disabled={disabled}
        onClick={() => setShown(!shown)}
      >
        {shown ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
      <button
        type="button"
        className="btn btn-tertiary small pw-generate"
        title="Make up a strong password"
        disabled={disabled || making}
        onClick={() => void generate()}
      >
        <WandSparkles size={14} /> Generate
      </button>
    </div>
  )
}

const MASK = '•'.repeat(10)

/**
 * The invitation to bring up to date after a change (what it says now, and what it should say), per
 * meeting: kept outside the views, which may be drawn anew meanwhile (the calendar reloading)
 */
interface Offer {
  text: string
  password: string | null
  include: boolean
}
const useOffers = create<Record<string, Offer | null>>(() => ({}))

/**
 * A meeting's password for its moderators: masked, shown on asking and copied, or why it can't be; with
 * `editable`, also added, changed and removed. `editing` opens the form at once (guest access being
 * turned on where the server wants a password); `onDone` is told when it closes.
 */
export function GuestPassword({
  accountId,
  token,
  event,
  editable,
  editing: editingFirst,
  onDone
}: {
  accountId: string
  token: string
  /** The meeting's event, when there is one: its invitation may give the password */
  event?: CalendarEvent
  editable?: boolean
  editing?: boolean
  onDone?: () => void
}) {
  const account = useApp((s) => s.accounts[accountId])
  const room = account?.rooms[token]
  const known = useKept(accountId, token)
  // Set again elsewhere since: nothing kept, and the invitation's is the old one
  const elsewhere = !!known?.elsewhere
  const kept = elsewhere ? undefined : known
  const calendars = useCalendar((s) => s.accounts[accountId])
  const access = useCalendarAccess(accountId)
  const meeting = event ?? eventOfRoom(accountId, token)
  const description = meeting?.description
  const fromInvite = elsewhere ? undefined : invitePasswordIn(description)
  const forced = passwordsForced(account)
  // The organizer can bring the invitation up to date (Nextcloud then sends it to everyone invited)
  const organizes =
    !!meeting &&
    (!meeting.organizer || meeting.organizer.isMe) &&
    !!allCalendars(calendars).find((c) => c.href === meeting.calendarHref)?.writable &&
    mayChange(access)
  const [shown, setShown] = useState<string | null>(null)
  const [editing, setEditing] = useState(!!editingFirst)
  const [value, setValue] = useState('')
  const [include, setInclude] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const offer = useOffers((s) => s[`${accountId}/${token}`] ?? null)
  const setOffer = (o: Offer | null): void => useOffers.setState({ [`${accountId}/${token}`]: o })
  // A new password (or none) is shown masked again
  useEffect(() => setShown(null), [kept?.at, fromInvite])
  useEffect(() => setEditing(!!editingFirst), [editingFirst])

  if (!room) return null
  const isPublic = room.type === RoomType.Public
  const has = isPublic && !!room.hasPassword
  const canEdit = !!editable && (room.type === RoomType.Group || isPublic)
  const inInvite = fromInvite !== undefined || (!mentionsPassword(description) && !!kept?.invite)

  /** The password: the kept one, else the invitation's */
  const read = async (): Promise<string | null> =>
    (kept ? await keptPassword(accountId, token) : null) ?? fromInvite ?? null

  const startEditing = (): void => {
    setValue('')
    setInclude(inInvite)
    setError(null)
    setOffer(null)
    setEditing(true)
  }
  const close = (): void => {
    setEditing(false)
    setValue('')
    setError(null)
    onDone?.()
  }
  /** After a change: offer to bring the organizer's invitation up to date when it no longer fits */
  const offerUpdate = (password: string | null, inIt: boolean): void => {
    const text = organizes ? invitationOutOfDate(description, password, inIt) : null
    setOffer(text ? { text, password, include: inIt } : null)
  }

  const save = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    const problem = passwordProblem(value)
    if (problem) return setError(problem)
    setBusy(true)
    setError(null)
    try {
      await setGuestPassword(accountId, token, value, include)
      showToast(has ? 'Password changed' : 'Guests can join with the link and the password')
      const password = value
      close()
      offerUpdate(password, include)
    } catch (err) {
      setError(`The password wasn’t accepted: ${errorText(err)}`)
    }
    setBusy(false)
  }

  const remove = async (): Promise<void> => {
    setBusy(true)
    try {
      await removeGuestPassword(accountId, token)
      showToast('Guests join without a password now')
      offerUpdate(null, false)
    } catch (err) {
      showToast(`Removing the password didn’t work: ${errorText(err)}`, 'error')
    }
    setBusy(false)
  }

  const update = async (): Promise<void> => {
    if (!offer || !meeting) return
    setBusy(true)
    if (await updateInvitationPassword(accountId, meeting, offer.password, offer.include)) setOffer(null)
    setBusy(false)
  }

  return (
    <div className="pw-view">
      {!isPublic && !editing && (
        <p className="pw-view-note">Only members can join: guests can’t use the link.</p>
      )}
      {isPublic && !has && !editing && (
        <p className="pw-view-note">No password: anyone with the link can join.</p>
      )}
      {has && !kept && !fromInvite && (
        <p className="pw-view-note">Set elsewhere: Hubbub can’t show it. You can set a new one.</p>
      )}
      {has && (kept || fromInvite) && (
        <>
          <div className="pw-view-row">
            <span className={`pw-value${shown ? ' shown' : ''}`} aria-label="Password for guests">
              {shown ?? MASK}
            </span>
            <button
              className="icon-btn pw-eye"
              title={shown ? 'Hide the password' : 'Show the password'}
              aria-pressed={!!shown}
              onClick={() => void (shown ? setShown(null) : read().then(setShown))}
            >
              {shown ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
            <button
              className="btn btn-tertiary small pw-copy"
              onClick={() =>
                void read().then((pw) => {
                  if (pw) void copyText(pw, 'Password copied')
                })
              }
            >
              <Copy size={14} /> Copy
            </button>
          </div>
          <p className="pw-view-note">
            {inInvite
              ? 'The invitation gives it to guests.'
              : meeting
                ? 'The invitation says to ask you for it.'
                : 'Guests need it to join by the link.'}
          </p>
        </>
      )}
      {canEdit && !editing && (
        <div className="pw-actions">
          <button className="btn btn-tertiary small" disabled={busy} onClick={startEditing}>
            {has ? 'Change…' : isPublic ? 'Add a password…' : 'Let guests join with a password…'}
          </button>
          {has && !forced && (
            <button className="btn btn-tertiary small" disabled={busy} onClick={() => void remove()}>
              Remove
            </button>
          )}
        </div>
      )}
      {editing && (
        <form className="pw-edit" onSubmit={(e) => void save(e)}>
          <PasswordField
            accountId={accountId}
            value={value}
            onChange={(v) => {
              setValue(v)
              setError(null)
            }}
            required
            placeholder={has ? 'New password' : 'Password'}
            autoFocus
            disabled={busy}
          />
          {(organizes || !meeting) && (
            <label className="perm-row pw-in-invite">
              <input type="checkbox" checked={include} onChange={(e) => setInclude(e.target.checked)} />
              {meeting
                ? 'Include the password in the invitation'
                : 'Include the password in copied meeting details'}
            </label>
          )}
          {!isPublic && (
            <p className="pw-view-note">Guests without an account can then join by the link with it.</p>
          )}
          {has && room.hasCall && <p className="pw-view-note">Everyone already in the call stays in it.</p>}
          {error && <p className="error-text">{error}</p>}
          <div className="pw-actions">
            <button type="button" className="btn btn-tertiary small" disabled={busy} onClick={close}>
              Cancel
            </button>
            <button className="btn btn-primary small" disabled={!value || busy}>
              {has ? 'Change' : 'Set'}
            </button>
          </div>
        </form>
      )}
      {offer && (
        <div className="pw-offer">
          <Mail size={14} />
          <div>
            <p>{offer.text}</p>
            <p className="pw-view-note">
              {meeting?.attendees.some((a) => !a.isMe)
                ? 'Updating it sends the new invitation to everyone invited.'
                : 'Update the event’s description to match.'}
            </p>
            <div className="pw-actions">
              <button className="btn btn-tertiary small" disabled={busy} onClick={() => setOffer(null)}>
                Not now
              </button>
              <button className="btn btn-primary small" disabled={busy} onClick={() => void update()}>
                Update the invitation
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
