import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject
} from 'react'
import { media } from '@shared/ipc'
import { chosenWidgets, useDashboard } from '@renderer/sync/dashboard'
import { addTask, defaultList, loadTasks, setTaskDone, useTasks, writableLists } from '@renderer/sync/tasks'
import { inView, type Task } from '@renderer/lib/tasks'
import { openLink } from '@renderer/sync/notifications'
import { Menu, MenuItem, Popover, anchorFrom, type Anchor } from '../common/Menu'
import { FileTypeIcon } from '../channel/Attachments'
import { copyText } from '@renderer/sync/actions'
import { copyPublicLink, fileLink, openInNextcloud, recentFiles } from '@renderer/sync/files'
import type { DavFile } from '@renderer/lib/files'
import {
  AtSign,
  Bell,
  CalendarCheck,
  CalendarDays,
  CheckSquare,
  ExternalLink,
  FileClock,
  Globe,
  LayoutDashboard,
  ListChecks,
  Link2,
  CalendarOff,
  ArrowDown,
  ArrowUp,
  MessagesSquare,
  MoreHorizontal,
  RotateCcw,
  Smile,
  Video
} from 'lucide-react'
import { RoomType, type Room } from '@shared/talk-types'
import type { Answer, CalendarEvent } from '@renderer/lib/caldav'
import { formatEventTime } from '@renderer/lib/calendar-time'
import { moveCard, placeOf } from '@renderer/lib/card-order'
import { previewText } from '@renderer/lib/messages'
import { isGroupMessage, roomTitle } from '@renderer/lib/rooms'
import { formatUntil } from '@renderer/lib/status'
import { chatRooms, setApp, useApp, type AccountState } from '@renderer/store/app'
import { allCalendars, useCalendar } from '@renderer/store/calendar'
import { usePrefs } from '@renderer/store/prefs'
import { openRoom, showFollowUpView, showThreadsView, showView } from '@renderer/sync/actions'
import { loadFollowUp, useFollowUp, type FollowEntry } from '@renderer/sync/followup'
import { groupFollowUps } from '@renderer/lib/followup'
import { FollowUpRow } from '../followup/FollowUpView'
import { useFeature, useFeatureOn } from '@renderer/sync/features'
import { createMeetingNote, openMeetingHub } from '@renderer/sync/meeting-hub'
import { noteFor, occurrenceOf } from '@renderer/lib/meeting-notes'
import { absentToday } from '@renderer/sync/absence'
import {
  joinEventCall,
  openEvent,
  openInvitations,
  refreshCalendars,
  showCalendar
} from '@renderer/sync/calendar'
import { answerInvitation } from '@renderer/sync/calendar-edit'
import { mayAnswer, useCalendarAccess } from '@renderer/sync/calendar-access'
import { openNotification } from '@renderer/sync/notifications'
import { useThreads } from '@renderer/sync/threads'
import { RoomIcon } from '../sidebar/Sidebar'
import { Avatar } from '../common/Avatar'
import { dateLocale } from '@renderer/lib/locale'

// "Today" for one server: your day at a glance. Meetings still to come today and tomorrow's first
// ones, what's waiting for you in the chat (mentions, direct messages, followed threads), invitations
// you haven't answered and the server's latest notifications, with your status at the top.

const SHOWN = 6
const NO_ORDER: string[] = []
const CARD_DRAG_TYPE = 'application/x-hubbub-today-card'

/** The cards' order for this server (empty: the usual one) */
const CardOrder = createContext<{ accountId: string; order: string[] }>({ accountId: '', order: [] })

/** The cards shown now, in their order on screen */
function shownCards(): string[] {
  return [...document.querySelectorAll<HTMLElement>('.today-grid > .today-card[data-card]')]
    .map((el, i) => ({ id: el.dataset.card ?? '', place: Number(el.style.order) || 0, i }))
    .sort((a, b) => a.place - b.place || a.i - b.i)
    .map((c) => c.id)
}

/**
 * How many of the grid's small rows an item spans, so that cards sit right under the one above them
 * in their column instead of under the tallest card of the row before
 */
function useRowSpan<T extends HTMLElement>(): [RefObject<T | null>, string | undefined] {
  const ref = useRef<T>(null)
  const [span, setSpan] = useState<number>()
  useLayoutEffect(() => {
    const el = ref.current
    const grid = el?.parentElement
    if (!el || !grid) return
    const measure = (): void => {
      const style = getComputedStyle(grid)
      const row = parseFloat(style.gridAutoRows) || 1
      const gap = parseFloat(style.columnGap) || 0
      setSpan(Math.ceil((el.getBoundingClientRect().height + gap) / row))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return [ref, span ? `span ${span}` : undefined]
}

/** Moves a card to `index` among those shown; null goes back to the usual order */
function moveCardTo(accountId: string, id: string, index: number | null): void {
  const prefs = usePrefs.getState()
  const next = { ...prefs.todayOrder }
  if (index === null) delete next[accountId]
  else next[accountId] = moveCard(shownCards(), prefs.todayOrder[accountId] ?? [], id, index)
  prefs.set({ todayOrder: next })
}

const greeting = (h: number): string =>
  h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'

const dayStart = (ms: number, add = 0): number => {
  const d = new Date(ms)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + add).getTime()
}

export function TodayView({ account }: { account: AccountState }) {
  const accountId = account.info.id
  const cal = useCalendar((s) => s.accounts[accountId])
  const calendarOff = useCalendarAccess(accountId) === 'off'
  const hidden = usePrefs((s) => s.hiddenCalendars[accountId])
  const threadsOn = useFeatureOn('threads')
  const threads = useThreads(account).filter((t) => threadsOn && t.following && t.unread)
  // Re-render when the minute changes, for "now" and greetings
  const now = Date.now()

  useEffect(() => {
    void refreshCalendars(accountId)
  }, [accountId])

  const colorOf = (e: CalendarEvent): string | undefined =>
    allCalendars(cal).find((c) => c.href === e.calendarHref)?.color
  const first = account.user?.displayname?.split(' ')[0] ?? account.info.displayName.split(' ')[0]

  // Meetings: the rest of today, and tomorrow's
  const events = Object.entries(cal?.upcoming?.byCalendar ?? {})
    .filter(([href]) => !(hidden ?? []).includes(href))
    .flatMap(([, list]) => list)
    .filter((e) => e.end > now && e.start < dayStart(now, 2) && e.status !== 'CANCELLED')
    .sort((a, b) => a.start - b.start)
  const today = events.filter((e) => e.start < dayStart(now, 1))
  // The next meeting (or the one going on), shown larger with its call and hub
  const next = today.find((e) => !e.allDay && e.end - e.start < 20 * 3_600_000)
  const tomorrow = events.filter((e) => e.start >= dayStart(now, 1))

  // Chat: mentions and direct messages first, then the rest with unread messages
  const rooms = chatRooms(account)
  const waiting = rooms
    .filter((r) => r.unreadMention || (isDirect(r) && r.unreadMessages > 0))
    .sort((a, b) => b.lastActivity - a.lastActivity)
  const otherUnread = rooms.filter((r) => r.unreadMessages > 0 && !waiting.includes(r)).length

  const invitations = cal?.invitations ? openInvitations(accountId) : []
  const notifications = (account.notifications ?? []).filter((n) => n.app !== 'spreed').slice(0, 5)
  const status = account.ownStatus
  const away = account.ownAbsence ?? null
  const order = usePrefs((s) => s.todayOrder[accountId]) ?? NO_ORDER
  const followUpOn = useFeatureOn('followup')

  return (
    <CardOrder.Provider value={{ accountId, order }}>
      <main className="center">
        <div className="today-view">
          <header className="today-head">
            <div>
              <h1>
                {greeting(new Date(now).getHours())}, {first}
              </h1>
              <p className="today-date">
                {new Date(now).toLocaleDateString(dateLocale(), {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long'
                })}{' '}
                · {account.info.label}
              </p>
            </div>
            <div className="today-me">
              {away && (
                <button
                  className="today-chip away"
                  onClick={() => setApp({ modal: { type: 'out-of-office', accountId } })}
                >
                  <CalendarOff size={15} />{' '}
                  {absentToday(away)
                    ? `Out of office until ${shortDay(away.lastDay)}`
                    : `Out of office from ${shortDay(away.firstDay)}`}
                </button>
              )}
              <button className="today-chip" onClick={() => setApp({ modal: { type: 'status', accountId } })}>
                {status?.icon ? <span>{status.icon}</span> : <Smile size={15} />}
                {status?.message ? (
                  <>
                    {status.message}
                    {status.clearAt ? (
                      <span className="today-chip-sub">{formatUntil(status.clearAt)}</span>
                    ) : null}
                  </>
                ) : (
                  'Set a status'
                )}
              </button>
            </div>
          </header>

          <div className="today-grid">
            {!calendarOff && (
              <Card
                id="meetings"
                icon={<CalendarDays size={18} />}
                title="Meetings"
                action={
                  <button className="link-btn" onClick={() => showCalendar(accountId, true)}>
                    Open calendar
                  </button>
                }
              >
                {!cal?.upcoming ? (
                  <p className="today-empty">Loading your calendar…</p>
                ) : today.length === 0 ? (
                  <p className="today-empty">No more meetings today.</p>
                ) : (
                  <>
                    {next && <NextUp accountId={accountId} account={account} e={next} now={now} />}
                    {today
                      .filter((e) => e !== next)
                      .slice(0, SHOWN)
                      .map((e) => (
                        <EventRow key={e.id} accountId={accountId} e={e} now={now} color={colorOf(e)} />
                      ))}
                  </>
                )}
                {tomorrow.length > 0 && (
                  <>
                    <div className="today-sub">Tomorrow</div>
                    {tomorrow.slice(0, 3).map((e) => (
                      <EventRow key={e.id} accountId={accountId} e={e} now={now} color={colorOf(e)} />
                    ))}
                  </>
                )}
              </Card>
            )}

            {followUpOn && <FollowUpCard accountId={accountId} />}

            <Card id="waiting" icon={<AtSign size={18} />} title="Waiting for you">
              {waiting.length === 0 && threads.length === 0 ? (
                <p className="today-empty">
                  Nothing waiting for you.
                  {otherUnread > 0 &&
                    ` ${otherUnread} ${otherUnread === 1 ? 'conversation has' : 'conversations have'} new messages.`}
                </p>
              ) : (
                <>
                  {waiting.slice(0, SHOWN).map((r) => (
                    <button key={r.token} className="today-row" onClick={() => openRoom(accountId, r.token)}>
                      <RoomIcon accountId={accountId} room={r} />
                      <span className="today-row-text">
                        <span className="today-row-title">{roomTitle(r, account.user?.displayname)}</span>
                        <span className="today-row-sub">{preview(r)}</span>
                      </span>
                      <span className={`today-badge${r.unreadMention ? ' mention' : ''}`}>
                        {r.unreadMention ? '@' : r.unreadMessages}
                      </span>
                    </button>
                  ))}
                  {threads.length > 0 && (
                    <button className="today-row" onClick={() => showThreadsView(accountId)}>
                      <span className="today-row-icon">
                        <MessagesSquare size={18} />
                      </span>
                      <span className="today-row-text">
                        <span className="today-row-title">
                          {threads.length} {threads.length === 1 ? 'thread has' : 'threads have'} new replies
                        </span>
                      </span>
                    </button>
                  )}
                  {otherUnread > 0 && (
                    <p className="today-note">
                      And {otherUnread} more {otherUnread === 1 ? 'conversation' : 'conversations'} with new
                      messages.
                    </p>
                  )}
                </>
              )}
            </Card>

            {invitations.length > 0 && (
              <Card
                id="invitations"
                icon={<CalendarCheck size={18} />}
                title={`Invitations · ${invitations.length}`}
              >
                {invitations.slice(0, 4).map((e) => (
                  <InvitationRow key={e.uid} accountId={accountId} e={e} />
                ))}
              </Card>
            )}

            <Card id="notifications" icon={<Bell size={18} />} title="Notifications">
              {notifications.length === 0 ? (
                <p className="today-empty">No other notifications.</p>
              ) : (
                notifications.map((n) => (
                  <button
                    key={n.notification_id}
                    className="today-row"
                    onClick={() => openNotification(accountId, n)}
                  >
                    <span className="today-row-text">
                      <span className="today-row-title">{n.subject}</span>
                      {n.message && <span className="today-row-sub">{n.message}</span>}
                    </span>
                  </button>
                ))
              )}
            </Card>

            <TasksCard accountId={accountId} />
            <RecentFilesCard accountId={accountId} />
            <DashboardCards accountId={accountId} />
          </div>
        </div>
      </main>
    </CardOrder.Provider>
  )
}

const dueText = (t: Task, now: number): { text: string; late: boolean } | null => {
  if (t.due === undefined) return null
  const day = new Date(t.due).setHours(0, 0, 0, 0)
  const today = new Date(now).setHours(0, 0, 0, 0)
  const days = Math.round((day - today) / 86_400_000)
  const late = t.dueAllDay ? days < 0 : t.due < now
  if (days === 0)
    return {
      text: t.dueAllDay
        ? 'Today'
        : `Today ${new Date(t.due).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })}`,
      late
    }
  if (days === 1) return { text: 'Tomorrow', late }
  if (days === -1) return { text: 'Yesterday', late }
  return { text: new Date(t.due).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' }), late }
}

/** The files you changed lately (Nextcloud Files' Recent), to open or share a link to */
function RecentFilesCard({ accountId }: { accountId: string }) {
  const on = usePrefs((s) => s.todayRecentFiles)
  const [files, setFiles] = useState<DavFile[] | null>(null)
  const [menu, setMenu] = useState<{ anchor: Anchor; file: DavFile } | null>(null)
  useEffect(() => {
    if (!on) return
    let current = true
    const load = (): void =>
      void recentFiles(accountId)
        .then((f) => current && setFiles(f))
        .catch(() => current && setFiles([]))
    load()
    const t = setInterval(load, 5 * 60_000)
    return () => {
      current = false
      clearInterval(t)
    }
  }, [accountId, on])
  if (!on || !files?.length) return null
  const open = (f: DavFile): void => {
    if (f.fileId) openInNextcloud(accountId, fileLink(accountId, f.fileId))
  }
  return (
    <Card id="recent-files" icon={<FileClock size={18} />} title="Recent files">
      {files.map((f) => (
        <button
          key={f.path}
          className="today-row"
          title={f.path}
          onClick={() => open(f)}
          onContextMenu={(e) => {
            e.preventDefault()
            setMenu({ anchor: { x: e.clientX, y: e.clientY }, file: f })
          }}
        >
          {f.hasPreview && f.fileId && f.mime?.startsWith('image/') ? (
            <img className="today-row-img" src={media.preview(accountId, f.fileId, 64)} alt="" />
          ) : (
            <span className="today-row-icon">
              <FileTypeIcon mime={f.mime} />
            </span>
          )}
          <span className="today-row-text">
            <span className="today-row-title">{f.name}</span>
            <span className="today-row-sub">
              {[f.path.split('/').slice(0, -1).join('/') || '/', f.modified ? formatAgo(f.modified) : '']
                .filter(Boolean)
                .join(' · ')}
            </span>
          </span>
        </button>
      ))}
      {menu && (
        <Menu anchor={menu.anchor} onClose={() => setMenu(null)}>
          <MenuItem
            icon={<ExternalLink size={18} />}
            label="Open in Nextcloud"
            onClick={() => {
              setMenu(null)
              open(menu.file)
            }}
          />
          {menu.file.fileId && (
            <MenuItem
              icon={<Link2 size={18} />}
              label="Copy link"
              onClick={() => {
                setMenu(null)
                void copyText(fileLink(accountId, menu.file.fileId!), 'Link copied')
              }}
            />
          )}
          {menu.file.shareable && (
            <MenuItem
              icon={<Globe size={18} />}
              label="Create a public link and copy it"
              onClick={() => {
                setMenu(null)
                void copyPublicLink(accountId, menu.file.path)
              }}
            />
          )}
        </Menu>
      )}
    </Card>
  )
}

/** "5 minutes ago", "3 hours ago", "2 days ago" */
function formatAgo(ms: number): string {
  const minutes = Math.round((Date.now() - ms) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  return days === 1 ? 'yesterday' : `${days} days ago`
}

/** Your tasks due today (and overdue, or starting today), to tick off or add to (when Tasks is on) */
function TasksCard({ accountId }: { accountId: string }) {
  const tasksOn = useFeatureOn('tasks')
  const data = useTasks((s) => s.accounts[accountId])
  // Re-render when the list for new tasks changes, or a calendar is hidden
  usePrefs((s) => s.defaultTaskLists[accountId])
  const hidden = usePrefs((s) => s.hiddenCalendars[accountId])
  const [title, setTitle] = useState('')
  const [all, setAll] = useState(false)
  const now = Date.now()
  useEffect(() => {
    if (!tasksOn) return
    void loadTasks(accountId)
    const t = setInterval(() => void loadTasks(accountId), 120_000)
    return () => clearInterval(t)
  }, [accountId, tasksOn])
  const lists = writableLists(data)
  if (!tasksOn || (!lists.length && !data?.tasks.length)) return null
  const list = defaultList(accountId)
  const due = data.tasks.filter((t) => !hidden?.includes(t.listHref) && inView(t, 'today', now))
  const shown = all ? due : due.slice(0, 6)
  const colorOf = (t: Task): string | undefined => data.lists.find((l) => l.href === t.listHref)?.color
  const add = async (): Promise<void> => {
    const text = title.trim()
    if (!text) return
    setTitle('')
    // Due today, to show here
    if (!(await addTask(accountId, { title: text, dueDay: new Date().setHours(0, 0, 0, 0) }))) setTitle(text)
  }
  return (
    <Card
      id="tasks"
      icon={<CheckSquare size={18} />}
      title={due.length ? `Tasks due · ${due.length}` : 'Tasks due'}
      action={
        lists.length > 1 ? (
          <select
            className="today-task-list"
            title="New tasks go into"
            value={list?.href ?? ''}
            onChange={(e) =>
              usePrefs.getState().set({
                defaultTaskLists: { ...usePrefs.getState().defaultTaskLists, [accountId]: e.target.value }
              })
            }
          >
            {lists.map((l) => (
              <option key={l.href} value={l.href}>
                {l.name}
              </option>
            ))}
          </select>
        ) : undefined
      }
    >
      {!due.length && <p className="today-empty">Nothing due today. Nice.</p>}
      {shown.map((t) => {
        const due = dueText(t, now)
        return (
          <div key={t.href} className="today-row today-task" title={t.description}>
            <input
              type="checkbox"
              aria-label={`Done: ${t.title}`}
              style={{ accentColor: colorOf(t) }}
              onChange={() => void setTaskDone(accountId, t, true)}
            />
            <span
              className={`today-row-text${t.url ? ' link' : ''}`}
              onClick={() => t.url && openLink(accountId, t.url)}
            >
              <span className="today-row-title">{t.title}</span>
              {due && <span className={`today-row-sub${due.late ? ' late' : ''}`}>{due.text}</span>}
            </span>
          </div>
        )
      })}
      {due.length > 6 && (
        <button className="link-btn today-more" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${due.length}`}
        </button>
      )}
      <button className="link-btn today-more" onClick={() => showView(accountId, 'tasks')}>
        All tasks
      </button>
      <input
        className="input today-task-add"
        placeholder={list ? `Add a task for today to ${list.name}` : 'Add a task for today'}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && void add()}
      />
    </Card>
  )
}

/** The server's dashboard widgets Today shows (Important mail, Deck, recent files, …) */
function DashboardCards({ accountId }: { accountId: string }) {
  const { dashboard, shown, items } = useDashboard(accountId)
  const [customize, setCustomize] = useState<Anchor | null>(null)
  const recent = usePrefs((s) => s.todayRecentFiles)
  if (!dashboard || !Object.keys(dashboard.widgets).length) return null
  const icon = (url?: string): ReactNode =>
    url ? (
      <img className="today-widget-icon" src={media.serverImage(accountId, url)} alt="" />
    ) : (
      <Bell size={18} />
    )
  return (
    <>
      {shown.map((id) => {
        const w = dashboard.widgets[id]
        const list = items[id]
        return (
          <Card
            key={id}
            id={`widget:${id}`}
            icon={icon(w.icon_url)}
            title={w.title}
            action={
              w.widget_url ? (
                <button
                  className="link-btn"
                  onClick={() => void window.hubbub.app.openExternal(w.widget_url!)}
                >
                  More
                </button>
              ) : undefined
            }
          >
            {!list ? (
              <p className="today-empty">Loading…</p>
            ) : !list.items.length ? (
              <p className="today-empty">{list.empty || 'Nothing here.'}</p>
            ) : (
              list.items.map((item, i) => (
                <button
                  key={`${item.sinceId}-${i}`}
                  className="today-row"
                  onClick={() => item.link && openLink(accountId, item.link)}
                >
                  {item.iconUrl && (
                    <img
                      className={`today-row-img${w.item_icons_round ? ' round' : ''}`}
                      src={media.serverImage(accountId, item.iconUrl)}
                      alt=""
                      onError={(e) => (e.currentTarget.style.visibility = 'hidden')}
                    />
                  )}
                  <span className="today-row-text">
                    <span className="today-row-title">{item.title}</span>
                    {item.subtitle && <span className="today-row-sub">{item.subtitle}</span>}
                  </span>
                </button>
              ))
            )}
          </Card>
        )
      })}
      <CustomizeLink onClick={(e) => setCustomize(anchorFrom(e.currentTarget))} />
      {customize && (
        <Popover anchor={customize} onClose={() => setCustomize(null)} className="popover today-widgets-menu">
          <label className="today-widget-choice">
            <input
              type="checkbox"
              checked={recent}
              onChange={(e) => usePrefs.getState().set({ todayRecentFiles: e.target.checked })}
            />
            Recent files
          </label>
          <div className="smart-picker-title">From your Nextcloud dashboard</div>
          {Object.values(dashboard.widgets)
            .sort((a, b) => a.order - b.order)
            .map((w) => {
              const on = shown.includes(w.id)
              return (
                <label key={w.id} className="today-widget-choice">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => {
                      const prefs = usePrefs.getState()
                      const current = chosenWidgets(dashboard, prefs.todayWidgets[accountId])
                      const next = on ? current.filter((x) => x !== w.id) : [...current, w.id]
                      prefs.set({ todayWidgets: { ...prefs.todayWidgets, [accountId]: next } })
                    }}
                  />
                  {w.title}
                </label>
              )
            })}
        </Popover>
      )}
    </>
  )
}

/** Last in the grid, across all columns */
function CustomizeLink({ onClick }: { onClick: (e: MouseEvent<HTMLButtonElement>) => void }) {
  const [ref, span] = useRowSpan<HTMLDivElement>()
  return (
    <div className="today-customize" ref={ref} style={{ order: 9999, gridRowEnd: span }}>
      <button className="link-btn" onClick={onClick}>
        Choose what Today shows from Nextcloud…
      </button>
    </div>
  )
}

function Card({
  id,
  icon,
  title,
  action,
  children
}: {
  /** Which card it is, for the user's order */
  id: string
  icon: ReactNode
  title: string
  action?: ReactNode
  children: ReactNode
}) {
  const { accountId, order } = useContext(CardOrder)
  const [menu, setMenu] = useState<Anchor | null>(null)
  const [dropping, setDropping] = useState(false)
  const [ref, span] = useRowSpan<HTMLElement>()
  const shown = menu ? shownCards() : []
  const at = shown.indexOf(id)
  return (
    <section
      className={`today-card${dropping ? ' drop-target' : ''}`}
      ref={ref}
      data-card={id}
      style={{ order: order.length ? placeOf(order, id) : undefined, gridRowEnd: span }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(CARD_DRAG_TYPE)) return
        e.preventDefault()
        setDropping(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false)
      }}
      onDrop={(e) => {
        setDropping(false)
        const from = e.dataTransfer.getData(CARD_DRAG_TYPE)
        if (!from || from === id) return
        e.preventDefault()
        // The dragged card takes this one's place
        moveCardTo(accountId, from, shownCards().indexOf(id))
      }}
    >
      <div
        className="today-card-head"
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(CARD_DRAG_TYPE, id)
          e.dataTransfer.effectAllowed = 'move'
        }}
      >
        <span className="today-card-icon">{icon}</span>
        <h2>{title}</h2>
        {action}
        <button
          className="icon-btn small today-card-move"
          title="Move this card"
          onClick={(e) => setMenu(anchorFrom(e.currentTarget))}
        >
          <MoreHorizontal size={16} />
        </button>
      </div>
      {children}
      {menu && (
        <Menu anchor={menu} onClose={() => setMenu(null)}>
          {at > 0 && (
            <MenuItem
              icon={<ArrowUp size={18} />}
              label="Move earlier"
              onClick={() => {
                setMenu(null)
                moveCardTo(accountId, id, at - 1)
              }}
            />
          )}
          {at >= 0 && at < shown.length - 1 && (
            <MenuItem
              icon={<ArrowDown size={18} />}
              label="Move later"
              onClick={() => {
                setMenu(null)
                moveCardTo(accountId, id, at + 1)
              }}
            />
          )}
          {order.length > 0 && (
            <MenuItem
              icon={<RotateCcw size={18} />}
              label="Usual order"
              onClick={() => {
                setMenu(null)
                moveCardTo(accountId, id, null)
              }}
            />
          )}
          <div className="today-move-hint">Or drag a card by its title onto another one.</div>
        </Menu>
      )}
    </section>
  )
}

function EventRow({
  accountId,
  e,
  now,
  color
}: {
  accountId: string
  e: CalendarEvent
  now: number
  color?: string
}) {
  const live = e.start - 10 * 60_000 <= now && now < e.end
  const joinable = !!e.talkToken || !!e.onlineMeeting
  const notesOn = useFeature(accountId, 'notes')
  const userId = useApp((s) => s.accounts[accountId]?.user?.id)
  const hasNotes = useHasNotes(accountId, e, userId)
  return (
    <div className={`today-row today-event${live ? ' live' : ''}`} onClick={() => openEvent(accountId, e)}>
      <span className="today-event-time">{timeLabel(e, now)}</span>
      <span className="today-event-bar" style={{ ['--c' as string]: color ?? 'var(--button-bg)' }} />
      <span className="today-row-text">
        <span className="today-row-title">{e.title}</span>
        <span className="today-row-sub">
          {formatEventTime(e)}
          {notesOn && hasNotes && ' · notes ready'}
        </span>
        <span className="today-event-links">
          {notesOn && !hasNotes && (
            <button
              className="link-btn"
              title="Make the meeting’s notes (from the template “Meeting notes”) and open its hub"
              onClick={(ev) => {
                ev.stopPropagation()
                void createMeetingNote(accountId, e).then((id) => id != null && openMeetingHub(accountId, e))
              }}
            >
              Start notes
            </button>
          )}
          <button
            className="link-btn"
            title="The meeting’s notes, mail, chat, files and people on one page"
            onClick={(ev) => {
              ev.stopPropagation()
              openMeetingHub(accountId, e)
            }}
          >
            Open hub
          </button>
        </span>
      </span>
      {joinable && (
        <button
          className={`ev-btn${live ? '' : ' light'}`}
          onClick={(ev) => {
            ev.stopPropagation()
            if (e.talkToken) joinEventCall(accountId, e)
            else if (e.onlineMeeting) void window.hubbub.app.openExternal(e.onlineMeeting.url)
          }}
        >
          <Video size={15} /> Join
        </button>
      )}
    </div>
  )
}

/** Whether a meeting is known to have notes (named on the event, or made or found on this computer) */
function useHasNotes(accountId: string, e: CalendarEvent, userId: string | undefined): boolean {
  const known = usePrefs((s) => s.meetingNotes[`${accountId}|${e.uid}|${occurrenceOf(e)}`])
  return known !== undefined || (!!userId && noteFor(e.noteLinks, userId, occurrenceOf(e)) !== undefined)
}

/** The next meeting, larger: who's coming, its notes, files and chat, with Join and the hub */
function NextUp({
  accountId,
  account,
  e,
  now
}: {
  accountId: string
  account: AccountState
  e: CalendarEvent
  now: number
}) {
  const notesOn = useFeature(accountId, 'notes')
  const hasNotes = useHasNotes(accountId, e, account.user?.id)
  const unread = e.talkToken ? (account.rooms[e.talkToken]?.unreadMessages ?? 0) : 0
  const people = [...(e.organizer ? [e.organizer] : []), ...e.attendees].filter(
    (p, i, all) => !p.resource && all.findIndex((q) => (q.email ?? q.name) === (p.email ?? p.name)) === i
  )
  const yes = people.filter((p) => p === e.organizer || p.answer === 'ACCEPTED').length
  const going = e.start <= now
  const mins = Math.max(0, Math.round((e.start - now) / 60_000))
  const when = going
    ? 'Now'
    : mins < 60
      ? `In ${mins} min`
      : `At ${new Date(e.start).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })}`
  const facts = [
    formatEventTime(e),
    people.length > 1 ? `${people.length} invited, ${yes} yes` : '',
    notesOn ? (hasNotes ? 'notes ready' : 'no notes yet') : '',
    e.attachments?.length ? `${e.attachments.length} ${e.attachments.length === 1 ? 'file' : 'files'}` : '',
    unread ? `${unread} new in the chat` : ''
  ].filter(Boolean)
  const joinable = !!e.talkToken || !!e.onlineMeeting
  return (
    <div className={`today-next${going ? ' live' : ''}`}>
      <div className="today-next-label">Next up · {when}</div>
      <button className="today-next-title" onClick={() => openEvent(accountId, e)}>
        {e.title}
      </button>
      <div className="today-next-facts">{facts.join(' · ')}</div>
      {people.length > 1 && (
        <div className="today-next-people">
          {people.slice(0, 6).map((p) => (
            <Avatar key={p.email ?? p.name} accountId={accountId} name={p.name || p.email || '?'} size={24} />
          ))}
          {people.length > 6 && <span className="today-next-more">+{people.length - 6}</span>}
        </div>
      )}
      <div className="today-next-actions">
        {joinable && (
          <button
            className="ev-btn join"
            onClick={() => {
              if (e.talkToken) joinEventCall(accountId, e)
              else if (e.onlineMeeting) void window.hubbub.app.openExternal(e.onlineMeeting.url)
            }}
          >
            <Video size={15} /> Join call
          </button>
        )}
        <button className="ev-btn light" onClick={() => openMeetingHub(accountId, e)}>
          <LayoutDashboard size={15} /> Open meeting hub
        </button>
      </div>
    </div>
  )
}

const ANSWERS: { answer: Answer; label: string }[] = [
  { answer: 'ACCEPTED', label: 'Yes' },
  { answer: 'TENTATIVE', label: 'Maybe' },
  { answer: 'DECLINED', label: 'No' }
]

function InvitationRow({ accountId, e }: { accountId: string; e: CalendarEvent }) {
  const answers = mayAnswer(useCalendarAccess(accountId))
  return (
    <div className="today-row today-invite">
      <span className="today-row-text" onClick={() => openEvent(accountId, e)}>
        <span className="today-row-title">{e.title}</span>
        <span className="today-row-sub">
          {new Date(e.start).toLocaleDateString(dateLocale(), {
            weekday: 'short',
            day: 'numeric',
            month: 'short'
          })}{' '}
          · {formatEventTime(e)}
          {e.organizer ? ` · ${e.organizer.name || e.organizer.email}` : ''}
        </span>
      </span>
      {answers && (
        <span className="today-rsvp">
          {ANSWERS.map((a) => (
            <button
              key={a.answer}
              className="ev-btn light"
              onClick={() => void answerInvitation(accountId, e, a.answer)}
            >
              {a.label}
            </button>
          ))}
        </span>
      )}
    </div>
  )
}

/** One-to-one conversations and group messages */
const isDirect = (r: Room): boolean => r.type === RoomType.OneToOne || isGroupMessage(r)

function preview(r: Room): string {
  const m = r.lastMessage
  if (!m || Array.isArray(m)) return ''
  const who = m.actorDisplayName ? `${m.actorDisplayName.split(' ')[0]}: ` : ''
  return `${who}${previewText(m)}`.slice(0, 120)
}

function shortDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(dateLocale(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short'
  })
}

/** "09:00", "All day", or "Now" for something that started on an earlier day */
function timeLabel(e: CalendarEvent, now: number): string {
  if (e.allDay || e.end - e.start >= 20 * 3_600_000) return 'All day'
  if (e.start < dayStart(now)) return 'Now'
  return new Date(e.start).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })
}

const NO_FOLLOW: FollowEntry[] = []

/** What's overdue or due today in Follow up */
function FollowUpCard({ accountId }: { accountId: string }) {
  const items = useFollowUp((s) => s.accounts[accountId]?.items ?? NO_FOLLOW)
  useEffect(() => {
    if (!useFollowUp.getState().accounts[accountId]?.loaded) void loadFollowUp(accountId)
  }, [accountId])
  const due = groupFollowUps(items, Date.now()).filter((g) => g.group === 'overdue' || g.group === 'today')
  const shown = due.flatMap((g) => g.items)
  return (
    <Card
      id="followup"
      icon={<ListChecks size={18} />}
      title={shown.length ? `Follow up · ${shown.length}` : 'Follow up'}
      action={
        <button className="link-btn" onClick={() => showFollowUpView(accountId)}>
          Open
        </button>
      }
    >
      {!shown.length ? (
        <p className="today-empty">Nothing overdue or due today.</p>
      ) : (
        shown.slice(0, 5).map((i) => <FollowUpRow key={i.key} accountId={accountId} item={i} />)
      )}
      {shown.length > 5 && <p className="today-note">And {shown.length - 5} more in Follow up.</p>}
    </Card>
  )
}
