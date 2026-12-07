import { useMemo, useState, type DragEvent, type MouseEvent } from 'react'
import {
  Activity,
  ListChecks,
  PanelLeft,
  ArrowDownAZ,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CalendarX,
  BellOff,
  Bell,
  BellRing,
  EyeOff,
  Link2,
  ChevronDown,
  Clock,
  Compass,
  ExternalLink,
  FolderPlus,
  Globe,
  Link,
  Lock,
  LogOut,
  Megaphone,
  MessageSquarePlus,
  MessagesSquare,
  Sun,
  MoreVertical,
  NotebookPen,
  Pencil,
  Plus,
  Search,
  Settings,
  Star,
  Archive,
  ArrowDown,
  ArrowUp,
  RotateCcw,
  BookmarkCheck,
  ArchiveRestore,
  Trash2,
  UserPlus,
  UserX,
  Users,
  Phone,
  CheckCheck,
  MailWarning,
  FolderInput,
  ArrowLeft,
  ClipboardCopy
} from 'lucide-react'
import { toHubbubLink } from '@shared/deep-link'
import { NotificationLevel, RoomType, type Room } from '@shared/talk-types'
import { isDirect, visibleRooms, type SidebarCategory } from '@renderer/lib/categories'
import { formatEventRange, formatEventTime, isMeeting, isOngoing } from '@renderer/lib/events'
import { hasFeature, setApp, useActiveAccount, type AccountState } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import {
  confirmDeleteCategory,
  confirmLeaveRoom,
  copyText,
  markRoomRead,
  markUnread,
  moveCategoryTo,
  moveRoomToCategory,
  openRoom,
  setCategoryCollapsed,
  setMeeting,
  setImportant,
  setMuted,
  setSensitive,
  showActivityView,
  showFollowUpView,
  showThreadsView,
  showTodayView,
  sidebarCategories,
  toggleFavorite,
  setArchived
} from '@renderer/sync/actions'
import { copyMeetingInfo, inCalendar, roomMeetingInfo } from '@renderer/sync/meeting-info'
import { getSync, roomMentionCount } from '@renderer/sync/engine'
import { useThreads } from '@renderer/sync/threads'
import { useFeatureOn } from '@renderer/sync/features'
import { useCall } from '@renderer/store/call'
import { CallWidget } from '../calls/CallWidget'
import { MeetingStrip } from '../calendar/CalendarSidebar'
import { Avatar } from '../common/Avatar'
import { ConnectionNotice } from '../common/Connection'
import { addShortcut } from '@renderer/sync/shortcuts'
import {
  anchorFrom,
  Menu,
  MenuItem,
  MenuSeparator,
  MenuTitle,
  useMenuState,
  type Anchor
} from '../common/Menu'
import { isGroupMessage, roomTitle } from '@renderer/lib/rooms'
import { calendarAccess, mayChange } from '@renderer/sync/calendar-access'
import { keepConversation } from '@renderer/sync/moderation'
import { canKeep } from '../channel/KeepBar'
import { useFollowUpDue } from '@renderer/sync/followup'
import { VipBadge } from '../common/VipStar'
import { useDropTarget } from '../common/drop'
import { dropInConversation, dropInFollowUp } from '@renderer/sync/drops'

const isMac = window.hubbub.platform === 'darwin'

export function Sidebar() {
  const account = useActiveAccount()
  // sidebarCategories reads preferences directly; subscribing here re-renders when they change
  const prefs = usePrefs()
  const categories = useMemo(
    () => (account ? sidebarCategories(account) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [account, prefs]
  )
  const headerMenu = useMenuState()
  const plusMenu = useMenuState()
  const unreadThreads = useThreads(account).filter((t) => t.following && t.unread).length
  const todayOn = useFeatureOn('today')
  const threadsOn = useFeatureOn('threads')
  const activityOn = useFeatureOn('activity')
  const followUpOn = useFeatureOn('followup')
  const followUpDue = useFollowUpDue(account?.info.id)
  const followDrop = useDropTarget(['mail', 'message', 'file', 'person'], (item) => {
    if (account) void dropInFollowUp(account.info.id, item)
  })

  if (!account)
    return (
      <aside className="sidebar">
        <CallWidget />
      </aside>
    )
  const accountId = account.info.id
  const threads = threadsOn && hasFeature(account, 'threads')

  return (
    <aside className="sidebar" role="navigation" aria-label="Sidebar">
      <div className="sidebar-header">
        <button
          className="sidebar-header-title"
          onClick={(e) => headerMenu.open(anchorFrom(e.currentTarget), true)}
        >
          <span>{account.info.label}</span>
          <ChevronDown size={16} />
        </button>
        <button
          className="round-btn"
          title="Add channels"
          onClick={(e) => plusMenu.open(anchorFrom(e.currentTarget, 'right'), true)}
        >
          <Plus size={18} />
        </button>
      </div>

      <button className="sidebar-find" onClick={() => setApp({ modal: { type: 'switcher' } })}>
        <Search size={14} />
        Find channel
        <kbd>{isMac ? '⌘K' : 'Ctrl+K'}</kbd>
      </button>

      <ConnectionNotice
        account={account}
        onSignIn={() => signInAgain(account)}
        onReviewCertificate={() => void reviewCertificate(account)}
      />

      <div className="sidebar-scroll">
        {todayOn && (
          <div
            className={`sidebar-item sidebar-item-static${account.view === 'today' ? ' active' : ''}`}
            onClick={() => showTodayView(accountId)}
          >
            <span className="sidebar-item-icon">
              <Sun size={18} />
            </span>
            <span className="sidebar-item-name">Today</span>
          </div>
        )}
        {threads && (
          <div
            className={`sidebar-item sidebar-item-static${account.view === 'threads' ? ' active' : ''}${
              unreadThreads ? ' unread' : ''
            }`}
            onClick={() => showThreadsView(accountId)}
          >
            <span className="sidebar-item-icon">
              <MessagesSquare size={18} />
            </span>
            <span className="sidebar-item-name">Threads</span>
            {unreadThreads > 0 && (
              <span className="sidebar-badge" title={`${unreadThreads} unread`}>
                {unreadThreads > 99 ? '99+' : unreadThreads}
              </span>
            )}
          </div>
        )}
        {activityOn && (
          <div
            className={`sidebar-item sidebar-item-static${account.view === 'activity' ? ' active' : ''}`}
            onClick={() => showActivityView(accountId)}
          >
            <span className="sidebar-item-icon">
              <Activity size={18} />
            </span>
            <span className="sidebar-item-name">Activity</span>
          </div>
        )}
        {followUpOn && (
          <div
            className={`sidebar-item sidebar-item-static${account.view === 'followup' ? ' active' : ''}${followDrop.over ? ' drop-target' : ''}`}
            onClick={() => showFollowUpView(accountId)}
            {...followDrop.props}
          >
            <span className="sidebar-item-icon">
              <ListChecks size={18} />
            </span>
            <span className="sidebar-item-name">Follow up</span>
            {followUpDue > 0 && (
              <span className="sidebar-badge" title={`${followUpDue} due today or overdue`}>
                {followUpDue > 99 ? '99+' : followUpDue}
              </span>
            )}
          </div>
        )}
        {categories.map((cat, i) => (
          <Category key={cat.id} account={account} cat={cat} index={i} count={categories.length} />
        ))}
        {account.roomsLoaded && Object.keys(account.rooms).length === 0 && (
          <div className="sidebar-empty">No conversations yet</div>
        )}
      </div>

      <MeetingStrip accountId={accountId} />
      <CallWidget />

      {headerMenu.state && (
        <Menu anchor={headerMenu.state.anchor} onClose={headerMenu.close}>
          <MenuItem
            icon={<Settings size={18} />}
            label="Server settings…"
            onClick={() => {
              headerMenu.close()
              setApp({ modal: { type: 'server-settings', accountId } })
            }}
          />
          <MenuItem
            icon={<ExternalLink size={18} />}
            label="Open Talk in browser"
            onClick={() => {
              headerMenu.close()
              void window.hubbub.app.openExternal(`${account.info.serverUrl}/index.php/apps/spreed/`)
            }}
          />
          <MenuSeparator />
          <MenuItem
            icon={<FolderPlus size={18} />}
            label="Create new category"
            onClick={() => {
              headerMenu.close()
              setApp({ modal: { type: 'category-name', accountId } })
            }}
          />
          <MenuSeparator />
          <MenuItem
            icon={<LogOut size={18} />}
            danger
            label="Sign out of this server"
            onClick={() => {
              headerMenu.close()
              setApp({ modal: { type: 'server-settings', accountId } })
            }}
          />
        </Menu>
      )}

      {plusMenu.state && (
        <Menu anchor={plusMenu.state.anchor} onClose={plusMenu.close}>
          <MenuItem
            icon={<MessageSquarePlus size={18} />}
            label="Create new channel"
            onClick={() => {
              plusMenu.close()
              setApp({ modal: { type: 'new-conversation', kind: 'channel' } })
            }}
          />
          <MenuItem
            icon={<UserPlus size={18} />}
            label="Open a direct message"
            onClick={() => {
              plusMenu.close()
              setApp({ modal: { type: 'new-conversation', kind: 'dm' } })
            }}
          />
          <MenuItem
            icon={<Phone size={18} />}
            label="Start a call"
            onClick={() => {
              plusMenu.close()
              setApp({ modal: { type: 'new-conversation', kind: 'call' } })
            }}
          />
          <MenuItem
            icon={<Compass size={18} />}
            label="Browse channels"
            onClick={() => {
              plusMenu.close()
              setApp({ modal: { type: 'browse' } })
            }}
          />
          <MenuSeparator />
          <MenuItem
            icon={<FolderPlus size={18} />}
            label="Create new category"
            onClick={() => {
              plusMenu.close()
              setApp({ modal: { type: 'category-name', accountId } })
            }}
          />
        </Menu>
      )}
    </aside>
  )
}

export function signInAgain(account: AccountState): void {
  setApp({ modal: { type: 'add-server', serverUrl: account.info.serverUrl } })
}

export async function reviewCertificate(account: AccountState): Promise<void> {
  const cert = await window.hubbub.certificates.rejected(account.info.serverUrl)
  if (cert) setApp({ modal: { type: 'certificate', accountId: account.info.id, cert } })
  else void getSync(account.info.id)?.poke()
}

const DRAG_TYPE = 'application/x-hubbub-room'
const CATEGORY_DRAG_TYPE = 'application/x-hubbub-category'

export const PAST_MEETING_OPTIONS: { days: number | null; label: string }[] = [
  { days: 1, label: 'Until a day after' },
  { days: 7, label: 'Until a week after' },
  { days: 30, label: 'Until 30 days after' },
  { days: null, label: 'Always' }
]

function Category({
  account,
  cat,
  index,
  count
}: {
  account: AccountState
  cat: SidebarCategory
  /** Where it is among the shown categories, for moving it */
  index: number
  count: number
}) {
  const accountId = account.info.id
  // A conversation dropped into this category, or a category dropped above it
  const [drop, setDrop] = useState<'room' | 'category' | null>(null)
  const customOrder = usePrefs((s) => !!s.categoryOrder[accountId])
  const menu = useMenuState()
  const rooms = visibleRooms(cat, account.view === 'room' ? account.activeToken : null)
  const setSort = usePrefs((s) => s.setSortMode)
  const hidePastDays = usePrefs((s) => s.hidePastMeetingsDays)

  const onDragOver = (e: DragEvent): void => {
    // A dragged category goes above this one
    if (e.dataTransfer.types.includes(CATEGORY_DRAG_TYPE)) {
      e.preventDefault()
      setDrop('category')
      return
    }
    if (cat.kind === 'archived' || !e.dataTransfer.types.includes(DRAG_TYPE)) return
    e.preventDefault()
    setDrop('room')
  }
  const onDrop = (e: DragEvent): void => {
    setDrop(null)
    const moved = e.dataTransfer.getData(CATEGORY_DRAG_TYPE)
    if (moved) {
      if (moved !== cat.id) {
        const from = sidebarCategories(account).findIndex((c) => c.id === moved)
        moveCategoryTo(accountId, moved, from < index ? index - 1 : index)
      }
      return
    }
    const token = e.dataTransfer.getData(DRAG_TYPE)
    if (!token) return
    const target = cat.kind === 'channels' || cat.kind === 'dms' ? 'none' : cat.id
    void moveRoomToCategory(accountId, token, target)
  }

  return (
    <div
      className={`category${drop === 'room' ? ' drop-target' : drop === 'category' ? ' drop-above' : ''}`}
      onDragOver={onDragOver}
      onDragLeave={() => setDrop(null)}
      onDrop={onDrop}
    >
      <div
        className={`category-header${cat.collapsed ? ' collapsed' : ''}`}
        onClick={() => void setCategoryCollapsed(accountId, cat)}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(CATEGORY_DRAG_TYPE, cat.id)
          e.dataTransfer.effectAllowed = 'move'
        }}
      >
        <ChevronDown size={14} className="chev" />
        <span className="category-name">{cat.name}</span>
        <span className={`category-actions${menu.state ? ' open' : ''}`}>
          <button
            className="mini-btn"
            title="Category options"
            onClick={(e) => {
              e.stopPropagation()
              menu.open(anchorFrom(e.currentTarget), true)
            }}
          >
            <MoreVertical size={14} />
          </button>
          {cat.kind === 'dms' && (
            <button
              className="mini-btn"
              title="Write a direct message"
              onClick={(e) => {
                e.stopPropagation()
                setApp({ modal: { type: 'new-conversation', kind: 'dm' } })
              }}
            >
              <Plus size={14} />
            </button>
          )}
        </span>
      </div>
      {rooms.map((room) => (
        <RoomItem key={room.token} account={account} room={room} />
      ))}

      {menu.state && (
        <Menu anchor={menu.state.anchor} onClose={menu.close}>
          {cat.kind === 'custom' && (
            <>
              <MenuItem
                icon={<Pencil size={18} />}
                label="Rename category"
                onClick={() => {
                  menu.close()
                  setApp({
                    modal: { type: 'category-name', accountId, categoryId: cat.id, initial: cat.name }
                  })
                }}
              />
              <MenuItem
                icon={<Trash2 size={18} />}
                label="Delete category"
                danger
                onClick={() => {
                  menu.close()
                  confirmDeleteCategory(accountId, cat)
                }}
              />
              <MenuSeparator />
            </>
          )}
          {cat.kind === 'meetings' ? (
            <>
              <MenuTitle>Show past meetings</MenuTitle>
              {PAST_MEETING_OPTIONS.map((o) => (
                <MenuItem
                  key={String(o.days)}
                  icon={<CalendarClock size={18} />}
                  label={o.label}
                  checked={hidePastDays === o.days}
                  onClick={() => {
                    menu.close()
                    usePrefs.getState().set({ hidePastMeetingsDays: o.days })
                  }}
                />
              ))}
            </>
          ) : (
            <>
              <MenuTitle>Sort</MenuTitle>
              <MenuItem
                icon={<ArrowDownAZ size={18} />}
                label="Alphabetically"
                checked={cat.sortMode === 'alpha'}
                onClick={() => {
                  menu.close()
                  setSort(accountId, cat.id, 'alpha')
                }}
              />
              <MenuItem
                icon={<Clock size={18} />}
                label="Recent activity"
                checked={cat.sortMode === 'recent'}
                onClick={() => {
                  menu.close()
                  setSort(accountId, cat.id, 'recent')
                }}
              />
            </>
          )}
          <MenuSeparator />
          {index > 0 && (
            <MenuItem
              icon={<ArrowUp size={18} />}
              label="Move up"
              onClick={() => {
                menu.close()
                moveCategoryTo(accountId, cat.id, index - 1)
              }}
            />
          )}
          {index < count - 1 && (
            <MenuItem
              icon={<ArrowDown size={18} />}
              label="Move down"
              onClick={() => {
                menu.close()
                moveCategoryTo(accountId, cat.id, index + 1)
              }}
            />
          )}
          {customOrder && (
            <MenuItem
              icon={<RotateCcw size={18} />}
              label="Usual category order"
              onClick={() => {
                menu.close()
                moveCategoryTo(accountId, null)
              }}
            />
          )}
          <MenuSeparator />
          <MenuItem
            icon={<FolderPlus size={18} />}
            label="Create new category"
            onClick={() => {
              menu.close()
              setApp({ modal: { type: 'category-name', accountId } })
            }}
          />
        </Menu>
      )}
    </div>
  )
}

export function RoomIcon({ accountId, room, size = 18 }: { accountId: string; room: Room; size?: number }) {
  const overrides = usePrefs((s) => s.meetingOverrides[accountId])
  // A picture the conversation's moderators chose
  if (room.isCustomAvatar && room.type !== RoomType.OneToOne) {
    return (
      <Avatar
        accountId={accountId}
        roomToken={room.token}
        roomVersion={room.avatarVersion}
        name={room.displayName}
        size={size + 2}
      />
    )
  }
  if (isMeeting(room, overrides)) return <CalendarDays size={size} />
  if (isGroupMessage(room)) return <Users size={size} />
  switch (room.type) {
    case RoomType.OneToOne:
      return (
        <Avatar
          accountId={accountId}
          userId={room.name}
          name={room.displayName}
          size={size + 2}
          status={room.status ?? 'offline'}
        />
      )
    case RoomType.NoteToSelf:
      return <NotebookPen size={size} />
    case RoomType.Public:
      return <Globe size={size} />
    case RoomType.Changelog:
      return <Megaphone size={size} />
    case RoomType.OneToOneFormer:
      return <UserX size={size} />
    default:
      return <Lock size={size} />
  }
}

function RoomItem({ account, room }: { account: AccountState; room: Room }) {
  const accountId = account.info.id
  const active = account.view === 'room' && account.activeToken === room.token
  const mentions = roomMentionCount(room)
  const muted = room.notificationLevel === NotificationLevel.Never
  const unread = room.unreadMessages > 0 && !muted
  const eventLabel = formatEventTime(room)
  const meeting = isMeeting(
    room,
    usePrefs((s) => s.meetingOverrides[accountId])
  )
  const [menu, setMenu] = useState<{ anchor: Anchor; mode: 'main' | 'move' } | null>(null)
  const [dragging, setDragging] = useState(false)
  const inCall = useCall((s) => s.active?.accountId === accountId && s.active.token === room.token)
  // A mail, message, file or person from another part, shared in this conversation
  const drop = useDropTarget(
    ['mail', 'message', 'file', 'person'],
    (item) => void dropInConversation(accountId, room.token, item)
  )

  const openMenu = (e: MouseEvent, fromButton: boolean): void => {
    e.preventDefault()
    e.stopPropagation()
    setMenu({
      anchor: fromButton ? anchorFrom(e.currentTarget) : { x: e.clientX, y: e.clientY },
      mode: 'main'
    })
  }
  const close = (): void => setMenu(null)
  const run = (fn: () => unknown) => (): void => {
    close()
    void fn()
  }

  return (
    <>
      <div
        className={`sidebar-item${active ? ' active' : ''}${unread ? ' unread' : ''}${muted ? ' muted' : ''}${dragging ? ' dragging' : ''}${drop.over ? ' drop-target' : ''}`}
        {...drop.props}
        onClick={() => openRoom(accountId, room.token)}
        onContextMenu={(e) => openMenu(e, false)}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(DRAG_TYPE, room.token)
          e.dataTransfer.effectAllowed = 'move'
          setDragging(true)
        }}
        onDragEnd={() => setDragging(false)}
        title={[room.displayName, formatEventRange(room)].filter(Boolean).join('\n')}
      >
        <span className="sidebar-item-icon">
          <RoomIcon accountId={accountId} room={room} />
        </span>
        <span className="sidebar-item-name">{roomTitle(room, account.user?.displayname)}</span>
        {room.type === RoomType.OneToOne && <VipBadge accountId={accountId} userId={room.name} />}
        {eventLabel && (
          <span className={`sidebar-item-meta${isOngoing(room) ? ' now' : ''}`}>{eventLabel}</span>
        )}
        {room.hasCall && (
          <span
            className={`sidebar-call${inCall ? ' joined' : ''}`}
            title={inCall ? 'You are in this call' : 'Call in progress'}
          >
            <Phone size={13} />
          </span>
        )}
        {mentions > 0 && <span className="sidebar-badge">{mentions > 99 ? '99+' : mentions}</span>}
        <button className={`mini-btn item-menu-btn${menu ? ' open' : ''}`} onClick={(e) => openMenu(e, true)}>
          <MoreVertical size={14} />
        </button>
      </div>

      {menu?.mode === 'main' && (
        <Menu anchor={menu.anchor} onClose={close}>
          <MenuItem
            icon={<Star size={18} />}
            label={room.isFavorite ? 'Unfavorite' : 'Favorite'}
            onClick={run(() => toggleFavorite(accountId, room.token))}
          />
          {hasFeature(account, 'archived-conversations-v2') && room.type !== RoomType.NoteToSelf && (
            <MenuItem
              icon={room.isArchived ? <ArchiveRestore size={18} /> : <Archive size={18} />}
              label={room.isArchived ? 'Unarchive' : 'Archive'}
              onClick={run(() => setArchived(accountId, room.token, !room.isArchived))}
            />
          )}
          {canKeep(account, room) && (
            <MenuItem
              icon={<BookmarkCheck size={18} />}
              label="Keep forever (Talk won’t delete it)"
              onClick={run(() => keepConversation(accountId, room))}
            />
          )}
          <MenuItem
            icon={muted ? <Bell size={18} /> : <BellOff size={18} />}
            label={muted ? 'Unmute conversation' : 'Mute conversation'}
            onClick={run(() => setMuted(accountId, room.token, !muted))}
          />
          {hasFeature(account, 'important-conversations') && (
            <MenuItem
              icon={<BellRing size={18} />}
              label="Important (notify on Do not disturb)"
              checked={!!room.isImportant}
              onClick={run(() => setImportant(accountId, room.token, !room.isImportant))}
            />
          )}
          {hasFeature(account, 'sensitive-conversations') && (
            <MenuItem
              icon={<EyeOff size={18} />}
              label="Sensitive (hide text in notifications)"
              checked={!!room.isSensitive}
              onClick={run(() => setSensitive(accountId, room.token, !room.isSensitive))}
            />
          )}
          {room.unreadMessages > 0 ? (
            <MenuItem
              icon={<CheckCheck size={18} />}
              label="Mark as read"
              onClick={run(() => markRoomRead(accountId, room.token))}
            />
          ) : (
            hasFeature(account, 'chat-unread') && (
              <MenuItem
                icon={<MailWarning size={18} />}
                label="Mark as unread"
                onClick={run(() => markUnread(accountId, room.token))}
              />
            )
          )}
          <MenuSeparator />
          <MenuItem
            icon={<FolderInput size={18} />}
            label="Move to…"
            onClick={() => setMenu({ anchor: menu.anchor, mode: 'move' })}
          />
          {!isDirect(room) && (
            <MenuItem
              icon={meeting ? <CalendarX size={18} /> : <CalendarPlus size={18} />}
              label={meeting ? 'Not a meeting' : 'Mark as meeting'}
              onClick={run(() => setMeeting(accountId, room.token, !meeting))}
            />
          )}
          {hasFeature(account, 'schedule-meeting') &&
            room.type !== RoomType.NoteToSelf &&
            mayChange(calendarAccess(accountId)) && (
              <MenuItem
                icon={<CalendarClock size={18} />}
                label="Schedule a meeting…"
                onClick={run(() => setApp({ modal: { type: 'meeting', accountId, token: room.token } }))}
              />
            )}
          <MenuItem
            icon={<Link size={18} />}
            label="Copy link"
            onClick={run(() =>
              copyText(`${account.info.serverUrl}/index.php/call/${room.token}`, 'Link copied to clipboard')
            )}
          />
          <MenuItem
            icon={<Link2 size={18} />}
            label="Copy Hubbub link"
            onClick={run(() =>
              copyText(
                toHubbubLink(`${account.info.serverUrl}/index.php/call/${room.token}`),
                'Hubbub link copied: it opens the conversation in Hubbub'
              )
            )}
          />
          <MenuItem
            icon={<PanelLeft size={18} />}
            label="Add to the left bar"
            onClick={run(() =>
              addShortcut(
                accountId,
                { kind: 'conversation', token: room.token },
                roomTitle(room, account.user?.displayname)
              )
            )}
          />
          {(meeting || inCalendar(accountId, room.token)) && (
            <MenuItem
              icon={<ClipboardCopy size={18} />}
              label="Copy meeting details"
              onClick={run(() => {
                const info = roomMeetingInfo(accountId, room.token)
                if (info) copyMeetingInfo(info)
              })}
            />
          )}
          {room.canLeaveConversation !== false && room.type !== RoomType.NoteToSelf && (
            <>
              <MenuSeparator />
              <MenuItem
                icon={<LogOut size={18} />}
                danger
                label={room.type === RoomType.OneToOne ? 'Close conversation' : 'Leave channel'}
                onClick={run(() => confirmLeaveRoom(accountId, room.token))}
              />
            </>
          )}
        </Menu>
      )}
      {menu?.mode === 'move' && (
        <MoveMenu account={account} room={room} anchor={menu.anchor} onClose={close} />
      )}
    </>
  )
}

function MoveMenu({
  account,
  room,
  anchor,
  onClose
}: {
  account: AccountState
  room: Room
  anchor: Anchor
  onClose: () => void
}) {
  const accountId = account.info.id
  const cats = sidebarCategories(account).filter((c) => c.kind === 'custom')
  const current = cats.find((c) => c.rooms.some((r) => r.token === room.token))?.id
  const inMeetings = isMeeting(room, usePrefs.getState().meetingOverrides[accountId])
  const move = (target: string) => (): void => {
    onClose()
    void moveRoomToCategory(accountId, room.token, target)
  }
  return (
    <Menu anchor={anchor} onClose={onClose}>
      <MenuTitle>Move to</MenuTitle>
      <MenuItem
        icon={<Star size={18} />}
        label="Favorites"
        checked={room.isFavorite}
        onClick={move('favorites')}
      />
      {cats.map((c) => (
        <MenuItem
          key={c.id}
          icon={<FolderInput size={18} />}
          label={c.name}
          checked={!room.isFavorite && current === c.id}
          onClick={move(c.id)}
        />
      ))}
      {!isDirect(room) && (
        <MenuItem
          icon={<CalendarDays size={18} />}
          label="Meetings"
          checked={!room.isFavorite && !current && inMeetings}
          onClick={move('meetings')}
        />
      )}
      <MenuItem
        icon={<ArrowLeft size={18} />}
        label={room.type === RoomType.OneToOne ? 'Direct Messages' : 'Channels'}
        checked={!room.isFavorite && !current && !inMeetings}
        onClick={move('none')}
      />
      <MenuSeparator />
      <MenuItem
        icon={<FolderPlus size={18} />}
        label="New category…"
        onClick={() => {
          onClose()
          setApp({ modal: { type: 'category-name', accountId, moveToken: room.token } })
        }}
      />
    </Menu>
  )
}
