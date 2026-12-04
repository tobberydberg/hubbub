import { useEffect, useState } from 'react'
import { Copy, Eye, EyeOff, WandSparkles } from 'lucide-react'
import { RoomType } from '@shared/talk-types'
import type { CalendarEvent } from '@renderer/lib/caldav'
import { invitePasswordIn, mentionsPassword } from '@renderer/lib/meeting-password'
import { useApp } from '@renderer/store/app'
import { copyText } from '@renderer/sync/actions'
import { eventOfRoom } from '@renderer/sync/meeting-info'
import { generatePassword, keptPassword, useKept } from '@renderer/sync/meeting-password'

// The password guests need to join a meeting by its link: typed or made up when the meeting is made, and
// shown again to its moderators (Talk keeps only a hash: Hubbub shows the ones it set, kept on this
// computer, or the one the invitation gives).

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

/** A meeting's password for its moderators: masked, shown on asking, copied; or why it can't be */
export function GuestPasswordView({
  accountId,
  token,
  event
}: {
  accountId: string
  token: string
  /** The meeting's event, when there is one: its invitation may give the password */
  event?: CalendarEvent
}) {
  const room = useApp((s) => s.accounts[accountId]?.rooms[token])
  const kept = useKept(accountId, token)
  const description = (event ?? eventOfRoom(accountId, token))?.description
  const fromInvite = invitePasswordIn(description)
  const [shown, setShown] = useState<string | null>(null)
  // A new password (or none) is shown masked again
  useEffect(() => setShown(null), [kept?.at, fromInvite])

  if (!room) return null
  if (room.type !== RoomType.Public)
    return <p className="pw-view-note">Only members can join: guests can’t use the link.</p>
  if (!room.hasPassword) return <p className="pw-view-note">No password: anyone with the link can join.</p>

  /** The password: the kept one, else the invitation's */
  const read = async (): Promise<string | null> =>
    (kept ? await keptPassword(accountId, token) : null) ?? fromInvite ?? null

  if (!kept && !fromInvite)
    return <p className="pw-view-note">Set elsewhere: Hubbub can’t show it. You can set a new one.</p>
  const inInvite = fromInvite !== undefined || (!mentionsPassword(description) && !!kept?.invite)
  return (
    <div className="pw-view">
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
          : event || eventOfRoom(accountId, token)
            ? 'The invitation says to ask you for it.'
            : 'Guests need it to join by the link.'}
      </p>
    </div>
  )
}
