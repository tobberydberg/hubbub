import { useMemo, useState, type DragEvent, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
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
  ExternalLink,
  FolderPlus,
  Globe,
  Link,
  Lock,
  LogOut,
  Megaphone,
  MessagesSquare,
  Inbox,
  PencilLine,
  MoreVertical,
  NotebookPen,
  Pencil,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Star,
  Archive,
  ArrowDown,
  ArrowUp,
  RotateCcw,
  BookmarkCheck,
  ArchiveRestore,
  Trash2,
  UserX,
  Users,
  Phone,
  CheckCheck,
  MailWarning,
  FolderInput,
  ArrowLeft,
  ClipboardCopy,
  CloudUpload,
  TriangleAlert
} from 'lucide-react'
import { toHubbubLink } from '@shared/deep-link'
import { NotificationLevel, RoomType, type Room } from '@shared/talk-types'
import { isDirect, visibleRooms, type SidebarCategory } from '@renderer/lib/categories'
import { formatEventRange, formatEventTime, isMeeting, isOngoing } from '@renderer/lib/events'
import { hasFeature, setApp, useActiveAccount, useApp, type AccountState } from '@renderer/store/app'
import { draftsOf, unreadCount, unreadRooms } from '@renderer/lib/chat-lists'
import { usePrefs } from '@renderer/store/prefs'
import { useCalendar } from '@renderer/store/calendar'
import { chatOutboxOf } from '@renderer/lib/chat-outbox'
import { useOffline } from '@renderer/sync/offline'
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
  movableCategories,
  showChatList,
  showThreadsView,
  sidebarCategories,
  toggleFavorite,
  setArchived
} from '@renderer/sync/actions'
import { copyMeetingInfo, inCalendar, roomMeetingInfo } from '@renderer/sync/meeting-info'
import { getSync, roomMentionCount } from '@renderer/sync/engine'
import { useThreads } from '@renderer/sync/threads'
import { useFeatureOn, useHasTalk } from '@renderer/sync/features'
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
import { VipBadge } from '../common/VipStar'
import { useDropTarget } from '../common/drop'
import { dropInConversation } from '@renderer/sync/drops'
import { useRovingList } from '../common/roving'
import { openPartSettings } from '../common/PartSettings'
import { ChatAddMenu } from './NewActions'
import { SidebarHead } from './SidebarHead'

const isMac = window.hubbub.platform === 'darwin'

export function Sidebar() {
  const { t, i18n } = useTranslation()
  const account = useActiveAccount()
  // sidebarCategories reads preferences directly; subscribing here re-renders when they change (and the
  // categories' names come in the window's language)
  const prefs = usePrefs()
  // …and when the calendar's coming events change (they say when meeting conversations really are)
  const upcoming = useCalendar((s) => (account ? s.accounts[account.info.id]?.upcoming : null))
  const categories = useMemo(
    () => (account ? sidebarCategories(account) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [account, prefs, upcoming, i18n.language]
  )
  const headerMenu = useMenuState()
  const plusMenu = useMenuState()
  const unreadThreads = useThreads(account).filter((x) => x.following && x.unread).length
  const threadsOn = useFeatureOn('threads')
  // A server without Talk has no conversations: its parts are in the left bar
  const talk = useHasTalk(account?.info.id)
  const drafts = useApp((s) => s.drafts)
  const draftTimes = useApp((s) => s.draftTimes)
  // One Tab stop for the list: ↑ ↓ Home End, typing a name, Enter opens; ← → close and open a category
  const roving = useRovingList({
    item: '.sidebar-item, .category-header',
    current: '.sidebar-item.active',
    name: '.sidebar-item-name, .category-name',
    onKey: (e, row) => {
      if (!row.matches('.category-header') || e.target !== row) return false
      const open = row.getAttribute('aria-expanded') === 'true'
      if ((e.key === 'ArrowLeft' && open) || (e.key === 'ArrowRight' && !open)) {
        e.preventDefault()
        row.click()
        return true
      }
      return false
    }
  })

  if (!account)
    return (
      <aside className="sidebar">
        <CallWidget />
      </aside>
    )
  const accountId = account.info.id
  const threads = talk && threadsOn && hasFeature(account, 'threads')
  // Unread and Drafts, under Threads: bold while they hold something
  const unreadList = unreadRooms(Object.values(account.rooms), prefs.showArchived)
  const unreadMessages = unreadCount(unreadList)
  const draftCount = draftsOf(accountId, drafts, draftTimes).filter((d) => account.rooms[d.token]).length
  // Unread at the top of the list doesn't move with the others
  const movable = categories.filter((c) => c.kind !== 'unread')

  return (
    <aside className="sidebar" role="navigation" aria-label={t('sidebar.label')}>
      <SidebarHead
        title={
          <button
            className="sidebar-header-title"
            onClick={(e) => headerMenu.open(anchorFrom(e.currentTarget), true)}
          >
            <span>{account.info.label}</span>
            <ChevronDown size={16} />
          </button>
        }
      >
        {talk && (
          <button
            className="round-btn"
            title={t('sidebar.addChannels')}
            onClick={(e) => plusMenu.open(anchorFrom(e.currentTarget, 'right'), true)}
          >
            <Plus size={18} />
          </button>
        )}
      </SidebarHead>

      {talk && (
        <button className="sidebar-find" onClick={() => setApp({ modal: { type: 'switcher' } })}>
          <Search size={14} />
          {t('sidebar.findChannel')}
          <kbd>{isMac ? '⌘K' : 'Ctrl+K'}</kbd>
        </button>
      )}

      <ConnectionNotice
        account={account}
        onSignIn={() => signInAgain(account)}
        onReviewCertificate={() => void reviewCertificate(account)}
      />

      <div className="sidebar-scroll" {...roving}>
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
            <span className="sidebar-item-name">{t('sidebar.threads')}</span>
            {unreadThreads > 0 && (
              <span className="sidebar-badge" title={t('sidebar.unreadThreads', { count: unreadThreads })}>
                {unreadThreads > 99 ? '99+' : unreadThreads}
              </span>
            )}
          </div>
        )}
        {talk && (
          <div
            className={`sidebar-item sidebar-item-static${account.view === 'unread' ? ' active' : ''}${
              unreadList.length ? ' unread' : ''
            }`}
            aria-current={account.view === 'unread' ? 'page' : undefined}
            onClick={() => showChatList(accountId, 'unread')}
          >
            <span className="sidebar-item-icon">
              <Inbox size={18} />
            </span>
            <span className="sidebar-item-name">{t('sidebar.unread')}</span>
            {unreadMessages > 0 && (
              <span className="sidebar-badge" title={t('sidebar.unreadIn', { count: unreadMessages })}>
                {unreadMessages > 99 ? '99+' : unreadMessages}
              </span>
            )}
          </div>
        )}
        {talk && (
          <div
            className={`sidebar-item sidebar-item-static${account.view === 'drafts' ? ' active' : ''}${
              draftCount ? ' unread' : ''
            }`}
            aria-current={account.view === 'drafts' ? 'page' : undefined}
            onClick={() => showChatList(accountId, 'drafts')}
          >
            <span className="sidebar-item-icon">
              <PencilLine size={18} />
            </span>
            <span className="sidebar-item-name">{t('sidebar.drafts')}</span>
            {draftCount > 0 && (
              <span className="sidebar-badge quiet" title={t('sidebar.draftCount', { count: draftCount })}>
                {draftCount > 99 ? '99+' : draftCount}
              </span>
            )}
          </div>
        )}
        {talk &&
          categories.map((cat) => (
            <Category
              key={cat.id}
              account={account}
              cat={cat}
              index={movable.indexOf(cat)}
              count={movable.length}
            />
          ))}
        {talk && account.roomsLoaded && Object.keys(account.rooms).length === 0 && (
          <div className="sidebar-empty">{t('sidebar.noConversations')}</div>
        )}
        {!talk && account.status === 'online' && (
          <div className="sidebar-empty no-talk-note">{t('noTalk.sidebarNote')}</div>
        )}
      </div>

      <MeetingStrip accountId={accountId} />
      <CallWidget />

      {headerMenu.state && (
        <Menu anchor={headerMenu.state.anchor} onClose={headerMenu.close}>
          <MenuItem
            icon={<Settings size={18} />}
            label={t('header.serverSettings')}
            onClick={() => {
              headerMenu.close()
              setApp({ modal: { type: 'server-settings', accountId } })
            }}
          />
          <ServerMenuItems account={account} onDone={headerMenu.close} />
        </Menu>
      )}

      {talk && plusMenu.state && (
        <ChatAddMenu accountId={accountId} anchor={plusMenu.state.anchor} onClose={plusMenu.close} />
      )}
    </aside>
  )
}

/**
 * What the server's menu offers besides its settings: Chat's settings, Talk in the browser and a new
 * category (with Talk), and signing out. Chat's header menu, or the switcher's in the dock style.
 */
export function ServerMenuItems({ account, onDone }: { account: AccountState; onDone: () => void }) {
  const { t } = useTranslation()
  const accountId = account.info.id
  const talk = useHasTalk(accountId)
  return (
    <>
      {talk && (
        <>
          <MenuItem
            icon={<SlidersHorizontal size={18} />}
            label={t('settingsTidy.partSettings.chat')}
            onClick={() => {
              onDone()
              openPartSettings('chat')
            }}
          />
          <MenuItem
            icon={<ExternalLink size={18} />}
            label={t('sidebar.openTalkInBrowser')}
            onClick={() => {
              onDone()
              void window.hubbub.app.openExternal(`${account.info.serverUrl}/index.php/apps/spreed/`)
            }}
          />
          <MenuSeparator />
          <MenuItem
            icon={<FolderPlus size={18} />}
            label={t('sidebar.createCategory')}
            onClick={() => {
              onDone()
              setApp({ modal: { type: 'category-name', accountId } })
            }}
          />
        </>
      )}
      <MenuSeparator />
      <MenuItem
        icon={<LogOut size={18} />}
        danger
        label={t('sidebar.signOut')}
        onClick={() => {
          onDone()
          setApp({ modal: { type: 'server-settings', accountId } })
        }}
      />
    </>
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

/** The choices; their labels are sidebar.pastMeetings.<labelKey> in common.json */
export const PAST_MEETING_OPTIONS = [
  { days: 1, labelKey: 'day' },
  { days: 7, labelKey: 'week' },
  { days: 30, labelKey: 'days30' },
  { days: null, labelKey: 'always' }
] as const

function Category({
  account,
  cat,
  index,
  count
}: {
  account: AccountState
  cat: SidebarCategory
  /** Where it is among the shown categories that move (-1 for Unread at the top), for moving it */
  index: number
  count: number
}) {
  const { t } = useTranslation()
  const accountId = account.info.id
  // A conversation dropped into this category, or a category dropped above it
  const [drop, setDrop] = useState<'room' | 'category' | null>(null)
  const customOrder = usePrefs((s) => !!s.categoryOrder[accountId])
  const menu = useMenuState()
  const rooms = visibleRooms(cat, account.view === 'room' ? account.activeToken : null)
  const setSort = usePrefs((s) => s.setSortMode)
  const hidePastDays = usePrefs((s) => s.hidePastMeetingsDays)

  // Unread at the top: gathered there, so nothing is moved into it or above it, and it stays first
  const gathered = cat.kind === 'unread'
  const onDragOver = (e: DragEvent): void => {
    if (gathered) return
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
        const from = movableCategories(account).findIndex((c) => c.id === moved)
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
        role="button"
        aria-expanded={!cat.collapsed}
        onClick={() => void setCategoryCollapsed(accountId, cat)}
        onContextMenu={(e) => {
          if (e.target !== e.currentTarget && (e.target as Element).closest('button')) return
          e.preventDefault()
          if (!gathered) menu.open({ x: e.clientX, y: e.clientY }, true)
        }}
        draggable={!gathered}
        onDragStart={(e) => {
          e.dataTransfer.setData(CATEGORY_DRAG_TYPE, cat.id)
          e.dataTransfer.effectAllowed = 'move'
        }}
      >
        <ChevronDown size={14} className="chev" />
        <span className="category-name">{cat.name}</span>
        <span className={`category-actions${menu.state ? ' open' : ''}`}>
          {gathered && (
            <button
              className="mini-btn"
              title={t('sidebar.markAllRead')}
              onClick={(e) => {
                e.stopPropagation()
                for (const r of cat.rooms) if (r.unreadMessages > 0) void markRoomRead(accountId, r.token)
              }}
            >
              <CheckCheck size={14} />
            </button>
          )}
          {!gathered && (
            <button
              className="mini-btn"
              title={t('sidebar.categoryOptions')}
              onClick={(e) => {
                e.stopPropagation()
                menu.open(anchorFrom(e.currentTarget), true)
              }}
            >
              <MoreVertical size={14} />
            </button>
          )}
          {cat.kind === 'dms' && (
            <button
              className="mini-btn"
              title={t('sidebar.writeDm')}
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
                label={t('sidebar.renameCategory')}
                onClick={() => {
                  menu.close()
                  setApp({
                    modal: { type: 'category-name', accountId, categoryId: cat.id, initial: cat.name }
                  })
                }}
              />
              <MenuItem
                icon={<Trash2 size={18} />}
                label={t('sidebar.deleteCategory')}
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
              <MenuTitle>{t('sidebar.pastMeetings.title')}</MenuTitle>
              {PAST_MEETING_OPTIONS.map((o) => (
                <MenuItem
                  key={String(o.days)}
                  icon={<CalendarClock size={18} />}
                  label={t(`sidebar.pastMeetings.${o.labelKey}`)}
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
              <MenuTitle>{t('sidebar.sort')}</MenuTitle>
              <MenuItem
                icon={<ArrowDownAZ size={18} />}
                label={t('sidebar.alphabetically')}
                checked={cat.sortMode === 'alpha'}
                onClick={() => {
                  menu.close()
                  setSort(accountId, cat.id, 'alpha')
                }}
              />
              <MenuItem
                icon={<Clock size={18} />}
                label={t('sidebar.recentActivity')}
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
              label={t('sidebar.moveUp')}
              onClick={() => {
                menu.close()
                moveCategoryTo(accountId, cat.id, index - 1)
              }}
            />
          )}
          {index < count - 1 && (
            <MenuItem
              icon={<ArrowDown size={18} />}
              label={t('sidebar.moveDown')}
              onClick={() => {
                menu.close()
                moveCategoryTo(accountId, cat.id, index + 1)
              }}
            />
          )}
          {customOrder && (
            <MenuItem
              icon={<RotateCcw size={18} />}
              label={t('sidebar.usualCategoryOrder')}
              onClick={() => {
                menu.close()
                moveCategoryTo(accountId, null)
              }}
            />
          )}
          <MenuSeparator />
          <MenuItem
            icon={<FolderPlus size={18} />}
            label={t('sidebar.createCategory')}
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
  const { t } = useTranslation()
  const accountId = account.info.id
  const active = account.view === 'room' && account.activeToken === room.token
  const mentions = roomMentionCount(room, account.notifications)
  const muted = room.notificationLevel === NotificationLevel.Never
  // Bold also when muted; a muted conversation never gets a number (roomMentionCount)
  const unread = room.unreadMessages > 0
  const eventLabel = formatEventTime(room)
  const meeting = isMeeting(
    room,
    usePrefs((s) => s.meetingOverrides[accountId])
  )
  const [menu, setMenu] = useState<{ anchor: Anchor; mode: 'main' | 'move' } | null>(null)
  const [dragging, setDragging] = useState(false)
  const inCall = useCall((s) => s.active?.accountId === accountId && s.active.token === room.token)
  // Messages waiting in the outbox: 'held' when one of them couldn't be sent
  const outbox = useOffline((s) => {
    const waiting = chatOutboxOf(s.queues[accountId] ?? [], room.token)
    return !waiting.length ? null : waiting.some((c) => c.error) ? 'held' : 'waiting'
  })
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
        aria-current={active ? 'page' : undefined}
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
        {(unread || mentions > 0 || muted) && (
          <span className="sr-only">
            {[
              mentions > 0 && t('a11y.mentions', { count: mentions }),
              unread && !mentions && t('a11y.unread'),
              muted && t('a11y.muted')
            ]
              .filter(Boolean)
              .join(', ')}
          </span>
        )}
        {room.type === RoomType.OneToOne && <VipBadge accountId={accountId} userId={room.name} />}
        {eventLabel && (
          <span className={`sidebar-item-meta${isOngoing(room) ? ' now' : ''}`}>{eventLabel}</span>
        )}
        {room.hasCall && (
          <span
            className={`sidebar-call${inCall ? ' joined' : ''}`}
            title={inCall ? t('sidebar.room.inThisCall') : t('sidebar.room.callInProgress')}
          >
            <Phone size={13} />
          </span>
        )}
        {outbox && (
          <span
            className={`sidebar-outbox${outbox === 'held' ? ' held' : ''}`}
            title={outbox === 'held' ? t('sidebar.room.outboxHeld') : t('sidebar.room.outboxWaiting')}
            aria-label={outbox === 'held' ? t('sidebar.room.outboxHeld') : t('sidebar.room.outboxWaiting')}
          >
            {outbox === 'held' ? <TriangleAlert size={13} /> : <CloudUpload size={13} />}
          </span>
        )}
        {mentions > 0 && <span className="sidebar-badge">{mentions > 99 ? '99+' : mentions}</span>}
        <button
          className={`mini-btn item-menu-btn${menu ? ' open' : ''}`}
          aria-label={t('a11y.conversationOptions')}
          aria-haspopup="menu"
          onClick={(e) => openMenu(e, true)}
        >
          <MoreVertical size={14} />
        </button>
      </div>

      {menu?.mode === 'main' && (
        <Menu anchor={menu.anchor} onClose={close}>
          <MenuItem
            icon={<Star size={18} />}
            label={room.isFavorite ? t('sidebar.room.unfavorite') : t('sidebar.room.favorite')}
            onClick={run(() => toggleFavorite(accountId, room.token))}
          />
          {hasFeature(account, 'archived-conversations-v2') && room.type !== RoomType.NoteToSelf && (
            <MenuItem
              icon={room.isArchived ? <ArchiveRestore size={18} /> : <Archive size={18} />}
              label={room.isArchived ? t('sidebar.room.unarchive') : t('sidebar.room.archive')}
              onClick={run(() => setArchived(accountId, room.token, !room.isArchived))}
            />
          )}
          {canKeep(account, room) && (
            <MenuItem
              icon={<BookmarkCheck size={18} />}
              label={t('sidebar.room.keep')}
              onClick={run(() => keepConversation(accountId, room))}
            />
          )}
          <MenuItem
            icon={muted ? <Bell size={18} /> : <BellOff size={18} />}
            label={muted ? t('sidebar.room.unmute') : t('sidebar.room.mute')}
            onClick={run(() => setMuted(accountId, room.token, !muted))}
          />
          {hasFeature(account, 'important-conversations') && (
            <MenuItem
              icon={<BellRing size={18} />}
              label={t('sidebar.room.important')}
              checked={!!room.isImportant}
              onClick={run(() => setImportant(accountId, room.token, !room.isImportant))}
            />
          )}
          {hasFeature(account, 'sensitive-conversations') && (
            <MenuItem
              icon={<EyeOff size={18} />}
              label={t('sidebar.room.sensitive')}
              checked={!!room.isSensitive}
              onClick={run(() => setSensitive(accountId, room.token, !room.isSensitive))}
            />
          )}
          {room.unreadMessages > 0 ? (
            <MenuItem
              icon={<CheckCheck size={18} />}
              label={t('sidebar.room.markRead')}
              onClick={run(() => markRoomRead(accountId, room.token))}
            />
          ) : (
            hasFeature(account, 'chat-unread') && (
              <MenuItem
                icon={<MailWarning size={18} />}
                label={t('sidebar.room.markUnread')}
                onClick={run(() => markUnread(accountId, room.token))}
              />
            )
          )}
          <MenuSeparator />
          <MenuItem
            icon={<FolderInput size={18} />}
            label={t('sidebar.room.moveTo')}
            onClick={() => setMenu({ anchor: menu.anchor, mode: 'move' })}
          />
          {!isDirect(room) && (
            <MenuItem
              icon={meeting ? <CalendarX size={18} /> : <CalendarPlus size={18} />}
              label={meeting ? t('sidebar.room.notMeeting') : t('sidebar.room.markMeeting')}
              onClick={run(() => setMeeting(accountId, room.token, !meeting))}
            />
          )}
          {hasFeature(account, 'schedule-meeting') &&
            room.type !== RoomType.NoteToSelf &&
            mayChange(calendarAccess(accountId)) && (
              <MenuItem
                icon={<CalendarClock size={18} />}
                label={t('sidebar.room.scheduleMeeting')}
                onClick={run(() => setApp({ modal: { type: 'meeting', accountId, token: room.token } }))}
              />
            )}
          <MenuItem
            icon={<Link size={18} />}
            label={t('sidebar.room.copyLink')}
            onClick={run(() =>
              copyText(`${account.info.serverUrl}/index.php/call/${room.token}`, t('sidebar.room.linkCopied'))
            )}
          />
          <MenuItem
            icon={<Link2 size={18} />}
            label={t('sidebar.room.copyHubbubLink')}
            onClick={run(() =>
              copyText(
                toHubbubLink(`${account.info.serverUrl}/index.php/call/${room.token}`),
                t('sidebar.room.hubbubLinkCopied')
              )
            )}
          />
          <MenuItem
            icon={<PanelLeft size={18} />}
            label={t('shortcut.addTitle')}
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
              label={t('sidebar.room.copyMeetingDetails')}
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
                label={room.type === RoomType.OneToOne ? t('sidebar.room.close') : t('sidebar.room.leave')}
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
  const { t } = useTranslation()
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
      <MenuTitle>{t('sidebar.room.moveToTitle')}</MenuTitle>
      <MenuItem
        icon={<Star size={18} />}
        label={t('sidebar.categories.favorites')}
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
          label={t('sidebar.categories.meetings')}
          checked={!room.isFavorite && !current && inMeetings}
          onClick={move('meetings')}
        />
      )}
      <MenuItem
        icon={<ArrowLeft size={18} />}
        label={
          room.type === RoomType.OneToOne ? t('sidebar.categories.dms') : t('sidebar.categories.channels')
        }
        checked={!room.isFavorite && !current && !inMeetings}
        onClick={move('none')}
      />
      <MenuSeparator />
      <MenuItem
        icon={<FolderPlus size={18} />}
        label={t('sidebar.newCategory')}
        onClick={() => {
          onClose()
          setApp({ modal: { type: 'category-name', accountId, moveToken: room.token } })
        }}
      />
    </Menu>
  )
}
