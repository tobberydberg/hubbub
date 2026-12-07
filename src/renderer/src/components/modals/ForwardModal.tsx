import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { roomTitle } from '@renderer/lib/rooms'
import { chatKey, setApp, showToast, useApp } from '@renderer/store/app'
import { forwardMessage } from '@renderer/sync/forward'
import { Modal } from '../common/Modal'
import { RoomIcon } from '../sidebar/Sidebar'

// Picking a conversation, most recent first: to forward a message to, or to share a file, a note or a
// whiteboard in.

const close = (): void => setApp({ modal: null })

export function ForwardModal({
  accountId,
  token,
  messageId
}: {
  accountId: string
  token: string
  messageId: number
}) {
  const { t } = useTranslation('modals')
  const msg = useApp((s) => s.chats[chatKey(accountId, token)]?.byId[messageId])
  return (
    <PickConversationModal
      accountId={accountId}
      title={t('forward.title')}
      placeholder={t('forward.placeholder')}
      current={token}
      onPick={async (to, name) => {
        if (!msg || !(await forwardMessage(accountId, msg, to))) return false
        showToast(t('forward.done', { name }))
        return true
      }}
    />
  )
}

/** A conversation to do something in; `onPick` resolves false to keep the list open */
export function PickConversationModal({
  accountId,
  title,
  placeholder,
  current,
  onPick
}: {
  accountId: string
  title: string
  placeholder: string
  /** The conversation open now, marked as such */
  current?: string
  onPick: (token: string, name: string) => Promise<boolean | void>
}) {
  const { t } = useTranslation('modals')
  const rooms = useApp((s) => s.accounts[accountId]?.rooms)
  const self = useApp((s) => s.accounts[accountId]?.user?.displayname)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const [busy, setBusy] = useState(false)

  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    return Object.values(rooms ?? {})
      .filter((r) => !r.isArchived && r.readOnly !== 1)
      .filter((r) => !q || roomTitle(r, self).toLowerCase().includes(q) || r.name.toLowerCase().includes(q))
      .sort((a, b) => b.lastActivity - a.lastActivity)
      .slice(0, 40)
  }, [rooms, query, self])

  const choose = async (to: string | undefined): Promise<void> => {
    if (!to || busy) return
    setBusy(true)
    const name = rooms?.[to] ? roomTitle(rooms[to], self) : t('forward.theConversation')
    const ok = await onPick(to, name).catch(() => false)
    setBusy(false)
    if (ok !== false) close()
  }

  return (
    <Modal title={title} onClose={close}>
      <input
        className="input switcher-input"
        autoFocus
        placeholder={placeholder}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setIndex(0)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setIndex((i) => Math.min(i + 1, list.length - 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setIndex((i) => Math.max(i - 1, 0))
          } else if (e.key === 'Enter') {
            void choose(list[index]?.token)
          }
        }}
      />
      <div className="switcher-list">
        {list.map((r, i) => (
          <button
            key={r.token}
            className={`switcher-item${i === index ? ' selected' : ''}`}
            disabled={busy}
            onMouseEnter={() => setIndex(i)}
            onClick={() => void choose(r.token)}
          >
            <RoomIcon accountId={accountId} room={r} />
            <span className="si-name">{roomTitle(r, self)}</span>
            {r.token === current && <span className="si-sub">{t('forward.current')}</span>}
          </button>
        ))}
        {!list.length && <div className="empty-state">{t('forward.none')}</div>}
      </div>
    </Modal>
  )
}
