import { useState } from 'react'
import { Eye, EyeOff, WandSparkles } from 'lucide-react'
import { generatePassword } from '@renderer/sync/meeting-password'

// The password guests need to join a meeting by its link: typed or made up when the meeting is made.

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
