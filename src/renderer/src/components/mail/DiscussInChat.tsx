import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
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
  const { t } = useTranslation(['mail', 'common'])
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
      title={t('discuss.title')}
      onClose={close}
      footer={
        <>
          <button className="btn btn-tertiary" onClick={close}>
            {t('common:actions.cancel')}
          </button>
          <button
            className="btn btn-primary"
            disabled={!ready || busy || !people}
            onClick={() => void start()}
          >
            <MessagesSquare size={16} /> {t('discuss.start')}
          </button>
        </>
      }
    >
      <div className="discuss">
        <div className="event-scope" role="radiogroup" aria-label={t('discuss.where')}>
          <button role="radio" aria-checked={mode === 'new'} onClick={() => setMode('new')}>
            {t('discuss.newConversation')}
          </button>
          <button role="radio" aria-checked={mode === 'existing'} onClick={() => setMode('existing')}>
            {t('discuss.existingConversation')}
          </button>
        </div>
        {mode === 'new' ? (
          <label className="discuss-field">
            <span>{t('discuss.name')}</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
        ) : (
          <div className="discuss-rooms">
            <input
              className="input"
              placeholder={t('discuss.findConversation')}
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
        <div className="discuss-label">{t('discuss.people')}</div>
        {!people ? (
          <p className="hub-empty">
            <LoaderCircle size={14} className="spin" /> {t('discuss.lookingUp')}
          </p>
        ) : !people.length ? (
          <p className="hub-empty">{t('discuss.nobody')}</p>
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
              <span className="hub-muted">{p.userId ? t('discuss.added') : t('discuss.invitedAsGuest')}</span>
            </label>
          ))
        )}
        {guests.length > 0 && <p className="hub-muted">{t('discuss.guestsNote')}</p>}
        <label className="discuss-person">
          <input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} />
          <span>{t('discuss.shareEml')}</span>
        </label>
        {pins && attach && (
          <label className="discuss-person">
            <input type="checkbox" checked={pin} onChange={(e) => setPin(e.target.checked)} />
            <span>{t('discuss.pin')}</span>
          </label>
        )}
      </div>
    </Modal>
  )
}
