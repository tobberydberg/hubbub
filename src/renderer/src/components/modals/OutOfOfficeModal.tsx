import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { setApp, useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { absentToday, loadOwnAbsence } from '@renderer/sync/absence'
import {
  endOutOfOffice,
  isoDay,
  mailReplyWay,
  oooPlanOf,
  saveOutOfOffice,
  type OooParts
} from '@renderer/sync/out-of-office'
import { usePeopleSearch } from '@renderer/sync/people'
import { Avatar } from '../common/Avatar'
import { Modal } from '../common/Modal'
import { dateLocale } from '@renderer/lib/locale'

// Out of office in one step: the days you're away, a short message shown like a status, a longer one
// for people who write to you, and who to contact instead; and, ticked, a mail auto-reply, Do not
// disturb, and the days blocked in your calendar. "End now" takes back everything Hubbub set.

const close = (): void => setApp({ modal: null })

const shortDay = (day: string): string =>
  new Date(`${day}T12:00:00`).toLocaleDateString(dateLocale(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short'
  })

export function OutOfOfficeModal({ accountId }: { accountId: string }) {
  const own = useApp((s) => s.accounts[accountId]?.ownAbsence)
  const supported = useApp((s) => s.accounts[accountId]?.absenceSupported !== false)
  const selfId = useApp((s) => s.accounts[accountId]?.info.userId)
  const plan = usePrefs((s) => s.oooPlans[accountId])
  const [loaded, setLoaded] = useState(own !== undefined)
  const [firstDay, setFirstDay] = useState(own?.firstDay ?? plan?.firstDay ?? isoDay(new Date()))
  const [lastDay, setLastDay] = useState(
    own?.lastDay ?? plan?.lastDay ?? isoDay(new Date(Date.now() + 7 * 86_400_000))
  )
  const [status, setStatus] = useState(own?.status ?? plan?.message ?? '')
  const [message, setMessage] = useState(own?.message ?? '')
  const [replacement, setReplacement] = useState<{ id: string; name: string } | null>(
    own?.replacementUserId
      ? { id: own.replacementUserId, name: own.replacementUserDisplayName ?? own.replacementUserId }
      : null
  )
  const [parts, setParts] = useState<OooParts>(plan?.parts ?? { mail: true, status: true, calendar: true })
  const [mailWay, setMailWay] = useState<'nextcloud' | 'sieve' | null>(null)
  const [query, setQuery] = useState('')
  const [saving, setSaving] = useState(false)
  const { people } = usePeopleSearch(accountId, query)

  useEffect(() => {
    void mailReplyWay(accountId).then(setMailWay)
  }, [accountId])

  // Fill in what is set on the server once it's known
  useEffect(() => {
    if (loaded) return
    void loadOwnAbsence(accountId).then(() => {
      const a = useApp.getState().accounts[accountId]?.ownAbsence
      if (a) {
        setFirstDay(a.firstDay)
        setLastDay(a.lastDay)
        setStatus(a.status)
        setMessage(a.message)
        if (a.replacementUserId) {
          setReplacement({
            id: a.replacementUserId,
            name: a.replacementUserDisplayName ?? a.replacementUserId
          })
        }
      }
      setLoaded(true)
    })
  }, [accountId, loaded])

  const valid = !!firstDay && !!lastDay && firstDay <= lastDay && !!status.trim() && !!message.trim()
  const matches = query.trim() ? people.filter((p) => p.id !== selfId).slice(0, 5) : []
  const active = !!own || !!oooPlanOf(accountId)

  const save = async (): Promise<void> => {
    if (!valid || saving) return
    setSaving(true)
    const ok = await saveOutOfOffice(accountId, {
      firstDay,
      lastDay,
      status: status.trim(),
      message: message.trim(),
      replacement: supported ? replacement : null,
      parts: { ...parts, mail: parts.mail && !!mailWay }
    })
    setSaving(false)
    if (ok) close()
  }

  const tick = (key: keyof OooParts, title: string, sub: string, locked = false) => (
    <label className={`ooo-part${locked ? ' locked' : ''}`}>
      <input
        type="checkbox"
        checked={locked || parts[key]}
        disabled={locked}
        onChange={(e) => setParts({ ...parts, [key]: e.target.checked })}
      />
      <span>
        <span className="ooo-part-title">{title}</span>
        <span className="ooo-part-sub">{sub}</span>
      </span>
    </label>
  )

  return (
    <Modal
      title="Out of office"
      onClose={close}
      footer={
        <>
          {active && (
            <button
              className="btn btn-tertiary status-clear-btn"
              disabled={saving}
              onClick={async () => {
                setSaving(true)
                const ok = await endOutOfOffice(accountId)
                setSaving(false)
                if (ok) close()
              }}
            >
              End now
            </button>
          )}
          <button className="btn btn-tertiary" onClick={close}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            disabled={!valid || saving || !loaded}
            onClick={() => void save()}
          >
            {saving ? 'Saving…' : active ? 'Save changes' : 'Set out of office'}
          </button>
        </>
      }
    >
      {own ? (
        <p className="ooo-now">
          {absentToday(own)
            ? `You’re out of office until ${shortDay(own.lastDay)}.`
            : `You’ll be out of office from ${shortDay(own.firstDay)} to ${shortDay(own.lastDay)}.`}
          {plan && (
            <>
              {' '}
              Hubbub also set{' '}
              {[
                (plan.ncMail || plan.sieveRule) && 'the mail reply',
                (plan.statusSet || plan.statusPending) && 'your status',
                plan.eventHref && 'the calendar'
              ]
                .filter(Boolean)
                .join(', ') || 'nothing more'}
              .
            </>
          )}
        </p>
      ) : (
        <p className="help ooo-intro">
          While you’re away, people who write to you in Talk see your message, and who to contact instead.
        </p>
      )}
      <div className="ooo-days">
        <label>
          <span className="field-label">First day</span>
          <input
            className="input"
            type="date"
            value={firstDay}
            onChange={(e) => {
              setFirstDay(e.target.value)
              if (lastDay < e.target.value) setLastDay(e.target.value)
            }}
          />
        </label>
        <label>
          <span className="field-label">Last day</span>
          <input
            className="input"
            type="date"
            value={lastDay}
            min={firstDay}
            onChange={(e) => setLastDay(e.target.value)}
          />
        </label>
      </div>

      <label className="field-label">Short message</label>
      <input
        className="input"
        placeholder="For example: On vacation"
        maxLength={100}
        value={status}
        onChange={(e) => setStatus(e.target.value)}
      />

      <label className="field-label">Message</label>
      <textarea
        className="input"
        rows={4}
        placeholder="For example: I’m away until 3 December. For anything urgent, contact Carol."
        value={message}
        onChange={(e) => setMessage(e.target.value)}
      />

      {supported && (
        <>
          <label className="field-label">Contact instead (optional)</label>
          {replacement ? (
            <div className="ooo-replacement">
              <Avatar accountId={accountId} userId={replacement.id} name={replacement.name} size={24} />
              <span>{replacement.name}</span>
              <button className="icon-btn small" title="Remove" onClick={() => setReplacement(null)}>
                <X size={15} />
              </button>
            </div>
          ) : (
            <div className="guest-picker">
              <input
                className="input"
                placeholder="Search for a colleague"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {matches.length > 0 && (
                <div className="guest-results">
                  {matches.map((p) => (
                    <button
                      key={p.id}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setReplacement({ id: p.id, name: p.name })
                        setQuery('')
                      }}
                    >
                      <Avatar accountId={accountId} userId={p.id} name={p.name} size={24} />
                      <span>{p.name}</span>
                      {p.subline && <span className="sub">{p.subline}</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      <div className="field-label">While you’re away</div>
      <div className="ooo-parts">
        {mailWay &&
          tick(
            'mail',
            'Reply to mail automatically',
            mailWay === 'nextcloud'
              ? 'With the message above, by Nextcloud Mail, on these days only.'
              : 'With the message above, by a rule on your mail server, on these days only.'
          )}
        {tick(
          'status',
          'Do not disturb, with the short message',
          supported
            ? 'Nextcloud sets it on the first day and takes it back after the last; Hubbub sets it at once when you’re away already.'
            : 'Hubbub sets it on the first day (while it runs) and takes it back after the last.'
        )}
        {supported
          ? tick(
              'calendar',
              'The days blocked in your calendar',
              'Nextcloud adds an all-day event to your default calendar.',
              true
            )
          : tick(
              'calendar',
              'Block the days in your calendar',
              'An all-day busy event in your default calendar.'
            )}
      </div>
    </Modal>
  )
}
