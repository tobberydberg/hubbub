import { useEffect, useState } from 'react'
import { talk, type MailAccount } from '@renderer/api/talk'
import { formatDate, formatEventTime } from '@renderer/lib/calendar-time'
import { setApp, showToast } from '@renderer/store/app'
import { findEvent } from '@renderer/sync/calendar'
import { forwardInvitation, forwardingAccount, forwardMode } from '@renderer/sync/event-forward'
import { mailInvitationState } from '@renderer/sync/mail-invitations'
import { Modal } from '../common/Modal'
import { GuestPicker, type Guest } from './EventDialog'

// Forwarding an event's invitation: to people on this server or anyone by email address. Your own
// meeting gets them as invitees; someone else's invitation is mailed to them from Nextcloud Mail.

const close = (): void => setApp({ modal: null })

export function ForwardInviteDialog({ accountId, eventId }: { accountId: string; eventId: string }) {
  const [event] = useState(() => findEvent(accountId, eventId))
  const mode = event ? forwardMode(accountId, event) : null
  const [to, setTo] = useState<Guest[]>([])
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  // Forwarding someone else's invitation mails it, from one of your Nextcloud Mail accounts
  const [mail, setMail] = useState<{ accounts: MailAccount[]; from?: number; reason?: string } | null>(null)
  useEffect(() => {
    if (mode !== 'mail' || !event) return
    let alive = true
    void mailInvitationState(accountId).then(async (state) => {
      if (!state.available) return alive && setMail({ accounts: [], reason: state.reason })
      const accounts = await talk(accountId)
        .mailAccounts()
        .catch(() => [])
      if (alive) setMail({ accounts, from: forwardingAccount(accounts, event)?.id })
    })
    return () => {
      alive = false
    }
  }, [accountId, event, mode])

  if (!event || !mode) {
    return (
      <Modal title="Forward invite" onClose={close}>
        <p>This invitation can’t be forwarded.</p>
      </Modal>
    )
  }

  const already = new Set(
    [event.organizer, ...event.attendees].flatMap((p) => (p?.email ? [p.email.toLowerCase()] : []))
  )
  const invitedAlready = to.filter((g) => already.has(g.email.toLowerCase()))
  const fresh = to.filter((g) => !already.has(g.email.toLowerCase()))
  const ready = fresh.length > 0 && (mode === 'invite' || mail?.from !== undefined)

  const send = async (): Promise<void> => {
    setSending(true)
    setError(null)
    try {
      const done = await forwardInvitation(accountId, event, fresh, {
        mode,
        note,
        mailAccountId: mail?.from
      })
      showToast(done)
      close()
    } catch (err) {
      setError(`The invitation couldn’t be forwarded: ${err instanceof Error ? err.message : String(err)}`)
      setSending(false)
    }
  }

  const when = `${formatDate(event.start, { weekday: 'long' })}${event.allDay ? '' : `, ${formatEventTime(event)}`}`
  const organizer = event.organizer?.name || event.organizer?.email
  return (
    <Modal
      title="Forward invite"
      onClose={close}
      footer={
        <>
          <button className="btn btn-tertiary" onClick={close}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={!ready || sending} onClick={() => void send()}>
            {sending ? 'Forwarding…' : 'Forward'}
          </button>
        </>
      }
    >
      <div className="event-form forward-invite">
        <div className="forward-invite-event">
          <b>{event.title}</b>
          <span>
            {when}
            {event.recurrenceId ? ' · the whole series' : ''}
          </span>
        </div>

        <label className="field-label">To</label>
        <GuestPicker accountId={accountId} guests={to} onChange={setTo} onError={setError} />
        {invitedAlready.length > 0 && (
          <p className="help">
            {invitedAlready.map((g) => g.name || g.email).join(', ')}{' '}
            {invitedAlready.length === 1 ? 'is' : 'are'} invited already.
          </p>
        )}

        {mode === 'invite' ? (
          <p className="help">
            They’re added to your meeting’s invitees, and Nextcloud sends them the invitation. People on this
            server get it in their calendar.
          </p>
        ) : (
          <>
            {mail && mail.accounts.length > 1 && (
              <>
                <label className="field-label">From</label>
                <select
                  className="input"
                  value={mail.from ?? ''}
                  onChange={(e) => setMail({ ...mail, from: Number(e.target.value) })}
                >
                  {mail.accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.emailAddress}
                    </option>
                  ))}
                </select>
              </>
            )}
            <label className="field-label">Message</label>
            <textarea
              className="input"
              rows={3}
              placeholder="Optional"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            {mail?.reason || (mail && !mail.accounts.length) ? (
              <p className="error-text">
                {mail.reason ?? 'You have no account in Nextcloud Mail.'} Forwarding someone else’s invitation
                sends it by mail from Nextcloud Mail.
              </p>
            ) : (
              <p className="help">
                The invitation is mailed to them from Nextcloud Mail
                {mail?.accounts.length === 1 ? ` (${mail.accounts[0].emailAddress})` : ''}. Their answers go
                to {organizer ?? 'the organizer'}, who then has them among the invitees.
              </p>
            )}
          </>
        )}
        {error && <p className="error-text">{error}</p>}
      </div>
    </Modal>
  )
}
