import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowDown } from 'lucide-react'
import type { ChatMessage } from '@shared/talk-types'
import { continuesGroup, formatDateSeparator, isSameDay } from '@renderer/lib/messages'
import { groupFileBatches } from '@renderer/lib/file-batches'
import { chatStyleClass } from '@renderer/lib/chat-style'
import type { PendingMessage } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { discardPending, retryPending } from '@renderer/sync/actions'
import type { ThreadEntry } from '@renderer/sync/threads'
import { listKeys } from '../common/a11y'
import { Avatar } from '../common/Avatar'
import { MessageText } from './MessageText'
import { Post } from './Post'

/** ↑ ↓ Home End between the messages, from the list (Tab reaches it) */
const postKeys = listKeys('.post')

interface Props {
  accountId: string
  token: string
  messages: ChatMessage[]
  pending: PendingMessage[]
  selfId?: string
  selfName?: string
  participantType?: number
  canEdit: boolean
  unreadFromId?: number | null
  hasMoreOlder?: boolean
  loadingOlder?: boolean
  onLoadOlder?: () => void
  /** Threads by root message id, for the reply footer under each root */
  threads?: Map<number, ThreadEntry>
  inThread?: boolean
  intro?: ReactNode
  /** Rendered before the list, e.g. the thread root */
  header?: ReactNode
  highlightId?: number
  /** Start content at the top instead of the bottom (thread panel) */
  anchorTop?: boolean
}

const BOTTOM_THRESHOLD = 48

export function MessageList(props: Props) {
  const {
    accountId,
    token,
    messages,
    pending,
    selfId,
    unreadFromId,
    onLoadOlder,
    hasMoreOlder,
    loadingOlder
  } = props
  const { t } = useTranslation(['chat', 'common'])
  // Teams style and boxes (Settings → Appearance)
  const chatStyle = usePrefs((s) => chatStyleClass(s.chatLayout, s.chatBubbles, s.bubbleTheme))
  const scrollRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)
  const prevFirst = useRef<number | null>(null)
  const prevHeight = useRef(0)
  const initialScrollDone = useRef(false)
  const [showJump, setShowJump] = useState(false)
  const lastCount = useRef(messages.length)

  const firstUnreadId = useMemo(() => {
    if (!unreadFromId) return null
    const m = messages.find((x) => x.id > unreadFromId && !(x.actorType === 'users' && x.actorId === selfId))
    return m?.id ?? null
  }, [messages, unreadFromId, selfId])

  // Files sent together show as one message
  const items = useMemo(() => groupFileBatches(messages), [messages])
  // A message shown as part of another one is highlighted (and scrolled to) as that one
  const highlightId = useMemo(
    () => items.find((i) => i.group?.some((m) => m.id === props.highlightId))?.msg.id ?? props.highlightId,
    [items, props.highlightId]
  )

  // Keep the viewport anchored: stick to the bottom, or preserve position when older messages are prepended
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const first = messages[0]?.id ?? null
    if (!initialScrollDone.current && messages.length) {
      initialScrollDone.current = true
      const sep = el.querySelector('.new-sep') as HTMLElement | null
      if (sep) {
        el.scrollTop = Math.max(0, sep.offsetTop - 80)
        atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < BOTTOM_THRESHOLD
      } else {
        el.scrollTop = el.scrollHeight
      }
    } else if (
      prevFirst.current !== null &&
      first !== null &&
      first < prevFirst.current &&
      !atBottom.current
    ) {
      el.scrollTop += el.scrollHeight - prevHeight.current
    } else if (atBottom.current) {
      el.scrollTop = el.scrollHeight
    } else if (messages.length > lastCount.current) {
      setShowJump(true)
    }
    prevFirst.current = first
    prevHeight.current = el.scrollHeight
    lastCount.current = messages.length
  }, [messages, pending.length])

  // Images and embeds change height after load; keep pinned to the bottom when we were there
  useEffect(() => {
    const el = scrollRef.current
    const inner = innerRef.current
    if (!el || !inner) return
    const ro = new ResizeObserver(() => {
      if (atBottom.current) el.scrollTop = el.scrollHeight
      prevHeight.current = el.scrollHeight
    })
    ro.observe(inner)
    return () => ro.disconnect()
  }, [])

  const onScroll = (): void => {
    const el = scrollRef.current
    if (!el) return
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < BOTTOM_THRESHOLD
    if (atBottom.current && showJump) setShowJump(false)
    if (el.scrollTop < 300 && hasMoreOlder && !loadingOlder && onLoadOlder) onLoadOlder()
  }

  const jumpToBottom = (): void => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
    setShowJump(false)
  }

  // Scroll a highlighted (search result) message into view
  useEffect(() => {
    if (!highlightId) return
    const el = scrollRef.current?.querySelector(`[data-message-id="${highlightId}"]`)
    el?.scrollIntoView({ block: 'center' })
  }, [highlightId, messages.length])

  return (
    <div className={`post-list-wrap ${chatStyle}`.trim()}>
      <div className="post-list" ref={scrollRef} onScroll={onScroll} tabIndex={0} onKeyDown={postKeys}>
        <div className={`post-list-inner${props.anchorTop ? ' top' : ''}`} ref={innerRef}>
          {hasMoreOlder ? (
            <div className="load-older">{loadingOlder ? t('common:status.loading') : ''}</div>
          ) : (
            props.intro
          )}
          {props.header}
          {items.map(({ msg: m, group }, i) => {
            const prev = items[i - 1]?.msg
            const first = group?.[0] ?? m
            const newDay = !prev || !isSameDay(prev.timestamp, first.timestamp)
            const isFirstUnread = group ? group.some((g) => g.id === firstUnreadId) : m.id === firstUnreadId
            return (
              <Fragment key={m.id}>
                {newDay && (
                  <div className="date-sep">
                    <span>{formatDateSeparator(m.timestamp)}</span>
                  </div>
                )}
                {isFirstUnread && (
                  <div className="new-sep">
                    <span>{t('messageList.newMessagesSeparator')}</span>
                  </div>
                )}
                <Post
                  accountId={accountId}
                  token={token}
                  msg={m}
                  selfId={selfId}
                  continuation={!newDay && !isFirstUnread && continuesGroup(prev, first)}
                  inThread={props.inThread}
                  thread={props.threads?.get(m.id)}
                  participantType={props.participantType}
                  canEdit={props.canEdit}
                  highlight={m.id === highlightId}
                  group={group}
                />
              </Fragment>
            )
          })}
          {pending.map((p) => (
            <div key={p.referenceId} className={`post own pending${p.error ? ' failed' : ''}`}>
              <div className="post-gutter">
                <Avatar
                  accountId={accountId}
                  userId={selfId}
                  name={props.selfName ?? t('messageList.me')}
                  size={32}
                />
              </div>
              <div className="post-content">
                <div className="post-header">
                  <span className="post-name">{props.selfName}</span>
                  <span className="post-time">
                    {p.error ? t('messageList.failedToSend') : t('common:status.sending')}
                  </span>
                </div>
                <MessageText markdown={p.message} />
                {p.error && (
                  <div className="pending-actions">
                    <button onClick={() => void retryPending(accountId, token, p.referenceId)}>
                      {t('common:actions.retry')}
                    </button>
                    <button onClick={() => discardPending(accountId, token, p.referenceId)}>
                      {t('messageList.discard')}
                    </button>
                    <span>{p.error}</span>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
      {showJump && (
        <button className="jump-new" onClick={jumpToBottom}>
          <ArrowDown size={14} /> {t('messageList.newMessages')}
        </button>
      )}
    </div>
  )
}
