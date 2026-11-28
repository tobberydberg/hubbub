import { useMemo, useState } from 'react'
import { roomTitle } from '@renderer/lib/rooms'
import { chatKey, setApp, showToast, useApp } from '@renderer/store/app'
import { forwardMessage } from '@renderer/sync/forward'
import { Modal } from '../common/Modal'
import { RoomIcon } from '../sidebar/Sidebar'

// Forwarding a message: pick the conversation it goes to, most recent first.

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
  const rooms = useApp((s) => s.accounts[accountId]?.rooms)
  const self = useApp((s) => s.accounts[accountId]?.user?.displayname)
  const msg = useApp((s) => s.chats[chatKey(accountId, token)]?.byId[messageId])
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
    if (!to || !msg || busy) return
    setBusy(true)
    const ok = await forwardMessage(accountId, msg, to)
    setBusy(false)
    if (!ok) return
    close()
    const name = rooms?.[to] ? roomTitle(rooms[to], self) : 'the conversation'
    showToast(`Forwarded to ${name}`)
  }

  return (
    <Modal title="Forward message" onClose={close}>
      <input
        className="input switcher-input"
        autoFocus
        placeholder="Forward to…"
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
            {r.token === token && <span className="si-sub">this conversation</span>}
          </button>
        ))}
        {!list.length && <div className="empty-state">No conversation matches.</div>}
      </div>
    </Modal>
  )
}
