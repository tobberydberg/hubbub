import { useEffect, useMemo, useState } from 'react'
import { LoaderCircle, MessagesSquare } from 'lucide-react'
import type { MailSummary } from '@shared/mail'
import { roomTitle } from '@renderer/lib/rooms'
import { hasFeature, useApp } from '@renderer/store/app'
import { useMail } from '@renderer/store/mail'
import { discussInChat, threadPeople, type ThreadPerson } from '@renderer/sync/discuss'
import { Modal } from '../common/Modal'

// Discuss in chat: a mail thread taken to a conversation, a new one (named after the subject) or one there
// is, with the people in the thread added (server users) or invited by mail (everyone else).

const close = (): void => useMail.setState((s) => void (s.discuss = null))

export function DiscussInChat() {
  const discuss = useMail((s) => s.discuss)
  if (!discuss) return null
  return <DiscussDialog accountId={discuss.accountId} messages={discuss.messages} />
}

function DiscussDialog({ accountId, messages }: { accountId: string; messages: MailSummary[] }) {
  const rooms = useApp((s) => s.accounts[accountId]?.rooms)
  const self = useApp((s) => s.accounts[accountId]?.user?.displayname)
  const pins = useApp((s) => hasFeature(s.accounts[accountId], 'pinned-messages'))
  const subject = messages[messages.length - 1]?.subject.replace(/^((re|fwd?|aw|sv|vs):\s*)+/i, '') ?? ''
  const [mode, setMode] = useState<'new' | 'existing'>('new')
  const [name, setName] = useState(subject)
  const [token, setToken] = useState('')
  const [query, setQuery] = useState('')
  const [people, setPeople] = useState<ThreadPerson[] | null>(null)
  const [left, setLeft] = useState<Set<string>>(new Set())
  const [attach, setAttach] = useState(true)
  const [pin, setPin] = useState(true)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void threadPeople(accountId, messages)
      .then(setPeople)
      .catch(() => setPeople([]))
  }, [accountId, messages])

  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    return Object.values(rooms ?? {})
      .filter((r) => !r.isArchived && r.readOnly !== 1)
      .filter((r) => !q || roomTitle(r, self).toLowerCase().includes(q))
      .sort((a, b) => b.lastActivity - a.lastActivity)
      .slice(0, 30)
  }, [rooms, query, self])

  const chosen = (people ?? []).filter((p) => !left.has(p.email))
  const guests = chosen.filter((p) => !p.userId)
  const ready = mode === 'new' ? !!name.trim() : !!token
  const start = async (): Promise<void> => {
    setBusy(true)
    const done = await discussInChat(accountId, messages, {
      ...(mode === 'existing' ? { token } : {}),
      name,
      people: chosen,
      attach,
      pin
    })
    setBusy(false)
    if (done) close()
  }

  return (
    <Modal
      title="Discuss in chat"
      onClose={close}
      footer={
        <>
          <button className="btn btn-tertiary" onClick={close}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            disabled={!ready || busy || !people}
            onClick={() => void start()}
          >
            <MessagesSquare size={16} /> Start the discussion
          </button>
        </>
      }
    >
      <div className="discuss">
        <div className="event-scope" role="radiogroup" aria-label="Where">
          <button role="radio" aria-checked={mode === 'new'} onClick={() => setMode('new')}>
            A new conversation
          </button>
          <button role="radio" aria-checked={mode === 'existing'} onClick={() => setMode('existing')}>
            One there is
          </button>
        </div>
        {mode === 'new' ? (
          <label className="discuss-field">
            <span>Name</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
        ) : (
          <div className="discuss-rooms">
            <input
              className="input"
              placeholder="Find a conversation"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="discuss-room-list">
              {list.map((r) => (
                <button
                  key={r.token}
                  className={`discuss-room${r.token === token ? ' on' : ''}`}
                  onClick={() => setToken(r.token)}
                >
                  {roomTitle(r, self)}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="discuss-label">People in the mail</div>
        {!people ? (
          <p className="hub-empty">
            <LoaderCircle size={14} className="spin" /> Looking them up…
          </p>
        ) : !people.length ? (
          <p className="hub-empty">Nobody else is in this mail.</p>
        ) : (
          people.map((p) => (
            <label key={p.email} className="discuss-person">
              <input
                type="checkbox"
                checked={!left.has(p.email)}
                onChange={(e) =>
                  setLeft((l) => {
                    const next = new Set(l)
                    if (e.target.checked) next.delete(p.email)
                    else next.add(p.email)
                    return next
                  })
                }
              />
              <span className="discuss-person-name">{p.name || p.email}</span>
              <span className="hub-muted">{p.userId ? 'added' : 'invited by mail, as a guest'}</span>
            </label>
          ))
        )}
        {guests.length > 0 && (
          <p className="hub-muted">
            Guests get a mail with the conversation’s link, so the conversation is open to anyone with the
            link.
          </p>
        )}
        <label className="discuss-person">
          <input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} />
          <span>Share the mail in it, as an .eml file</span>
        </label>
        {pins && attach && (
          <label className="discuss-person">
            <input type="checkbox" checked={pin} onChange={(e) => setPin(e.target.checked)} />
            <span>Pin it</span>
          </label>
        )}
      </div>
    </Modal>
  )
}
