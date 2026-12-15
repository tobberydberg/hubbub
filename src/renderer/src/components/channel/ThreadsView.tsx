import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCheck, MessageCircle, MessagesSquare } from 'lucide-react'
import { formatRelative, previewText } from '@renderer/lib/messages'
import { chatKey, useApp, type AccountState } from '@renderer/store/app'
import { openThread } from '@renderer/sync/actions'
import { applyMessages } from '@renderer/sync/chat'
import {
  markThreadSeen,
  refreshSubscribedThreads,
  scanRecentConversations,
  useThreads,
  type ThreadEntry
} from '@renderer/sync/threads'
import { Avatar } from '../common/Avatar'
import { FollowButton } from './Post'
import { paced } from '@renderer/sync/pace'

const REFRESH_INTERVAL = 60_000

/** Mattermost-style "Threads" view: threads the user follows, across all conversations of a server. */
export function ThreadsView({ account }: { account: AccountState }) {
  const { t } = useTranslation('chat')
  const accountId = account.info.id
  const [tab, setTab] = useState<'all' | 'unread'>('all')
  const [scanning, setScanning] = useState(true)
  const rhs = useApp((s) => s.rhs)
  const threads = useThreads(account).filter((t) => t.following)
  const unread = threads.filter((t) => t.unread)
  const shown = tab === 'unread' ? unread : threads

  useEffect(() => {
    let cancelled = false
    const refresh = (): Promise<void> =>
      Promise.all([refreshSubscribedThreads(accountId), scanRecentConversations(accountId)]).then(() => {
        if (!cancelled) setScanning(false)
      })
    void refresh()
    // Less often while nobody looks
    const timer = setInterval(
      paced(() => void refresh()),
      REFRESH_INTERVAL
    )
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [accountId])

  const open = (thread: ThreadEntry): void => {
    const known = [thread.root, thread.last].filter((m): m is NonNullable<typeof m> => !!m)
    applyMessages(chatKey(accountId, thread.token), known)
    openThread(accountId, thread.token, thread.rootId)
  }

  const markAllRead = (): void => {
    for (const th of unread) markThreadSeen(accountId, th.token, th.rootId, th.lastReplyId)
  }

  return (
    <main className="center">
      <header className="channel-header">
        <div className="ch-main">
          <div className="ch-title-row">
            <span className="ch-title">{t('threads.title')}</span>
          </div>
          <div className="ch-meta">{t('threads.subtitle')}</div>
        </div>
      </header>
      <div className="threads-tabs">
        <button className={tab === 'all' ? 'active' : ''} onClick={() => setTab('all')}>
          {t('threads.all')}
        </button>
        <button className={tab === 'unread' ? 'active' : ''} onClick={() => setTab('unread')}>
          {t('threads.unreads')}
          {unread.length > 0 && <span className="dot" />}
        </button>
        {scanning && threads.length > 0 && <span className="spinner small" title={t('threads.looking')} />}
        <button
          className="btn btn-tertiary small mark-all"
          disabled={!unread.length}
          onClick={markAllRead}
          title={t('threads.markAllTitle')}
        >
          <CheckCheck size={14} /> {t('threads.markAll')}
        </button>
      </div>
      <div className="threads-view">
        {scanning && !threads.length && (
          <div className="empty-state">
            <div className="spinner" />
            <p>{t('threads.lookingRecent')}</p>
          </div>
        )}
        {!scanning && !shown.length && (
          <div className="empty-state">
            <MessagesSquare size={48} />
            <h2>{tab === 'unread' ? t('threads.noUnread') : t('threads.noneYet')}</h2>
            <p>{tab === 'unread' ? t('threads.caughtUp') : t('threads.noneYetHelp')}</p>
          </div>
        )}
        {shown.map((th) => (
          <ThreadItem
            key={th.key}
            account={account}
            thread={th}
            selected={rhs?.type === 'thread' && rhs.token === th.token && rhs.rootId === th.rootId}
            onOpen={() => open(th)}
          />
        ))}
      </div>
    </main>
  )
}

function ThreadItem({
  account,
  thread: th,
  selected,
  onOpen
}: {
  account: AccountState
  thread: ThreadEntry
  selected: boolean
  onOpen: () => void
}) {
  const { t } = useTranslation('chat')
  const accountId = account.info.id
  const room = account.rooms[th.token]
  const root = th.root
  const text = root ? previewText(root) || t('attachment') : ''
  return (
    <div
      className={`thread-item${selected ? ' selected' : ''}${th.unread ? ' unread' : ''}`}
      onClick={onOpen}
    >
      {th.unread && <span className="ti-dot" />}
      <div className="ti-head">
        {root && (
          <Avatar
            accountId={accountId}
            userId={root.actorType === 'users' ? root.actorId : undefined}
            name={root.actorDisplayName || t('guest')}
            size={20}
          />
        )}
        <b>{root?.actorDisplayName ?? t('threads.thread')}</b>
        <span className="ti-channel">{room?.displayName ?? t('threads.conversation')}</span>
        <span className="ti-time">{formatRelative(th.lastActivity)}</span>
        <span className="ti-actions">
          {th.unread && (
            <button
              className="btn btn-tertiary small"
              onClick={(e) => {
                e.stopPropagation()
                markThreadSeen(accountId, th.token, th.rootId, th.lastReplyId)
              }}
            >
              {t('threads.markAsRead')}
            </button>
          )}
          <FollowButton accountId={accountId} thread={th} />
        </span>
      </div>
      {th.title && <div className="ti-title">{th.title}</div>}
      <div className="ti-text">{text}</div>
      <div className="thread-footer">
        <span className="thread-avatars">
          {th.participants.slice(0, 3).map((p) => (
            <Avatar
              key={`${p.actorType}/${p.actorId}`}
              accountId={accountId}
              userId={p.actorType === 'users' ? p.actorId : undefined}
              name={p.name || t('guest')}
              size={20}
            />
          ))}
        </span>
        <span className="reply-count">
          <MessageCircle size={14} /> {t('threads.replies', { count: th.replyCount })}
        </span>
        {th.last && (
          <span className="last-reply">
            {th.last.actorDisplayName}: {previewText(th.last).slice(0, 80)}
          </span>
        )}
      </div>
    </div>
  )
}
