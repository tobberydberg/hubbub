import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ChatOutboxData } from '@renderer/lib/chat-outbox'
import { useOutboxEntries } from '../channel/OutboxPost'
import { useTranslation } from 'react-i18next'
import {
  Bell,
  Phone,
  CalendarClock,
  ClipboardCopy,
  Copy,
  ExternalLink,
  Maximize2,
  Minimize2,
  MessageSquare,
  Search,
  Sparkles,
  UserPlus,
  X
} from 'lucide-react'
import {
  NotificationLevel,
  ParticipantType,
  RoomType,
  type Participant,
  type Room,
  type UnifiedSearchEntry
} from '@shared/talk-types'
import { talk, type MeetingEvent } from '@renderer/api/talk'
import { belongsTo } from '@renderer/lib/messages'
import { formatAt } from '@renderer/lib/time'
import { dateLocale } from '@renderer/lib/locale'
import {
  chatKey,
  emptyChat,
  hasFeature,
  setApp,
  useApp,
  type AccountState,
  type RhsState
} from '@renderer/store/app'
import {
  closeRhs,
  copyText,
  jumpToMessage,
  openDirectMessage,
  setNotificationLevel,
  usualLevel
} from '@renderer/sync/actions'
import { getSync } from '@renderer/sync/engine'
import { copyMeetingInfo, roomMeetingInfo } from '@renderer/sync/meeting-info'
import { markThreadSeen, releaseThreadUnread, useThreads } from '@renderer/sync/threads'
import { Avatar } from '../common/Avatar'
import { openProfileCard } from '../common/ProfileCard'
import { PersonPanel } from './PersonPanel'
import { SharedItemsPanel } from './SharedItems'
import { MemberActions, ModerationSection } from './Moderation'
import { AddMembers, CallNotifications, GuestAccess, RoomPicture } from './ConversationSettings'
import { anchorFrom, type Anchor } from '../common/Menu'
import { BreakoutSection } from './BreakoutRooms'
import { SummaryPanel } from './Summary'
import { RetentionInfo } from './RetentionInfo'
import { useHasAiTask } from '@renderer/sync/ai'
import { canModerate } from '@renderer/sync/moderation'
import { notePresence } from '@renderer/sync/status'
import { Composer } from '../channel/Composer'
import { MessageList } from '../channel/MessageList'
import { FollowButton, Post } from '../channel/Post'
import { RemindersPanel, ScheduledPanel } from './Lists'
import { EventPanel } from '../calendar/EventPanel'
import { usePrefs } from '@renderer/store/prefs'
import { mayChange, useCalendarAccess } from '@renderer/sync/calendar-access'
import { searchIn } from '@renderer/sync/search'
import { roomTitle } from '@renderer/lib/rooms'
import { cachedPeople, loadDirectory } from '@renderer/sync/people'

const DEFAULT_WIDTH = 400
const MIN_WIDTH = 320
/** The conversation next to the panel keeps at least this much (also in app.css) */
const MIN_CENTER = 480

function clampWidth(width: number, panel: HTMLElement): number {
  const center = panel.previousElementSibling?.getBoundingClientRect()
  const max = center ? panel.getBoundingClientRect().right - center.left - MIN_CENTER : width
  return Math.round(Math.max(MIN_WIDTH, Math.min(width, max)))
}

export function Rhs() {
  const { t } = useTranslation(['chat', 'common'])
  const rhs = useApp((s) => s.rhs)
  const account = useApp((s) => (s.rhs ? s.accounts[s.rhs.accountId] : undefined))
  const [expanded, setExpanded] = useState(false)
  const savedWidth = usePrefs((s) => s.rhsWidth)
  const [dragWidth, setDragWidth] = useState<number | null>(null)
  const threadTitle = useApp((s) =>
    s.rhs?.type === 'thread'
      ? s.chats[chatKey(s.rhs.accountId, s.rhs.token)]?.byId[s.rhs.rootId]?.threadTitle
      : undefined
  )
  const threads = useThreads(account)
  const canSummarizeThreads = useHasAiTask(rhs?.accountId, 'core:text2text:summary')
  if (!rhs || !account) return null
  const thread =
    rhs.type === 'thread'
      ? threads.find((th) => th.token === rhs.token && th.rootId === rhs.rootId)
      : undefined

  const room = 'token' in rhs ? account.rooms[rhs.token] : undefined
  const title =
    rhs.type === 'thread'
      ? t('threads.thread')
      : rhs.type === 'members'
        ? t('channel.members')
        : rhs.type === 'info'
          ? t('channel.info')
          : rhs.type === 'shared'
            ? t('channel.sharedItems')
            : rhs.type === 'summary'
              ? rhs.rootId
                ? t('rhs.threadSummary')
                : t('rhs.summary')
              : rhs.type === 'scheduled'
                ? t('rhs.scheduled')
                : rhs.type === 'reminders'
                  ? t('rhs.reminders')
                  : rhs.type === 'event'
                    ? t('rhs.event')
                    : rhs.type === 'person'
                      ? rhs.name
                      : t('rhs.searchResults')
  const sub =
    rhs.type === 'search'
      ? t('rhs.searchSub', { query: rhs.query, server: account.info.label })
      : rhs.type === 'reminders' || rhs.type === 'event' || rhs.type === 'person'
        ? account.info.label
        : [room?.displayName, threadTitle].filter(Boolean).join(' · ')

  return (
    <aside
      className={`rhs${expanded ? ' expanded' : ''}`}
      style={expanded ? undefined : { width: dragWidth ?? savedWidth ?? DEFAULT_WIDTH }}
    >
      <div
        className={`rhs-resize${dragWidth !== null ? ' dragging' : ''}`}
        title={t('rhs.resize')}
        onDoubleClick={() => usePrefs.getState().set({ rhsWidth: null })}
        onPointerDown={(e) => {
          e.preventDefault()
          const handle = e.currentTarget
          handle.setPointerCapture(e.pointerId)
          const startX = e.clientX
          const panel = handle.parentElement as HTMLElement
          const startWidth = panel.offsetWidth
          let width = startWidth
          setExpanded(false)
          const move = (ev: PointerEvent): void => {
            width = clampWidth(startWidth + startX - ev.clientX, panel)
            setDragWidth(width)
          }
          const up = (): void => {
            handle.removeEventListener('pointermove', move)
            handle.removeEventListener('pointerup', up)
            usePrefs.getState().set({ rhsWidth: width })
            setDragWidth(null)
          }
          handle.addEventListener('pointermove', move)
          handle.addEventListener('pointerup', up)
        }}
      />
      <div className="rhs-header">
        <div className="rhs-title">
          <h3>{title}</h3>
          {sub && <div className="sub">{sub}</div>}
        </div>
        {thread && <FollowButton accountId={account.info.id} thread={thread} />}
        {rhs.type === 'thread' && canSummarizeThreads && (
          <button
            className="icon-btn"
            title={t('rhs.summarizeThread')}
            onClick={() =>
              setApp({
                rhs: { type: 'summary', accountId: account.info.id, token: rhs.token, rootId: rhs.rootId }
              })
            }
          >
            <Sparkles size={16} />
          </button>
        )}
        <button
          className="icon-btn"
          title={expanded ? t('rhs.collapse') : t('rhs.expand')}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
        <button className="icon-btn" title={t('common:actions.close')} onClick={closeRhs}>
          <X size={18} />
        </button>
      </div>
      {rhs.type === 'thread' && room && (
        <ThreadPanel
          key={`${rhs.token}#${rhs.rootId}`}
          account={account}
          room={room}
          rootId={rhs.rootId}
          lastReplyId={thread?.lastReplyId ?? 0}
        />
      )}
      {rhs.type === 'members' && room && <MembersPanel account={account} room={room} />}
      {rhs.type === 'info' && room && <InfoPanel account={account} room={room} />}
      {rhs.type === 'shared' && room && <SharedItemsPanel accountId={account.info.id} token={room.token} />}
      {rhs.type === 'summary' && room && (
        <SummaryPanel
          key={`${rhs.token}/${rhs.fromMessageId}/${rhs.rootId}`}
          accountId={account.info.id}
          token={room.token}
          fromMessageId={rhs.fromMessageId}
          rootId={rhs.rootId}
        />
      )}
      {rhs.type === 'search' && <SearchPanel account={account} rhs={rhs} />}
      {rhs.type === 'scheduled' && <ScheduledPanel account={account} token={rhs.token} />}
      {rhs.type === 'reminders' && <RemindersPanel account={account} />}
      {rhs.type === 'event' && <EventPanel accountId={account.info.id} eventId={rhs.eventId} />}
      {rhs.type === 'person' && (
        <PersonPanel
          key={`${rhs.userId ?? ''}/${rhs.email ?? ''}`}
          accountId={account.info.id}
          person={{ userId: rhs.userId, email: rhs.email, name: rhs.name }}
        />
      )}
      {!room &&
        rhs.type !== 'search' &&
        rhs.type !== 'reminders' &&
        rhs.type !== 'event' &&
        rhs.type !== 'person' && (
          <div className="empty-state">
            <p>{t('rhs.gone')}</p>
          </div>
        )}
    </aside>
  )
}

function ThreadPanel({
  account,
  room,
  rootId,
  lastReplyId
}: {
  account: AccountState
  room: Room
  rootId: number
  /** Newest reply the server knows of; seen once the panel is open */
  lastReplyId: number
}) {
  const { t } = useTranslation('chat')
  const accountId = account.info.id
  const key = chatKey(accountId, room.token)
  const chat = useApp((s) => s.chats[key]) ?? emptyChat()
  const root = chat.byId[rootId]
  const native = hasFeature(account, 'threads') && (!root || !!root.isThread)
  const replies = useMemo(
    () => chat.ids.map((id) => chat.byId[id]).filter((m) => belongsTo(m, rootId, chat.byId)),
    [chat.ids, chat.byId, rootId]
  )
  const newestReply = Math.max(replies.at(-1)?.id ?? 0, lastReplyId)
  useEffect(
    () => markThreadSeen(accountId, room.token, rootId, newestReply),
    [accountId, room.token, rootId, newestReply]
  )
  // Marked as unread here: stays so until the thread is closed
  useEffect(() => () => releaseThreadUnread(accountId, room.token, rootId), [accountId, room.token, rootId])
  const pending = useMemo(
    () => chat.pending.filter((p) => p.threadId === rootId || p.replyTo === rootId),
    [chat.pending, rootId]
  )
  const inThisThread = useCallback(
    (d: ChatOutboxData) => d.threadId === rootId || d.replyTo === rootId,
    [rootId]
  )
  const outbox = useOutboxEntries(accountId, room.token, inThisThread)
  const loading = native && !chat.loadedThreads[rootId]
  const canEdit = hasFeature(account, 'edit-messages')

  const header = root ? (
    <div className="rhs-root">
      <Post
        accountId={accountId}
        token={room.token}
        msg={root}
        selfId={account.user?.id}
        continuation={false}
        inThread
        participantType={room.participantType}
        canEdit={canEdit}
      />
      <div className="reply-count-sep">
        {t('threads.replies', { count: replies.length })}
        {loading && <span className="spinner small" />}
      </div>
    </div>
  ) : (
    <div className="empty-state">
      <div className="spinner" />
    </div>
  )

  return (
    <>
      <MessageList
        accountId={accountId}
        token={room.token}
        messages={replies}
        pending={pending}
        outbox={outbox}
        selfId={account.user?.id}
        selfName={account.user?.displayname}
        participantType={room.participantType}
        canEdit={canEdit}
        inThread
        anchorTop
        header={header}
      />
      <Composer
        accountId={accountId}
        token={room.token}
        placeholder={t('rhs.replyToThread')}
        thread={{ rootId, native }}
        disabled={room.readOnly === 1}
      />
    </>
  )
}

/** A member's name; guests invited by email have their address until they pick one */
const nameOf = (m: Participant): string =>
  m.displayName || (m.actorType === 'emails' ? m.invitedActorId : undefined) || m.actorId

/** Members that aren't one person */
const KIND: Record<string, `members.kind.${'group' | 'team' | 'email'}`> = {
  groups: 'members.kind.group',
  circles: 'members.kind.team',
  emails: 'members.kind.email'
}

const ROLE: Record<number, `members.role.${'owner' | 'moderator' | 'guest'}`> = {
  [ParticipantType.Owner]: 'members.role.owner',
  [ParticipantType.Moderator]: 'members.role.moderator',
  [ParticipantType.GuestModerator]: 'members.role.moderator',
  [ParticipantType.Guest]: 'members.role.guest'
}

function MembersPanel({ account, room }: { account: AccountState; room: Room }) {
  const { t } = useTranslation('chat')
  const accountId = account.info.id
  const [members, setMembers] = useState<Participant[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const [adding, setAdding] = useState<Anchor | null>(null)

  const [reload, setReload] = useState(0)
  useEffect(() => {
    let cancelled = false
    talk(accountId)
      .participants(room.token)
      .then((p) => {
        for (const m of p) if (m.actorType === 'users') notePresence(accountId, m.actorId, m.status)
        if (!cancelled) setMembers(p)
      })
      .catch((e) => !cancelled && setError(String(e.message ?? e)))
    return () => {
      cancelled = true
    }
  }, [accountId, room.token, reload])

  if (error) return <div className="empty-state">{error}</div>
  if (!members) {
    return (
      <div className="empty-state">
        <div className="spinner" />
      </div>
    )
  }
  const q = filter.toLowerCase()
  const shown = members
    .filter((m) => !q || nameOf(m).toLowerCase().includes(q) || m.actorId.toLowerCase().includes(q))
    .sort((a, b) => nameOf(a).localeCompare(nameOf(b)))
  const online = shown.filter((m) => m.status && m.status !== 'offline' && m.status !== 'invisible')
  const moderator = canModerate(room)
  const offline = shown.filter((m) => !online.includes(m))

  const row = (m: Participant) => (
    <div className="member-row" key={m.attendeeId}>
      <span
        className={m.actorType === 'users' ? 'profile-link' : undefined}
        onClick={
          m.actorType === 'users'
            ? (e) => openProfileCard(accountId, m.actorId, m.displayName || m.actorId, e.currentTarget)
            : undefined
        }
      >
        <Avatar
          accountId={accountId}
          userId={m.actorType === 'users' ? m.actorId : undefined}
          name={nameOf(m)}
          size={32}
          status={m.actorType === 'users' ? (m.status ?? 'offline') : null}
        />
      </span>
      <span className="name">
        <span
          className={m.actorType === 'users' ? 'profile-link member-name' : 'member-name'}
          onClick={
            m.actorType === 'users'
              ? (e) => openProfileCard(accountId, m.actorId, m.displayName || m.actorId, e.currentTarget)
              : undefined
          }
        >
          {nameOf(m)}
        </span>
        {KIND[m.actorType] && <span className="member-kind">{t(KIND[m.actorType])}</span>}
        {m.actorId === account.user?.id && m.actorType === 'users' ? ` ${t('members.you')}` : ''}
        {m.statusMessage && (
          <div className="role">
            {m.statusIcon} {m.statusMessage}
          </div>
        )}
      </span>
      {ROLE[m.participantType] && <span className="role">{t(ROLE[m.participantType])}</span>}
      {m.actorType === 'users' && m.actorId !== account.user?.id && (
        <button
          className="icon-btn small"
          title={t('members.directMessage')}
          onClick={() => void openDirectMessage(accountId, m.actorId)}
        >
          <MessageSquare size={16} />
        </button>
      )}
      {moderator && !(m.actorType === 'users' && m.actorId === account.user?.id) && (
        <MemberActions account={account} room={room} member={m} onChanged={() => setReload((r) => r + 1)} />
      )}
    </div>
  )

  return (
    <div className="rhs-body">
      <div className="members-search">
        <input
          className="input"
          placeholder={t('members.search')}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        {moderator && (room.type === RoomType.Group || room.type === RoomType.Public) && (
          <button
            className="btn btn-tertiary small"
            title={t('members.addTitle')}
            onClick={(e) => setAdding(anchorFrom(e.currentTarget, 'right'))}
          >
            <UserPlus size={14} /> {t('members.add')}
          </button>
        )}
      </div>
      {adding && (
        <AddMembers
          account={account}
          room={room}
          members={members}
          anchor={adding}
          onClose={() => setAdding(null)}
          onAdded={() => {
            setReload((r) => r + 1)
            void getSync(accountId)?.refreshRooms()
          }}
        />
      )}
      {online.length > 0 && (
        <div className="rhs-section-title">{t('members.online', { n: online.length })}</div>
      )}
      {online.map(row)}
      {offline.length > 0 && (
        <div className="rhs-section-title">{t('members.offline', { n: offline.length })}</div>
      )}
      {offline.map(row)}
    </div>
  )
}

const LEVELS = [
  { value: NotificationLevel.Always, labelKey: 'info.level.always' },
  { value: NotificationLevel.Mention, labelKey: 'info.level.mention' },
  { value: NotificationLevel.Never, labelKey: 'info.level.never' }
] as const

function InfoPanel({ account, room }: { account: AccountState; room: Room }) {
  const { t } = useTranslation('chat')
  const accountId = account.info.id
  const link = `${account.info.serverUrl}/index.php/call/${room.token}`
  const typeLabel = t(
    (
      {
        [RoomType.OneToOne]: 'info.type.oneToOne',
        [RoomType.Group]: 'info.type.group',
        [RoomType.Public]: 'info.type.public',
        [RoomType.Changelog]: 'info.type.changelog',
        [RoomType.OneToOneFormer]: 'info.type.formerOneToOne',
        [RoomType.NoteToSelf]: 'info.type.noteToSelf'
      } as const
    )[room.type] ?? 'info.type.conversation'
  )

  // A conversation Talk notifies about as it starts out has no level of its own: shown as the one it means
  const level =
    room.notificationLevel === NotificationLevel.Default ? usualLevel(room) : room.notificationLevel

  return (
    <div className="rhs-body">
      <div className="info-block" style={{ paddingTop: 20 }}>
        <div className="label">{t('info.typeLabel')}</div>
        <div>{typeLabel}</div>
      </div>
      {room.description && (
        <div className="info-block">
          <div className="label">{t('info.description')}</div>
          <div style={{ whiteSpace: 'pre-wrap' }}>{room.description}</div>
        </div>
      )}
      <div className="info-block">
        <div className="label">
          <Bell size={12} /> {t('info.notifications')}
        </div>
        <select
          className="input"
          value={level}
          onChange={(e) => void setNotificationLevel(accountId, room.token, Number(e.target.value))}
        >
          {LEVELS.map((l) => (
            <option key={l.value} value={l.value}>
              {t(l.labelKey)}
            </option>
          ))}
        </select>
        <CallNotifications account={account} room={room} />
      </div>
      {hasFeature(account, 'schedule-meeting') && room.type !== RoomType.NoteToSelf && (
        <UpcomingMeetings account={account} room={room} />
      )}
      {!!room.sipEnabled && room.attendeePin && (
        <div className="info-block">
          <div className="label">
            <Phone size={12} /> {t('moderation.phone')}
          </div>
          <div className="info-sip">
            <span>{t('info.conversationId')}</span>
            <b>{room.token}</b>
            <span>{t('info.yourPin')}</span>
            <b>{room.attendeePin}</b>
          </div>
          <div className="info-muted">{t('info.dialIn')}</div>
        </div>
      )}
      <RetentionInfo account={account} room={room} />
      {canModerate(room) && (room.type === RoomType.Group || room.type === RoomType.Public) && (
        <>
          <RoomPicture account={account} room={room} />
          <GuestAccess account={account} room={room} />
        </>
      )}
      {canModerate(room) && <ModerationSection account={account} room={room} />}
      {canModerate(room) &&
        room.objectType !== 'room' &&
        room.type !== RoomType.OneToOne &&
        hasFeature(account, 'breakout-rooms-v1') &&
        !!account.caps?.config.call?.['breakout-rooms'] && <BreakoutSection account={account} room={room} />}
      <div className="info-block">
        <div className="label">{t('info.link')}</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className="btn btn-tertiary small"
            onClick={() => void copyText(link, t('post.linkCopied'))}
          >
            <Copy size={14} /> {t('post.copyLink')}
          </button>
          <button
            className="btn btn-tertiary small"
            title={t('info.copyDetailsTitle')}
            onClick={() => {
              const info = roomMeetingInfo(account.info.id, room.token)
              if (info) copyMeetingInfo(info)
            }}
          >
            <ClipboardCopy size={14} /> {t('info.copyDetails')}
          </button>
          <button
            className="btn btn-tertiary small"
            onClick={() => void window.hubbub.app.openExternal(link)}
          >
            <ExternalLink size={14} /> {t('channel.openInBrowser')}
          </button>
        </div>
      </div>
    </div>
  )
}

/** This week's events of the conversation (shared ones with the other person in a 1:1), and a way
 *  to add one. */
function UpcomingMeetings({ account, room }: { account: AccountState; room: Room }) {
  const { t } = useTranslation('chat')
  const accountId = account.info.id
  const token = room.token
  const [events, setEvents] = useState<MeetingEvent[] | null>(null)
  const modal = useApp((s) => s.modal)
  const access = useCalendarAccess(accountId)
  const source =
    room.type === RoomType.OneToOne
      ? hasFeature(account, 'mutual-calendar-events') && 'mutual'
      : hasFeature(account, 'dashboard-event-rooms') && 'dashboard'

  // Reload when the meeting dialog closes, so a meeting just scheduled shows up
  useEffect(() => {
    if (modal || !source) return
    let cancelled = false
    const api = talk(accountId)
    const load =
      source === 'mutual'
        ? api.mutualEvents(token)
        : api.dashboardEvents().then((list) => list.filter((e) => e.roomToken === token))
    load.then((list) => !cancelled && setEvents(list)).catch(() => !cancelled && setEvents([]))
    return () => {
      cancelled = true
    }
  }, [accountId, token, modal, source])

  const minutes = (e: MeetingEvent): number => Math.round((e.end - e.start) / 60)
  if (access === 'off') return null
  return (
    <div className="info-block">
      <div className="label">
        <CalendarClock size={12} /> {t('info.meetingsThisWeek')}
      </div>
      {events?.length ? (
        <div className="info-events">
          {events.map((e, i) => (
            <div key={`${e.start}-${i}`} className="info-event">
              <div className="info-event-name">{e.eventName}</div>
              <div className="info-event-time">
                {formatAt(e.start)} ·{' '}
                {minutes(e) < 60
                  ? t('booking.minutes', { minutes: minutes(e) })
                  : t('info.hours', {
                      hours: (minutes(e) / 60).toLocaleString(dateLocale(), { maximumFractionDigits: 1 })
                    })}
                {e.calendars?.[0] && ` · ${e.calendars[0].calendarName}`}
              </div>
            </div>
          ))}
        </div>
      ) : (
        events && <div className="info-muted">{t('info.noMeetings')}</div>
      )}
      {mayChange(access) && (
        <button
          className="btn btn-tertiary small"
          style={{ marginTop: 8 }}
          onClick={() => setApp({ modal: { type: 'meeting', accountId, token } })}
        >
          <CalendarClock size={14} /> {t('info.scheduleMeeting')}
        </button>
      )}
    </div>
  )
}

function parseEntry(e: UnifiedSearchEntry): { token: string; messageId: number } | null {
  const token = e.attributes?.conversation
  const id = Number(e.attributes?.messageId)
  if (token && id) return { token, messageId: id }
  const m = /\/call\/([a-z0-9]+)#message_(\d+)/i.exec(e.resourceUrl)
  return m ? { token: m[1], messageId: Number(m[2]) } : null
}

const WHEN = [
  { labelKey: 'search.anyTime', days: null },
  { labelKey: 'search.today', days: 0 },
  { labelKey: 'search.last7Days', days: 7 },
  { labelKey: 'search.last30Days', days: 30 },
  { labelKey: 'search.lastYear', days: 365 }
] as const

function SearchPanel({
  account,
  rhs
}: {
  account: AccountState
  rhs: Extract<RhsState, { type: 'search' }>
}) {
  const { t } = useTranslation(['chat', 'common'])
  const accountId = account.info.id
  const [results, setResults] = useState<UnifiedSearchEntry[] | null>(null)
  const [cursor, setCursor] = useState<number | string | null>(null)
  const [more, setMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Filters, as Talk on the web has them
  const [inRoom, setInRoom] = useState('')
  const [from, setFrom] = useState('')
  const [when, setWhen] = useState(0)
  const [people, setPeople] = useState(() => cachedPeople(accountId))
  const rooms = useMemo(
    () => Object.values(account.rooms).sort((a, b) => b.lastActivity - a.lastActivity),
    [account.rooms]
  )
  const fromId = from === 'me' ? account.user?.id : people.find((p) => p.id === from)?.id
  const filters = useMemo(() => {
    const days = WHEN[when].days
    const since =
      days === null ? undefined : new Date(new Date().setHours(0, 0, 0, 0) - days * 86_400_000).toISOString()
    return { term: rhs.query, conversation: inRoom || undefined, person: fromId || undefined, since }
  }, [rhs.query, inRoom, fromId, when])

  useEffect(() => {
    void loadDirectory(accountId)
      .then((d) => setPeople(d.people))
      .catch(() => undefined)
  }, [accountId])

  useEffect(() => {
    let cancelled = false
    setResults(null)
    setError(null)
    searchIn(accountId, 'talk-message', { ...filters, limit: 30 })
      .then((r) => {
        if (cancelled) return
        setResults(r.entries)
        setCursor(r.cursor)
      })
      .catch((e) => !cancelled && setError(String(e.message ?? e)))
    return () => {
      cancelled = true
    }
  }, [accountId, filters])

  const loadMore = async (): Promise<void> => {
    if (cursor === null || more) return
    setMore(true)
    try {
      const r = await searchIn(accountId, 'talk-message', { ...filters, limit: 30, cursor })
      setResults((prev) => [...(prev ?? []), ...r.entries])
      setCursor(r.entries.length ? r.cursor : null)
    } catch (e) {
      setError(String((e as Error).message ?? e))
    }
    setMore(false)
  }

  const filterBar = (
    <div className="search-filters">
      <select
        className="input"
        aria-label={t('search.in')}
        value={inRoom}
        onChange={(e) => setInRoom(e.target.value)}
      >
        <option value="">{t('search.inAll')}</option>
        {rooms.map((r) => (
          <option key={r.token} value={r.token}>
            {t('search.inRoom', { name: roomTitle(r, account.user?.displayname) })}
          </option>
        ))}
      </select>
      <select
        className="input"
        aria-label={t('search.from')}
        value={from}
        onChange={(e) => setFrom(e.target.value)}
      >
        <option value="">{t('search.fromAnyone')}</option>
        <option value="me">{t('search.fromMe')}</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {t('search.fromPerson', { name: p.name })}
          </option>
        ))}
      </select>
      <select
        className="input"
        aria-label={t('search.when')}
        value={when}
        onChange={(e) => setWhen(Number(e.target.value))}
      >
        {WHEN.map((w, i) => (
          <option key={w.labelKey} value={i}>
            {t(w.labelKey)}
          </option>
        ))}
      </select>
    </div>
  )

  if (error)
    return (
      <div className="rhs-body">
        {filterBar}
        <div className="empty-state">{error}</div>
      </div>
    )
  if (!results) {
    return (
      <div className="rhs-body">
        {filterBar}
        <div className="empty-state">
          <div className="spinner" />
        </div>
      </div>
    )
  }
  if (!results.length) {
    return (
      <div className="rhs-body">
        {filterBar}
        <div className="empty-state">
          <Search size={40} />
          <h2>{t('search.noResults', { query: rhs.query })}</h2>
          <p>{t('search.noResultsHelp')}</p>
        </div>
      </div>
    )
  }
  return (
    <div className="rhs-body">
      {filterBar}
      {results.map((e, i) => {
        const target = parseEntry(e)
        const room = target ? account.rooms[target.token] : undefined
        return (
          <div
            key={`${e.resourceUrl}-${i}`}
            className="search-result"
            onClick={() => target && void jumpToMessage(accountId, target.token, target.messageId)}
          >
            <div className="sr-channel">{room?.displayName ?? e.title}</div>
            <div className="sr-title">{room ? e.title : ''}</div>
            <div className="sr-text">{e.subline}</div>
          </div>
        )
      })}
      {cursor !== null && results.length >= 30 && (
        <button
          className="btn btn-tertiary small search-more"
          disabled={more}
          onClick={() => void loadMore()}
        >
          {more ? t('common:status.loading') : t('search.moreResults')}
        </button>
      )}
    </div>
  )
}

export function openSearch(accountId: string, query: string): void {
  if (query.trim()) setApp({ rhs: { type: 'search', accountId, query: query.trim() } })
}
