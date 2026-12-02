import { useEffect, useMemo, useState } from 'react'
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
    rhs.type === 'thread' ? threads.find((t) => t.token === rhs.token && t.rootId === rhs.rootId) : undefined

  const room = 'token' in rhs ? account.rooms[rhs.token] : undefined
  const title =
    rhs.type === 'thread'
      ? 'Thread'
      : rhs.type === 'members'
        ? 'Members'
        : rhs.type === 'info'
          ? 'Info'
          : rhs.type === 'shared'
            ? 'Shared items'
            : rhs.type === 'summary'
              ? rhs.rootId
                ? 'Thread summary'
                : 'Summary'
              : rhs.type === 'scheduled'
                ? 'Scheduled messages'
                : rhs.type === 'reminders'
                  ? 'Upcoming reminders'
                  : rhs.type === 'event'
                    ? 'Event'
                    : rhs.type === 'person'
                      ? rhs.name
                      : 'Search Results'
  const sub =
    rhs.type === 'search'
      ? `"${rhs.query}" on ${account.info.label}`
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
        title="Drag to resize · double-click for the default size"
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
            title="Summarize this thread with AI"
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
          title={expanded ? 'Collapse' : 'Expand'}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
        <button className="icon-btn" title="Close" onClick={closeRhs}>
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
            <p>This conversation is no longer available.</p>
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
        {replies.length} {replies.length === 1 ? 'reply' : 'replies'}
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
        placeholder="Reply to thread…"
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
const KIND: Record<string, string> = {
  groups: 'Group',
  circles: 'Team',
  emails: 'Invited by email'
}

const ROLE: Record<number, string> = {
  [ParticipantType.Owner]: 'Owner',
  [ParticipantType.Moderator]: 'Moderator',
  [ParticipantType.GuestModerator]: 'Moderator',
  [ParticipantType.Guest]: 'Guest'
}

function MembersPanel({ account, room }: { account: AccountState; room: Room }) {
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
        {KIND[m.actorType] && <span className="member-kind">{KIND[m.actorType]}</span>}
        {m.actorId === account.user?.id && m.actorType === 'users' ? ' (you)' : ''}
        {m.statusMessage && (
          <div className="role">
            {m.statusIcon} {m.statusMessage}
          </div>
        )}
      </span>
      {ROLE[m.participantType] && <span className="role">{ROLE[m.participantType]}</span>}
      {m.actorType === 'users' && m.actorId !== account.user?.id && (
        <button
          className="icon-btn small"
          title="Send a direct message"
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
          placeholder="Search members"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        {moderator && (room.type === RoomType.Group || room.type === RoomType.Public) && (
          <button
            className="btn btn-tertiary small"
            title="Add people, groups, Teams or guests by email"
            onClick={(e) => setAdding(anchorFrom(e.currentTarget, 'right'))}
          >
            <UserPlus size={14} /> Add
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
      {online.length > 0 && <div className="rhs-section-title">Online — {online.length}</div>}
      {online.map(row)}
      {offline.length > 0 && <div className="rhs-section-title">Offline — {offline.length}</div>}
      {offline.map(row)}
    </div>
  )
}

const LEVELS = [
  { value: NotificationLevel.Always, label: 'All messages' },
  { value: NotificationLevel.Mention, label: 'Mentions only' },
  { value: NotificationLevel.Never, label: 'Never (muted)' }
]

function InfoPanel({ account, room }: { account: AccountState; room: Room }) {
  const accountId = account.info.id
  const link = `${account.info.serverUrl}/index.php/call/${room.token}`
  const typeLabel =
    {
      [RoomType.OneToOne]: 'Direct message',
      [RoomType.Group]: 'Private channel',
      [RoomType.Public]: 'Public channel (anyone with the link can join)',
      [RoomType.Changelog]: 'Changelog',
      [RoomType.OneToOneFormer]: 'Former direct message',
      [RoomType.NoteToSelf]: 'Note to self'
    }[room.type] ?? 'Conversation'

  // A conversation Talk notifies about as it starts out has no level of its own: shown as the one it means
  const level =
    room.notificationLevel === NotificationLevel.Default ? usualLevel(room) : room.notificationLevel

  return (
    <div className="rhs-body">
      <div className="info-block" style={{ paddingTop: 20 }}>
        <div className="label">Type</div>
        <div>{typeLabel}</div>
      </div>
      {room.description && (
        <div className="info-block">
          <div className="label">Description</div>
          <div style={{ whiteSpace: 'pre-wrap' }}>{room.description}</div>
        </div>
      )}
      <div className="info-block">
        <div className="label">
          <Bell size={12} /> Notifications
        </div>
        <select
          className="input"
          value={level}
          onChange={(e) => void setNotificationLevel(accountId, room.token, Number(e.target.value))}
        >
          {LEVELS.map((l) => (
            <option key={l.value} value={l.value}>
              {l.label}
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
            <Phone size={12} /> Join by phone
          </div>
          <div className="info-sip">
            <span>Conversation ID</span>
            <b>{room.token}</b>
            <span>Your PIN</span>
            <b>{room.attendeePin}</b>
          </div>
          <div className="info-muted">
            Call the dial-in number your administrator gave you, then enter these.
          </div>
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
        <div className="label">Link</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className="btn btn-tertiary small"
            onClick={() => void copyText(link, 'Link copied to clipboard')}
          >
            <Copy size={14} /> Copy link
          </button>
          <button
            className="btn btn-tertiary small"
            title="The link with the meeting's time and how to dial in, to paste into a mail or a chat"
            onClick={() => {
              const info = roomMeetingInfo(account.info.id, room.token)
              if (info) copyMeetingInfo(info)
            }}
          >
            <ClipboardCopy size={14} /> Copy details
          </button>
          <button
            className="btn btn-tertiary small"
            onClick={() => void window.hubbub.app.openExternal(link)}
          >
            <ExternalLink size={14} /> Open in browser
          </button>
        </div>
      </div>
    </div>
  )
}

/** This week's events of the conversation (shared ones with the other person in a 1:1), and a way
 *  to add one. */
function UpcomingMeetings({ account, room }: { account: AccountState; room: Room }) {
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
        <CalendarClock size={12} /> Meetings this week
      </div>
      {events?.length ? (
        <div className="info-events">
          {events.map((e, i) => (
            <div key={`${e.start}-${i}`} className="info-event">
              <div className="info-event-name">{e.eventName}</div>
              <div className="info-event-time">
                {formatAt(e.start)} ·{' '}
                {minutes(e) < 60 ? `${minutes(e)} min` : `${+(minutes(e) / 60).toFixed(1)} h`}
                {e.calendars?.[0] && ` · ${e.calendars[0].calendarName}`}
              </div>
            </div>
          ))}
        </div>
      ) : (
        events && <div className="info-muted">Nothing in your calendars for the next 7 days</div>
      )}
      {mayChange(access) && (
        <button
          className="btn btn-tertiary small"
          style={{ marginTop: 8 }}
          onClick={() => setApp({ modal: { type: 'meeting', accountId, token } })}
        >
          <CalendarClock size={14} /> Schedule a meeting…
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

const WHEN: { label: string; days: number | null }[] = [
  { label: 'Any time', days: null },
  { label: 'Today', days: 0 },
  { label: 'Last 7 days', days: 7 },
  { label: 'Last 30 days', days: 30 },
  { label: 'Last year', days: 365 }
]

function SearchPanel({
  account,
  rhs
}: {
  account: AccountState
  rhs: Extract<RhsState, { type: 'search' }>
}) {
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
      <select className="input" aria-label="In" value={inRoom} onChange={(e) => setInRoom(e.target.value)}>
        <option value="">In all conversations</option>
        {rooms.map((r) => (
          <option key={r.token} value={r.token}>
            In {roomTitle(r, account.user?.displayname)}
          </option>
        ))}
      </select>
      <select className="input" aria-label="From" value={from} onChange={(e) => setFrom(e.target.value)}>
        <option value="">From anyone</option>
        <option value="me">From me</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            From {p.name}
          </option>
        ))}
      </select>
      <select
        className="input"
        aria-label="When"
        value={when}
        onChange={(e) => setWhen(Number(e.target.value))}
      >
        {WHEN.map((w, i) => (
          <option key={w.label} value={i}>
            {w.label}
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
          <h2>No results for “{rhs.query}”</h2>
          <p>Check the spelling, try another search or fewer filters.</p>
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
          {more ? 'Loading…' : 'More results'}
        </button>
      )}
    </div>
  )
}

export function openSearch(accountId: string, query: string): void {
  if (query.trim()) setApp({ rhs: { type: 'search', accountId, query: query.trim() } })
}
