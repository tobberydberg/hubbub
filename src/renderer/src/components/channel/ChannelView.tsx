import { useEffect, useMemo, useState, type DragEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  BellOff,
  CalendarDays,
  CloudOff,
  DoorClosed,
  ExternalLink,
  Files,
  Info,
  Mail,
  Sparkles,
  Star,
  Users,
  X
} from 'lucide-react'
import { NotificationLevel, RoomType, type ChatMessage, type Room } from '@shared/talk-types'
import { formatEventRange } from '@renderer/lib/events'
import { isCollapsedReply } from '@renderer/lib/messages'
import { chatKey, emptyChat, hasFeature, setApp, useApp, type AccountState } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { toggleFavorite } from '@renderer/sync/actions'
import { addFiles } from '@renderer/sync/attachments'
import { loadOlder } from '@renderer/sync/chat'
import { useThreads, type ThreadEntry } from '@renderer/sync/threads'
import { CallButton } from '../calls/CallButton'
import { RoomIcon } from '../sidebar/Sidebar'
import { AbsenceBanner } from './AbsenceBanner'
import { BreakoutBanner } from '../rhs/BreakoutRooms'
import { KeepBar } from './KeepBar'
import { RecordingBar } from './RecordingBar'
import { SelfJoinedBar } from './SelfJoinedBar'
import { inLobby } from '@renderer/sync/moderation'
import { canSummarizeChat } from '@renderer/sync/ai'
import { formatAt } from '@renderer/lib/time'
import { UploadProgressList } from '../common/UploadProgress'
import { Avatar } from '../common/Avatar'
import { openProfileCard } from '../common/ProfileCard'
import { STATUS_LABEL } from '@renderer/lib/status'
import { Composer } from './Composer'
import { MessageList } from './MessageList'
import { endChatSelect, useChatSelect } from '@renderer/store/chat-select'
import { mailMessages } from '@renderer/sync/discuss'
import { draggedKinds, droppedItem } from '@renderer/lib/drag'
import { dropInConversation } from '@renderer/sync/drops'
import { PinnedBar } from './PinnedBar'
import { notInThread, useOutboxEntries } from './OutboxPost'
import { roomTitle } from '@renderer/lib/rooms'

/** formatAt's day ("Today 10:00") in lower case, for the middle of a sentence; other days as they are */
function atInSentence(unix: number): string {
  const at = formatAt(unix)
  const now = new Date()
  const day = new Date(unix * 1000)
  const days = Math.round(
    (new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime() -
      new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) /
      86_400_000
  )
  return days === 0 || days === 1 ? at.charAt(0).toLowerCase() + at.slice(1) : at
}

const NO_MESSAGES: ChatMessage[] = []

export function ChannelView({ account, room }: { account: AccountState; room: Room }) {
  const { t } = useTranslation(['chat', 'common'])
  const accountId = account.info.id
  const key = chatKey(accountId, room.token)
  const chat = useApp((s) => s.chats[key]) ?? emptyChat()
  const threadsEnabled = hasFeature(account, 'threads')
  const [dragOver, setDragOver] = useState(false)
  const highlightId = useApp((s) => (s.jumpTo?.chatKey === key ? s.jumpTo.id : undefined))

  const collapseReplies = usePrefs((s) => s.collapsedThreads)
  const messages = useMemo(() => {
    const opts = { collapseReplies, nativeThreads: threadsEnabled }
    return chat.ids.map((id) => chat.byId[id]).filter((m) => !isCollapsedReply(m, chat.byId, opts))
  }, [chat.ids, chat.byId, collapseReplies, threadsEnabled])
  const allThreads = useThreads(account)
  const threads = useMemo(() => {
    const map = new Map<number, ThreadEntry>()
    for (const t of allThreads) if (t.token === room.token) map.set(t.rootId, t)
    return map
  }, [allThreads, room.token])
  const pending = useMemo(() => chat.pending.filter((p) => !p.threadId), [chat.pending])
  const outbox = useOutboxEntries(accountId, room.token, notInThread)

  const readOnly = room.readOnly === 1
  const lobby = inLobby(room)
  // Not loaded, and no connection to load it: what waits to be sent shows, the rest once connected
  const unreachable =
    useApp((s) => !s.networkOnline) || account.status === 'offline' || account.status === 'unauthorized'
  const placeholder =
    room.type === RoomType.NoteToSelf
      ? t('channel.placeholderNoteToSelf')
      : t('channel.placeholder', { name: room.displayName })

  const onDrop = (e: DragEvent): void => {
    e.preventDefault()
    setDragOver(false)
    // From another part of Hubbub: a file shared, a mail or message summed up, a person named
    const item = readOnly ? null : droppedItem(e, ['file', 'mail', 'message', 'person'])
    if (item) {
      if (!(item.kind === 'message' && item.token === room.token))
        void dropInConversation(accountId, room.token, item)
      return
    }
    const files = Array.from(e.dataTransfer.files)
    // Into the message box, to send with a text (as in Mattermost)
    if (files.length && !readOnly) addFiles(accountId, room.token, key, files)
  }

  return (
    <main
      className="center"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files') || draggedKinds(e.dataTransfer.types).length) {
          e.preventDefault()
          setDragOver(true)
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node))
          setDragOver(false)
      }}
      onDrop={onDrop}
    >
      <ChannelHeader account={account} room={room} />
      <PinnedBar accountId={account.info.id} room={room} />
      <BreakoutBanner account={account} room={room} />
      {!lobby && <SummaryBar account={account} room={room} />}
      <KeepBar account={account} room={room} />
      <RecordingBar account={account} room={room} />
      <SelfJoinedBar account={account} room={room} />
      {lobby ? (
        <div className="empty-state lobby">
          <DoorClosed size={40} />
          <h2>{t('channel.lobbyTitle')}</h2>
          <p>
            {room.lobbyTimer
              ? t('channel.lobbyOpensAt', { at: atInSentence(room.lobbyTimer) })
              : t('channel.lobbyWait')}
          </p>
        </div>
      ) : !chat.loaded && unreachable ? (
        <>
          <div className="offline-notice" role="status">
            <CloudOff size={14} />
            <span>{t('channel.earlierWhenConnected')}</span>
          </div>
          <MessageList
            accountId={accountId}
            token={room.token}
            messages={NO_MESSAGES}
            pending={pending}
            outbox={outbox}
            selfId={account.user?.id}
            selfName={account.user?.displayname}
            participantType={room.participantType}
            canEdit={false}
          />
        </>
      ) : chat.error && !messages.length ? (
        <div className="empty-state">
          <h2>{t('channel.loadFailed')}</h2>
          <p>{chat.error}</p>
          <p>{t('channel.keepsTrying')}</p>
        </div>
      ) : !chat.loaded ? (
        <div className="empty-state">
          <div className="spinner" />
        </div>
      ) : (
        <MessageList
          accountId={accountId}
          token={room.token}
          messages={messages}
          pending={pending}
          outbox={outbox}
          selfId={account.user?.id}
          selfName={account.user?.displayname}
          participantType={room.participantType}
          canEdit={hasFeature(account, 'edit-messages')}
          unreadFromId={chat.unreadFromId}
          hasMoreOlder={chat.hasMoreOlder}
          loadingOlder={chat.loadingOlder}
          onLoadOlder={() => void loadOlder(accountId, room.token)}
          threads={threads}
          intro={<ChannelIntro accountId={accountId} room={room} />}
          highlightId={highlightId}
        />
      )}
      {room.type === RoomType.OneToOne && (
        <AbsenceBanner accountId={accountId} userId={room.name} name={room.displayName} />
      )}
      <UploadProgressList
        accountId={accountId}
        match={(u) => u.target.kind === 'chat' && u.target.token === room.token}
        className="upload-chat"
      />
      <ChooseToMailBar accountId={accountId} token={room.token} />
      {!lobby && (
        <Composer accountId={accountId} token={room.token} placeholder={placeholder} disabled={readOnly} />
      )}
      {dragOver && <div className="drop-overlay">{t('channel.dropHere', { name: room.displayName })}</div>}
    </main>
  )
}

function ChannelIntro({ accountId, room }: { accountId: string; room: Room }) {
  const { t } = useTranslation(['chat', 'common'])
  const isDm = room.type === RoomType.OneToOne
  return (
    <div className="channel-intro">
      <RoomIcon accountId={accountId} room={room} size={40} />
      <h2>{isDm ? room.displayName : t('channel.introTitle', { name: room.displayName })}</h2>
      <p>
        {isDm
          ? t('channel.introDm', { name: room.displayName })
          : room.description || t('channel.introWelcome', { name: room.displayName })}
      </p>
    </div>
  )
}

function ChannelHeader({ account, room }: { account: AccountState; room: Room }) {
  const { t } = useTranslation(['chat', 'common'])
  const accountId = account.info.id
  const rhs = useApp((s) => s.rhs)
  const muted = room.notificationLevel === NotificationLevel.Never
  const toggleRhs = (type: 'members' | 'info' | 'shared'): void =>
    setApp({
      rhs:
        rhs?.type === type && 'token' in rhs && rhs.token === room.token
          ? null
          : { type, accountId, token: room.token }
    })
  const webUrl = `${account.info.serverUrl}/index.php/call/${room.token}`
  const isDm = room.type === RoomType.OneToOne
  // Someone who shows as invisible is offline to others
  const dmStatus = !room.status || room.status === 'invisible' ? 'offline' : room.status
  const eventRange = formatEventRange(room)

  return (
    <header className="channel-header">
      {isDm && (
        <button
          className="ch-avatar"
          title={t('channel.profile', { name: room.displayName })}
          onClick={(e) => openProfileCard(accountId, room.name, room.displayName, e.currentTarget)}
        >
          <Avatar
            accountId={accountId}
            userId={room.name}
            name={room.displayName}
            size={32}
            status={dmStatus}
          />
        </button>
      )}
      <div className="ch-main">
        <div className="ch-title-row">
          <span className="ch-title">{roomTitle(room, account.user?.displayname)}</span>
          {isDm && <span className={`ch-status ${dmStatus}`}>{STATUS_LABEL[dmStatus] ?? dmStatus}</span>}
          <button
            className={`icon-btn small star-btn${room.isFavorite ? ' on' : ''}`}
            title={room.isFavorite ? t('channel.removeFavorite') : t('channel.addFavorite')}
            onClick={() => void toggleFavorite(accountId, room.token)}
          >
            <Star size={16} />
          </button>
          {muted && <BellOff size={14} style={{ opacity: 0.5 }} />}
        </div>
        <div className="ch-meta">
          {eventRange && (
            <span className="ch-event">
              <CalendarDays size={14} /> {eventRange}
            </span>
          )}
          {!isDm && room.type !== RoomType.NoteToSelf && (
            <button onClick={() => toggleRhs('members')} title={t('channel.members')}>
              <Users size={14} /> {t('channel.members')}
            </button>
          )}
          {isDm && (room.statusMessage || room.statusIcon) ? (
            <span className="ch-desc" title={room.statusMessage ?? undefined}>
              {room.statusIcon} {room.statusMessage}
            </span>
          ) : (
            room.description && <span className="ch-desc">{room.description.split('\n')[0]}</span>
          )}
        </div>
      </div>
      {room.type !== RoomType.NoteToSelf && <CallButton account={account} room={room} />}
      {!isDm && room.type !== RoomType.NoteToSelf && (
        <button
          className={`icon-btn${rhs?.type === 'members' ? ' active' : ''}`}
          title={t('channel.members')}
          onClick={() => toggleRhs('members')}
        >
          <Users size={18} />
        </button>
      )}
      {canSummarizeChat(accountId) && room.type !== RoomType.NoteToSelf && (
        <button
          className={`icon-btn${rhs?.type === 'summary' ? ' active' : ''}`}
          title={room.unreadMessages ? t('channel.summarizeMissed') : t('channel.summarizeDay')}
          onClick={() => openSummary(accountId, room)}
        >
          <Sparkles size={18} />
        </button>
      )}
      <button
        className={`icon-btn${rhs?.type === 'shared' ? ' active' : ''}`}
        title={t('channel.sharedItems')}
        onClick={() => toggleRhs('shared')}
      >
        <Files size={18} />
      </button>
      <button
        className={`icon-btn${rhs?.type === 'info' ? ' active' : ''}`}
        title={t('channel.info')}
        onClick={() => toggleRhs('info')}
      >
        <Info size={18} />
      </button>
      <button
        className="icon-btn"
        title={t('channel.openInBrowser')}
        onClick={() => void window.hubbub.app.openExternal(webUrl)}
      >
        <ExternalLink size={18} />
      </button>
    </header>
  )
}

/** The AI summary of what you missed, or of the last day when you're up to date */
function openSummary(accountId: string, room: Room): void {
  let from = room.unreadMessages > 0 ? room.lastReadMessage : 0
  if (!from) {
    const chat = useApp.getState().chats[chatKey(accountId, room.token)]
    const dayAgo = Date.now() / 1000 - 86_400
    const first = chat?.ids.find((id) => (chat.byId[id]?.timestamp ?? 0) >= dayAgo)
    from = first ? first - 1 : (chat?.ids[0] ?? 1) - 1
  }
  setApp({ rhs: { type: 'summary', accountId, token: room.token, fromMessageId: Math.max(0, from) } })
}

/** Many unread messages: offer Talk's summary of them, as Talk on the web does */
function SummaryBar({ account, room }: { account: AccountState; room: Room }) {
  const { t } = useTranslation(['chat', 'common'])
  const accountId = account.info.id
  const [hidden, setHidden] = useState(false)
  const threshold = account.caps?.config.chat?.['summary-threshold'] ?? 100
  if (hidden || !canSummarizeChat(accountId) || room.unreadMessages < threshold) return null
  return (
    <div className="summary-bar">
      <Sparkles size={16} />
      <span>{t('summaryBar.unread', { count: room.unreadMessages })}</span>
      <button className="ev-btn" onClick={() => openSummary(accountId, room)}>
        {t('summaryBar.summarize')}
      </button>
      <button className="icon-btn small" title={t('common:actions.hide')} onClick={() => setHidden(true)}>
        <X size={15} />
      </button>
    </div>
  )
}

/** While choosing messages to mail: how many, Mail these, Cancel */
function ChooseToMailBar({ accountId, token }: { accountId: string; token: string }) {
  const { t } = useTranslation(['chat', 'common'])
  const sel = useChatSelect((s) => (s.sel?.accountId === accountId && s.sel.token === token ? s.sel : null))
  const choosing = !!sel
  // Escape stops choosing
  useEffect(() => {
    if (!choosing) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') endChatSelect()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [choosing])
  if (!sel) return null
  const n = sel.ids.length
  return (
    <div className="choose-bar">
      <Mail size={16} />
      <span className="choose-bar-text">
        {n ? t('chooseToMail.chosen', { count: n }) : t('chooseToMail.clickMessages')}
      </span>
      <button
        className="btn btn-primary small"
        disabled={!n}
        onClick={() => {
          const ids = sel.ids
          endChatSelect()
          void mailMessages(accountId, token, ids)
        }}
      >
        {t('chooseToMail.mailThese')}
      </button>
      <button className="btn btn-tertiary small" onClick={endChatSelect}>
        {t('common:actions.cancel')}
      </button>
    </div>
  )
}
