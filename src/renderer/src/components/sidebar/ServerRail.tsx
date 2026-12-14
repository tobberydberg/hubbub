import { useState, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Activity,
  ArrowDown,
  ArrowUp,
  BookUser,
  Calendar,
  FolderOpen,
  Globe,
  ListChecks,
  ListTodo,
  SquareKanban,
  Mail,
  MessagesSquare,
  NotebookPen,
  Pencil,
  Phone,
  Plus,
  RotateCcw,
  Settings,
  Sparkles,
  Sun,
  X
} from 'lucide-react'
import { toolTypes } from '@renderer/lib/ai-tasks'
import { connectionProblem } from '@renderer/lib/connection'
import { initials } from '@renderer/lib/messages'
import { modeOrder, shortcutKey, type ModeId, type RailShortcut } from '@renderer/lib/rail'
import { useFiles } from '@renderer/store/files'
import { useNotes } from '@renderer/store/notes'
import {
  addShortcut,
  editShortcut,
  openShortcut,
  removeShortcut,
  shortcutShown
} from '@renderer/sync/shortcuts'
import { Menu, MenuItem, MenuSeparator, type Anchor } from '../common/Menu'
import { ShortcutIcon } from './ShortcutIcons'
import { setApp, useApp, type AccountState } from '@renderer/store/app'
import { reorderAccounts, selectAccount, showHomeList, showView } from '@renderer/sync/actions'
import { useFeature, useFeatureOn, useHasTalk } from '@renderer/sync/features'
import { homeList } from '@renderer/lib/server-parts'
import { openInvitations, showCalendar } from '@renderer/sync/calendar'
import { useCalendar } from '@renderer/store/calendar'
import { usePrefs } from '@renderer/store/prefs'
import { useThreadPrefs } from '@renderer/store/threads'
import { useCalendarAccess } from '@renderer/sync/calendar-access'
import { accountTotals } from '@renderer/sync/engine'
import { useAiTaskTypes } from '@renderer/sync/ai'
import { showAssistant } from '@renderer/sync/assistant'
import { useMissedCalls } from '@renderer/sync/call-log'
import { useMail } from '@renderer/store/mail'
import { showMail } from '@renderer/sync/mail'
import { useSpringLoad } from '../common/drop'
import { useMicrosoft } from '@renderer/store/microsoft'
import { MicrosoftRail } from './MicrosoftRail'
import { openPartSettings, usePartSettingsLabel } from '../common/PartSettings'
import { announce } from '../common/a11y'
import { useRovingList } from '../common/roving'

// The left bar: the servers, and under the one shown its parts (Chat, Mail, Calendar, Contacts, Files,
// Notes, the Assistant) in the order you dragged them into, larger and with their names when chosen. With one
// server, the bar can leave out the server itself and the button to add one: its badges go on Chat.
// From the keyboard: ↑ ↓ between the parts, Alt+↑ ↓ (or Move up and down in the right-click menu) move a
// part or a server as dragging does.

const shortcut = window.hubbub.platform === 'darwin' ? '⌘' : 'Ctrl+'

const DRAG_TYPE = 'application/x-hubbub-mode'

interface DragProps {
  id: string
  over: string | null
  onDragStart: (e: DragEvent, id: string) => void
  onDragOver: (e: DragEvent, id: string) => void
  onDrop: (e: DragEvent, id: string) => void
  onDragEnd: () => void
  /** Alt+↑ ↓: one place up or down */
  onMove: (id: string, d: -1 | 1) => void
}

/** Alt+↑ or Alt+↓, for moving what has the focus */
export const moveKey = (e: KeyboardEvent): -1 | 1 | 0 =>
  !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey
    ? 0
    : e.key === 'ArrowUp'
      ? -1
      : e.key === 'ArrowDown'
        ? 1
        : 0

interface ModeProps {
  accountId: string
  on: boolean
  large: boolean
  labels: boolean
  drag: DragProps
  /** Chat: what is unread or for you (and, in the simple bar, whether the server is connected) */
  extra?: ReactNode
}

/** One of the parts' buttons: its icon, its name when chosen, and dragging it elsewhere */
function ModeButton({
  title,
  icon,
  on,
  labels,
  drag,
  onClick,
  onContextMenu,
  children
}: {
  title: string
  icon: ReactNode
  on: boolean
  labels: boolean
  drag: DragProps
  onClick: () => void
  onContextMenu?: (e: MouseEvent) => void
  children?: ReactNode
}) {
  // Something dragged from another part and held here opens this part, to drop it there
  const spring = useSpringLoad(onClick)
  return (
    <button
      role="tab"
      aria-selected={on}
      className={`server-mode${on ? ' on' : ''}${drag.over === drag.id ? ' drop-target' : ''}${spring.armed ? ' spring' : ''}`}
      title={labels ? undefined : title}
      aria-label={title}
      data-mode={drag.id}
      onClick={onClick}
      onContextMenu={onContextMenu}
      onKeyDown={(e) => {
        const d = moveKey(e)
        if (!d) return
        e.preventDefault()
        e.stopPropagation()
        drag.onMove(drag.id, d)
      }}
      draggable
      onDragStart={(e) => drag.onDragStart(e, drag.id)}
      onDragOver={(e) => drag.onDragOver(e, drag.id)}
      onDragEnter={spring.props.onDragEnter}
      onDragLeave={spring.props.onDragLeave}
      onDrop={(e) => {
        spring.props.onDrop()
        drag.onDrop(e, drag.id)
      }}
      onDragEnd={drag.onDragEnd}
    >
      <span className="server-mode-icon">
        {icon}
        {children}
      </span>
      {labels && <span className="server-mode-label">{title}</span>}
    </button>
  )
}

const iconSize = (large: boolean, base: number): number => (large ? base + 6 : base)

/** How many invitations wait for an answer, on the calendar switch */
function InvitationBadge({ accountId }: { accountId: string }) {
  const { t } = useTranslation()
  useCalendar((s) => s.accounts[accountId]?.invitations)
  const shown = usePrefs((s) => s.invitationBadge)
  const n = openInvitations(accountId).length
  return n && shown ? (
    <span className="server-mode-badge" title={t('rail.invitations', { count: n })}>
      {n}
    </span>
  ) : null
}

function ChatMode(props: ModeProps) {
  const { t } = useTranslation()
  const { accountId, on, large, labels, drag, extra } = props
  const talk = useHasTalk(accountId)
  if (!talk) return <HomeMode {...props} />
  return (
    <ModeButton
      title={t('apps.chat')}
      icon={<MessagesSquare size={iconSize(large, 17)} />}
      on={on}
      labels={labels}
      drag={drag}
      onClick={() => showCalendar(accountId, false)}
    >
      {extra}
    </ModeButton>
  )
}

const HOME_ICONS = { today: Sun, activity: Activity, followup: ListChecks }

/**
 * A server without Talk: in the chat's place, its Today (or Activity, or Follow up when Today is off),
 * with the others in the sidebar beside it
 */
function HomeMode({ accountId, on, large, labels, drag, extra }: ModeProps) {
  const { t } = useTranslation()
  const home = usePrefs((s) => homeList(s.features))
  if (!home) return null
  const Icon = HOME_ICONS[home]
  return (
    <ModeButton
      title={home === 'followup' ? t('sidebar.followUp') : t(`apps.${home}`)}
      icon={<Icon size={iconSize(large, 18)} strokeWidth={1.75} />}
      on={on}
      labels={labels}
      drag={drag}
      onClick={() => showHomeList(accountId, home)}
    >
      {extra}
    </ModeButton>
  )
}

/** The list of calls, with how many were missed since it was last looked at */
function CallsMode({ accountId, on, large, labels, drag }: ModeProps) {
  const { t } = useTranslation()
  const shown = useFeature(accountId, 'calls')
  const missed = useMissedCalls(accountId)
  if (!shown) return null
  return (
    <ModeButton
      title={t('apps.calls')}
      icon={<Phone size={iconSize(large, 17)} strokeWidth={1.75} />}
      on={on}
      labels={labels}
      drag={drag}
      onClick={() => showView(accountId, 'calls')}
    >
      {missed > 0 && !on && (
        <span className="server-mode-badge missed" title={t('rail.missedCalls', { count: missed })}>
          {missed}
        </span>
      )}
    </ModeButton>
  )
}

/** The switch to the calendar, unless it is turned off for the server */
function CalendarMode({ accountId, on, large, labels, drag }: ModeProps) {
  const { t } = useTranslation()
  const access = useCalendarAccess(accountId)
  if (access === 'off') return null
  return (
    <ModeButton
      title={t('apps.calendar')}
      icon={<Calendar size={iconSize(large, 19)} strokeWidth={1.75} />}
      on={on}
      labels={labels}
      drag={drag}
      onClick={() => showCalendar(accountId, true)}
    >
      <span className="server-mode-date">{new Date().getDate()}</span>
      <InvitationBadge accountId={accountId} />
    </ModeButton>
  )
}

const VIEWS = {
  contacts: { icon: BookUser },
  files: { icon: FolderOpen },
  notes: { icon: NotebookPen },
  tasks: { icon: ListTodo },
  deck: { icon: SquareKanban }
}

/** The switch to Contacts, Files, Notes, Tasks or Deck, when it's on (and the server has Notes, Deck) */
function ViewMode({ view, accountId, on, large, labels, drag }: ModeProps & { view: keyof typeof VIEWS }) {
  const { t } = useTranslation()
  const shown = useFeature(accountId, view)
  if (!shown) return null
  const Icon = VIEWS[view].icon
  return (
    <ModeButton
      title={t(`apps.${view}`)}
      icon={<Icon size={iconSize(large, 18)} strokeWidth={1.75} />}
      on={on}
      labels={labels}
      drag={drag}
      onClick={() => showView(accountId, view)}
    />
  )
}

/** The switch to Mail, with how many messages are unread in the inbox */
function MailMode({ accountId, on, large, labels, drag }: ModeProps) {
  const { t } = useTranslation()
  const shown = useFeature(accountId, 'mail')
  const unread = useMail((s) => s.unread[accountId] ?? 0)
  if (!shown && !on) return null
  return (
    <ModeButton
      title={t('apps.mail')}
      icon={<Mail size={iconSize(large, 18)} strokeWidth={1.75} />}
      on={on}
      labels={labels}
      drag={drag}
      onClick={() => showMail(accountId)}
    >
      {unread > 0 && (
        <span className="server-mode-badge mail" title={t('rail.unreadMail', { count: unread })}>
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </ModeButton>
  )
}

/** The switch to the AI assistant, when the server has AI and it isn't switched off */
function AssistantMode({ accountId, on, large, labels, drag }: ModeProps) {
  const { t } = useTranslation()
  const types = useAiTaskTypes(accountId)
  const switchedOn = useFeatureOn('assistant')
  if (!switchedOn) return null
  if (!on && (!types || !toolTypes(types).length)) return null
  return (
    <ModeButton
      title={labels ? t('rail.assistant') : t('rail.assistantAi')}
      icon={<Sparkles size={iconSize(large, 18)} strokeWidth={1.75} />}
      on={on}
      labels={labels}
      drag={drag}
      onClick={() => showAssistant(accountId)}
    />
  )
}

/** A server's unread and mention badges, and whether it's connected */
function ServerBadges({
  a,
  mentions,
  unread,
  status = true
}: {
  a: AccountState
  mentions: number
  unread: boolean
  /** Whether it's connected too (not on Chat when the server's own icon says so) */
  status?: boolean
}) {
  const { t } = useTranslation()
  return (
    <>
      {unread && !mentions && <span className="server-unread-dot" />}
      {mentions > 0 && <span className="server-badge">{mentions > 99 ? '99+' : mentions}</span>}
      {status && a.status !== 'online' && (
        <span
          className={`server-status ${a.status === 'connecting' ? 'connecting' : a.status === 'unauthorized' ? 'unauthorized' : ''}`}
          title={
            a.status === 'unauthorized'
              ? t('rail.signedOut')
              : !a.error
                ? t('rail.connecting')
                : connectionProblem(a.error, a.errorStatus).text
          }
        />
      )}
    </>
  )
}

/** One of your shortcuts: opens what it points at; right-click to change or remove it */
function ShortcutButton({
  a,
  shortcut,
  large,
  labels,
  drag,
  onMenu
}: {
  a: AccountState
  shortcut: RailShortcut
  large: boolean
  labels: boolean
  drag: DragProps
  onMenu: (e: MouseEvent, s: RailShortcut) => void
}) {
  // What it shows lives in Files' and Notes' state too
  useFiles((s) => s.accounts[a.info.id]?.place)
  useNotes((s) => s.accounts[a.info.id]?.open?.id)
  return (
    <ModeButton
      title={shortcut.name}
      icon={<ShortcutIcon name={shortcut.icon} size={iconSize(large, 18)} />}
      on={shortcutShown(a, shortcut)}
      labels={labels}
      drag={drag}
      onClick={() => openShortcut(a.info.id, shortcut)}
      onContextMenu={(e) => onMenu(e, shortcut)}
    />
  )
}

function Modes({ a, simple }: { a: AccountState; simple: boolean }) {
  const { t } = useTranslation()
  const id = a.info.id
  const prefs = usePrefs()
  const shortcuts = prefs.railShortcuts[id] ?? []
  const order = modeOrder(
    prefs.railOrder,
    shortcuts.map((s) => s.id)
  )
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [menu, setMenu] = useState<{
    anchor: Anchor
    shortcut: RailShortcut | null
    /** The part right-clicked, to move */
    mode: string | null
  } | null>(null)
  const [bar, setBar] = useState<HTMLDivElement | null>(null)
  const roving = useRovingList({ item: '.server-mode', current: '.server-mode.on' })
  const { mentions, unread } = accountTotals(a)
  const views = [
    'calendar',
    'assistant',
    'files',
    'whiteboard',
    'office',
    'contacts',
    'notes',
    'tasks',
    'deck',
    'page',
    'calls',
    'mail'
  ]
  // In a Microsoft account's hub none of the server's parts is the one shown
  const inHub = !!useMicrosoft((st) => st.hub)
  const shownOn: Record<ModeId, boolean> = {
    chat: !views.includes(a.view),
    mail: a.view === 'mail',
    calls: a.view === 'calls',
    calendar: a.view === 'calendar',
    contacts: a.view === 'contacts',
    files: a.view === 'files' || a.view === 'whiteboard' || a.view === 'office',
    notes: a.view === 'notes',
    tasks: a.view === 'tasks',
    deck: a.view === 'deck',
    assistant: a.view === 'assistant'
  }
  const isOn = Object.fromEntries(Object.entries(shownOn).map(([k, v]) => [k, v && !inHub])) as Record<
    ModeId,
    boolean
  >

  const drag = (m: string): DragProps => ({
    id: m,
    over,
    onDragStart: (e, which) => {
      e.dataTransfer.setData(DRAG_TYPE, which)
      e.dataTransfer.effectAllowed = 'move'
      setDragging(which)
    },
    onDragOver: (e, which) => {
      if (!dragging || !e.dataTransfer.types.includes(DRAG_TYPE)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      setOver(which === dragging ? null : which)
    },
    onDrop: (e, which) => {
      e.preventDefault()
      const moved = e.dataTransfer.getData(DRAG_TYPE)
      setDragging(null)
      setOver(null)
      if (!moved || moved === which) return
      // Dropped on a button: it goes in that one's place, the others move along
      const next = order.filter((x) => x !== moved)
      const at = next.indexOf(which)
      next.splice(order.indexOf(moved) < order.indexOf(which) ? at + 1 : at, 0, moved)
      prefs.set({ railOrder: next })
    },
    onDragEnd: () => {
      setDragging(null)
      setOver(null)
    },
    onMove: moveMode
  })
  /** The parts shown, in order (some in the order aren't, e.g. Calls when it's off) */
  const shownModes = (): string[] =>
    [...(bar?.querySelectorAll<HTMLElement>('[data-mode]') ?? [])].map((el) => el.dataset.mode!)
  /** Moves a part one place up or down among those shown, keeping the focus on it */
  function moveMode(m: string, d: -1 | 1): void {
    const shownNow = shownModes()
    const other = shownNow[shownNow.indexOf(m) + d]
    if (!other) return
    const next = order.filter((x) => x !== m)
    const at = next.indexOf(other)
    next.splice(d < 0 ? at : at + 1, 0, m)
    prefs.set({ railOrder: next })
    requestAnimationFrame(() => {
      bar?.querySelector<HTMLElement>(`[data-mode="${CSS.escape(m)}"]`)?.focus()
      announce(t(d < 0 ? 'a11y.movedUp' : 'a11y.movedDown'))
    })
  }

  const props = (m: ModeId): ModeProps => ({
    accountId: id,
    on: isOn[m],
    large: prefs.railLarge,
    labels: prefs.railLabels,
    drag: drag(m)
  })
  const openMenu = (e: MouseEvent, shortcut: RailShortcut | null): void => {
    e.preventDefault()
    e.stopPropagation()
    const mode = (e.target as Element).closest<HTMLElement>('[data-mode]')?.dataset.mode ?? null
    setMenu({ anchor: { x: e.clientX, y: e.clientY }, shortcut, mode })
  }
  const shownNow = menu?.mode ? shownModes() : []
  const at = menu?.mode ? shownNow.indexOf(menu.mode) : -1
  // A part right-clicked (not a shortcut): the way to its settings (without Talk, its first button has none)
  const talk = useHasTalk(id)
  const part =
    menu?.mode && !menu.mode.startsWith('sc:') && (talk || menu.mode !== 'chat')
      ? (menu.mode as ModeId)
      : null
  const partSettingsLabel = usePartSettingsLabel()

  return (
    <div
      className={`server-modes${prefs.railLarge ? ' large' : ''}${prefs.railLabels ? ' labels' : ''}${dragging ? ' dragging' : ''}`}
      role="tablist"
      aria-orientation="vertical"
      aria-label={t('rail.buttons', { server: a.info.label, count: order.length })}
      onContextMenu={(e) => openMenu(e, null)}
      ref={(el) => {
        roving.ref(el)
        setBar(el)
      }}
      onKeyDown={roving.onKeyDown}
    >
      {order.map((m) => {
        if (m.startsWith('sc:')) {
          const shortcut = shortcuts.find((s) => shortcutKey(s.id) === m)
          // A conversation's shortcut, on a server without Talk (any more): nothing to open
          return shortcut && (talk || shortcut.target.kind !== 'conversation') ? (
            <ShortcutButton
              key={m}
              a={a}
              shortcut={shortcut}
              large={prefs.railLarge}
              labels={prefs.railLabels}
              drag={drag(m)}
              onMenu={openMenu}
            />
          ) : null
        }
        const mode = m as ModeId
        return mode === 'chat' ? (
          <ChatMode
            key={m}
            {...props(mode)}
            extra={<ServerBadges a={a} mentions={mentions} unread={unread} status={simple} />}
          />
        ) : mode === 'calls' ? (
          <CallsMode key={m} {...props(mode)} />
        ) : mode === 'calendar' ? (
          <CalendarMode key={m} {...props(mode)} />
        ) : mode === 'assistant' ? (
          <AssistantMode key={m} {...props(mode)} />
        ) : mode === 'mail' ? (
          <MailMode key={m} {...props(mode)} />
        ) : (
          <ViewMode key={m} view={mode} {...props(mode)} />
        )
      })}
      {menu && (
        <Menu anchor={menu.anchor} onClose={() => setMenu(null)}>
          {menu.shortcut && (
            <>
              <MenuItem
                icon={<ShortcutIcon name={menu.shortcut.icon} size={18} />}
                label={t('rail.openShortcut', { name: menu.shortcut.name })}
                onClick={() => {
                  setMenu(null)
                  openShortcut(id, menu.shortcut!)
                }}
              />
              <MenuItem
                icon={<Pencil size={18} />}
                label={t('rail.nameAndIcon')}
                onClick={() => {
                  setMenu(null)
                  editShortcut(id, menu.shortcut!.id)
                }}
              />
              <MenuItem
                icon={<X size={18} />}
                label={t('rail.removeShortcut')}
                onClick={() => {
                  setMenu(null)
                  removeShortcut(id, menu.shortcut!.id)
                }}
              />
              <MenuSeparator />
            </>
          )}
          {part && (
            <>
              <MenuItem
                icon={<Settings size={18} />}
                label={partSettingsLabel(part)}
                onClick={() => {
                  setMenu(null)
                  openPartSettings(part)
                }}
              />
              <MenuSeparator />
            </>
          )}
          {at > 0 && (
            <MenuItem
              icon={<ArrowUp size={18} />}
              label={t('sidebar.moveUp')}
              onClick={() => {
                setMenu(null)
                moveMode(menu.mode!, -1)
              }}
            />
          )}
          {at >= 0 && at < shownNow.length - 1 && (
            <MenuItem
              icon={<ArrowDown size={18} />}
              label={t('sidebar.moveDown')}
              onClick={() => {
                setMenu(null)
                moveMode(menu.mode!, 1)
              }}
            />
          )}
          {at >= 0 && shownNow.length > 1 && <MenuSeparator />}
          <MenuItem
            icon={<Globe size={18} />}
            label={t('rail.addLink')}
            hint={t('rail.addLinkHint')}
            onClick={() => {
              setMenu(null)
              addShortcut(
                id,
                { kind: 'link', url: `${a.info.serverUrl.replace(/\/+$/, '')}/apps/`, inside: true },
                ''
              )
            }}
          />
          {prefs.railOrder.length > 0 && (
            <MenuItem
              icon={<RotateCcw size={18} />}
              label={t('rail.usualOrder')}
              onClick={() => {
                setMenu(null)
                prefs.set({ railOrder: [] })
              }}
            />
          )}
        </Menu>
      )}
    </div>
  )
}

export function ServerRail() {
  const { t } = useTranslation()
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  // The badges count unread threads too, which change with what's loaded and read
  useApp((s) => s.chats)
  useThreadPrefs((s) => s.seen)
  const activeId = useApp((s) => s.activeAccountId)
  // A Microsoft account's hub, shown with its server's views
  const hub = useMicrosoft((s) => s.hub)
  const simpleChosen = usePrefs((s) => s.railSimple)
  const wide = usePrefs((s) => s.railLarge || s.railLabels)
  const [dragId, setDragId] = useState<string | null>(null)
  const [serverMenu, setServerMenu] = useState<{ anchor: Anchor; id: string } | null>(null)
  // Only with one server: with more, the servers are how to switch between them
  const simple = simpleChosen && order.length === 1

  const onDrop = (targetId: string): void => {
    if (!dragId || dragId === targetId) return
    const ids = order.filter((id) => id !== dragId)
    ids.splice(ids.indexOf(targetId), 0, dragId)
    void reorderAccounts(ids)
  }
  /** Moves a server one place up or down, keeping the focus on it */
  const moveServer = (id: string, d: -1 | 1): void => {
    const i = order.indexOf(id)
    if (i < 0 || i + d < 0 || i + d >= order.length) return
    const ids = order.filter((x) => x !== id)
    ids.splice(i + d, 0, id)
    void reorderAccounts(ids)
    requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(`.server-btn[data-account="${CSS.escape(id)}"]`)?.focus()
      announce(t(d < 0 ? 'a11y.movedUp' : 'a11y.movedDown'))
    })
  }

  return (
    <nav
      className={`server-rail${wide ? ' wide' : ''}${simple ? ' simple' : ''}`}
      aria-label={t('rail.servers')}
    >
      {order.map((id, i) => {
        const a = accounts[id]
        if (!a) return null
        const { mentions, unread } = accountTotals(a)
        const active = id === activeId && !hub
        const title = `${a.info.label} — ${a.info.serverUrl.replace(/^https?:\/\//, '')}${i < 9 ? ` (${shortcut}${i + 1})` : ''}`
        return (
          <div
            key={id}
            className="server-slot"
            // Anything of the server's chosen leaves a Microsoft account's hub
            onClickCapture={() => hub && useMicrosoft.setState({ hub: null })}
          >
            {!simple && (
              <button
                className={`server-btn${active ? ' active' : ''}${unread ? ' unread' : ''}${dragId === id ? ' dragging' : ''}`}
                style={{ background: a.info.color }}
                title={title}
                data-account={id}
                aria-haspopup="menu"
                onClick={() => selectAccount(id)}
                onKeyDown={(e) => {
                  const d = moveKey(e)
                  if (!d) return
                  e.preventDefault()
                  e.stopPropagation()
                  moveServer(id, d)
                }}
                draggable
                onDragStart={() => setDragId(id)}
                onDragEnd={() => setDragId(null)}
                onDragOver={(e) => dragId && e.preventDefault()}
                onDrop={() => onDrop(id)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  setServerMenu({ anchor: { x: e.clientX, y: e.clientY }, id })
                }}
              >
                {initials(a.info.label)}
                <ServerBadges a={a} mentions={mentions} unread={unread} />
              </button>
            )}
            {(active || simple) && <Modes a={a} simple={simple} />}
          </div>
        )
      })}
      <MicrosoftRail />
      {serverMenu && (
        <Menu anchor={serverMenu.anchor} onClose={() => setServerMenu(null)}>
          <MenuItem
            icon={<Settings size={18} />}
            label={t('header.serverSettings')}
            onClick={() => {
              setServerMenu(null)
              setApp({ modal: { type: 'server-settings', accountId: serverMenu.id } })
            }}
          />
          {order.length > 1 && <MenuSeparator />}
          {order.indexOf(serverMenu.id) > 0 && (
            <MenuItem
              icon={<ArrowUp size={18} />}
              label={t('sidebar.moveUp')}
              onClick={() => {
                setServerMenu(null)
                moveServer(serverMenu.id, -1)
              }}
            />
          )}
          {order.indexOf(serverMenu.id) < order.length - 1 && (
            <MenuItem
              icon={<ArrowDown size={18} />}
              label={t('sidebar.moveDown')}
              onClick={() => {
                setServerMenu(null)
                moveServer(serverMenu.id, 1)
              }}
            />
          )}
        </Menu>
      )}
      {!simple && (
        <button
          className="server-add"
          title={t('app.welcome.addServer')}
          onClick={() => setApp({ modal: { type: 'add-server' } })}
        >
          <Plus size={20} />
        </button>
      )}
    </nav>
  )
}
