import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCheck, Inbox, PencilLine, Trash2 } from 'lucide-react'
import { NotificationLevel, RoomType, type Room } from '@shared/talk-types'
import { draftsOf, unreadRooms, type ChatDraft } from '@renderer/lib/chat-lists'
import { formatRelative, previewText } from '@renderer/lib/messages'
import { roomTitle } from '@renderer/lib/rooms'
import { setApp, useApp, type AccountState } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { markRoomRead, openRoom, openThread } from '@renderer/sync/actions'
import { RoomIcon } from '../sidebar/Sidebar'

// Unread and Drafts, at the top of the chat's sidebar under Threads: every conversation with unread
// messages, newest first, to open or mark all as read; and the messages you started and didn't send, in a
// conversation or one of its threads, newest first, to go on with or throw away.

/** A conversation's last message as one line: "Anna: The sketches are up" */
function lastLine(r: Room): string {
  const m = r.lastMessage
  if (!m || Array.isArray(m)) return ''
  const who = m.actorDisplayName ? `${m.actorDisplayName.split(' ')[0]}: ` : ''
  return `${who}${previewText(m)}`
}

function ListHeader({ title, sub, children }: { title: string; sub: string; children?: ReactNode }) {
  return (
    <header className="channel-header">
      <div className="ch-main">
        <div className="ch-title-row">
          <span className="ch-title">{title}</span>
        </div>
        <div className="ch-meta">{sub}</div>
      </div>
      {children && <div className="chat-list-actions">{children}</div>}
    </header>
  )
}

/** One conversation in either list: its picture, name, a note beside it, when, and a line of text */
function ListRow({
  account,
  room,
  note,
  at,
  text,
  count,
  onOpen,
  actions
}: {
  account: AccountState
  room: Room
  note?: string
  /** Unix seconds */
  at: number | null
  text: string
  count?: number
  onOpen: () => void
  actions?: ReactNode
}) {
  const name = roomTitle(room, account.user?.displayname)
  return (
    <div
      className={`chat-list-row${count ? ' unread' : ''}`}
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return
        e.preventDefault()
        onOpen()
      }}
    >
      <span className="chat-list-icon">
        <RoomIcon accountId={account.info.id} room={room} size={28} />
      </span>
      <span className="chat-list-body">
        <span className="chat-list-head">
          <b className="chat-list-name">{name}</b>
          {note && <span className="chat-list-note">{note}</span>}
          {at !== null && <span className="chat-list-time">{formatRelative(at)}</span>}
        </span>
        <span className="chat-list-text">{text}</span>
      </span>
      {count ? <span className="sidebar-badge chat-list-count">{count > 99 ? '99+' : count}</span> : null}
      {actions}
    </div>
  )
}

export function UnreadView({ account }: { account: AccountState }) {
  const { t } = useTranslation('chat')
  const accountId = account.info.id
  const showArchived = usePrefs((s) => s.showArchived)
  const rooms = unreadRooms(Object.values(account.rooms), showArchived)
  const markAll = (): void => {
    for (const r of rooms) void markRoomRead(accountId, r.token)
  }
  return (
    <main className="center">
      <ListHeader title={t('chatLists.unread.title')} sub={t('chatLists.unread.subtitle')}>
        <button
          className="btn btn-tertiary small"
          disabled={!rooms.length}
          onClick={markAll}
          title={t('chatLists.unread.markAllTitle')}
        >
          <CheckCheck size={14} /> {t('threads.markAll')}
        </button>
      </ListHeader>
      <div className="threads-view chat-list">
        {!rooms.length ? (
          <div className="empty-state">
            <Inbox size={48} />
            <h2>{t('chatLists.unread.none')}</h2>
            <p>{t('threads.caughtUp')}</p>
          </div>
        ) : (
          rooms.map((r) => (
            <ListRow
              key={r.token}
              account={account}
              room={r}
              note={
                r.type === RoomType.OneToOne
                  ? t('chatLists.direct')
                  : t('chatLists.unread.new', { count: r.unreadMessages })
              }
              at={r.lastActivity || null}
              text={lastLine(r)}
              count={r.notificationLevel === NotificationLevel.Never ? undefined : r.unreadMessages}
              onOpen={() => openRoom(accountId, r.token)}
            />
          ))
        )}
      </div>
    </main>
  )
}

/** Opens where a draft was written: its conversation, and its thread on the right */
function openDraft(accountId: string, d: ChatDraft): void {
  openRoom(accountId, d.token)
  if (d.rootId !== null) openThread(accountId, d.token, d.rootId)
}

/** Throws a draft away, with the mentions picked into it */
function deleteDraft(key: string): void {
  setApp((s) => {
    delete s.drafts[key]
    delete s.draftMentions[key]
  })
}

export function DraftsView({ account }: { account: AccountState }) {
  const { t } = useTranslation(['chat', 'common'])
  const accountId = account.info.id
  const drafts = useApp((s) => s.drafts)
  const times = useApp((s) => s.draftTimes)
  // Drafts of conversations you're no longer in are left out
  const list = draftsOf(accountId, drafts, times).filter((d) => account.rooms[d.token])
  return (
    <main className="center">
      <ListHeader title={t('chatLists.drafts.title')} sub={t('chatLists.drafts.subtitle')} />
      <div className="threads-view chat-list">
        {!list.length ? (
          <div className="empty-state">
            <PencilLine size={48} />
            <h2>{t('chatLists.drafts.none')}</h2>
            <p>{t('chatLists.drafts.noneHelp')}</p>
          </div>
        ) : (
          list.map((d) => {
            const room = account.rooms[d.token]
            return (
              <ListRow
                key={d.key}
                account={account}
                room={room}
                note={
                  d.rootId !== null
                    ? t('chatLists.drafts.inThread')
                    : room.type === RoomType.OneToOne
                      ? t('chatLists.direct')
                      : undefined
                }
                at={d.at === null ? null : Math.floor(d.at / 1000)}
                text={d.text}
                onOpen={() => openDraft(accountId, d)}
                actions={
                  <button
                    className="icon-btn chat-list-delete"
                    title={t('chatLists.drafts.delete')}
                    aria-label={t('chatLists.drafts.delete')}
                    onClick={(e) => {
                      e.stopPropagation()
                      deleteDraft(d.key)
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                }
              />
            )
          })
        )}
      </div>
    </main>
  )
}
