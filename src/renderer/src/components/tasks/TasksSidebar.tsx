import { useState } from 'react'
import {
  CalendarDays,
  CheckCircle2,
  ExternalLink,
  Eye,
  Flag,
  Globe,
  ListTodo,
  MoreHorizontal,
  Palette,
  Pencil,
  Plus,
  Sun,
  Trash2,
  Users
} from 'lucide-react'
import { parseCalendarList, type CalendarInfo } from '@renderer/lib/caldav'
import { inView, type TaskView } from '@renderer/lib/tasks'
import { setApp, useApp } from '@renderer/store/app'
import {
  createList,
  deleteList,
  listOrigin,
  recolorList,
  renameList,
  showListSharing,
  showTasksPlace,
  useTasks,
  type TasksPlace
} from '@renderer/sync/tasks'
import { CallWidget } from '../calls/CallWidget'
import { ColorPicker } from '../common/ColorPicker'
import { anchorFrom, Menu, MenuItem, Popover, type Anchor } from '../common/Menu'
import { CALENDAR_COLORS } from '../calendar/CalendarSourceDialog'

// Tasks' sidebar: a new task, the views (All, Today, Upcoming, Important, Completed) and the task lists,
// each with its color, to rename, recolor or delete: your own, then those shared with you (with who
// shared them), marked when shared, public or view only.

export const TASK_VIEWS: { view: TaskView; name: string; icon: typeof ListTodo }[] = [
  { view: 'all', name: 'All', icon: ListTodo },
  { view: 'today', name: 'Today', icon: Sun },
  { view: 'upcoming', name: 'Upcoming', icon: CalendarDays },
  { view: 'important', name: 'Important', icon: Flag },
  { view: 'completed', name: 'Completed', icon: CheckCircle2 }
]

const same = (a: TasksPlace | undefined, b: TasksPlace): boolean => JSON.stringify(a) === JSON.stringify(b)

export function TasksSidebar({ accountId }: { accountId: string }) {
  const label = useApp((s) => s.accounts[accountId]?.info.label)
  const serverUrl = useApp((s) => s.accounts[accountId]?.info.serverUrl ?? '')
  const state = useTasks((s) => s.accounts[accountId])
  const [menu, setMenu] = useState<{ anchor: Anchor; list: CalendarInfo } | null>(null)
  const [coloring, setColoring] = useState<{ anchor: Anchor; list: CalendarInfo } | null>(null)
  const place = state?.place ?? { kind: 'view', view: 'all' }
  const tasks = state?.tasks ?? []
  const now = Date.now()
  const count = (view: TaskView): number =>
    view === 'completed' ? (state?.done.length ?? 0) : tasks.filter((t) => inView(t, view, now)).length

  const newList = (): void =>
    setApp({
      modal: {
        type: 'ask-name',
        title: 'New list',
        placeholder: 'Name',
        confirmLabel: 'Create',
        onSubmit: async (name) => {
          const color = CALENDAR_COLORS[(state?.lists.length ?? 0) % CALENDAR_COLORS.length]
          const href = await createList(accountId, name, color)
          if (href) showTasksPlace(accountId, { kind: 'list', href })
          return !!href
        }
      }
    })
  const rename = (list: CalendarInfo): void =>
    setApp({
      modal: {
        type: 'ask-name',
        title: `Rename ${list.name}`,
        placeholder: 'Name',
        confirmLabel: 'Rename',
        initial: list.name,
        onSubmit: (name) => renameList(accountId, list, name)
      }
    })

  const own = (state?.lists ?? []).filter((l) => !l.sharedBy)
  const shared = (state?.lists ?? []).filter((l) => l.sharedBy)
  const listItem = (l: CalendarInfo): React.ReactNode => {
    const p: TasksPlace = { kind: 'list', href: l.href }
    const mine = l.writable && !l.sharedBy
    const origin = listOrigin(l)
    return (
      <div key={l.href} className="cal-item-row task-list-row">
        <button
          className={`cal-item${same(place, p) ? ' active' : ''}`}
          title={origin ? `${l.name}: ${origin}` : undefined}
          onClick={() => showTasksPlace(accountId, p)}
          onContextMenu={(e) => {
            if (!mine) return
            e.preventDefault()
            setMenu({ anchor: { x: e.clientX, y: e.clientY }, list: l })
          }}
        >
          <span className="task-list-dot" style={{ background: l.color }} />
          <span className="cal-item-name">{l.name}</span>
          {l.sharedBy && <span className="cal-item-note">{l.sharedBy}</span>}
          <span className="task-list-badges">
            {!!l.shares?.length && <Users size={13} aria-label="Shared" />}
            {l.publicUrl && <Globe size={13} aria-label="Public link" />}
            {!l.writable && <Eye size={13} aria-label="View only" />}
          </span>
          <span className="cal-item-count">{tasks.filter((t) => t.listHref === l.href).length || ''}</span>
        </button>
        {mine && (
          <button
            className="cal-item-edit"
            title="List actions"
            onClick={(e) => setMenu({ anchor: anchorFrom(e.currentTarget), list: l })}
          >
            <MoreHorizontal size={14} />
          </button>
        )}
      </div>
    )
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <span className="sidebar-header-title static">{label}</span>
      </div>
      <div className="sidebar-scroll cal-side ws-side">
        <button className="cal-new" onClick={() => window.dispatchEvent(new Event('hubbub:new-task'))}>
          <Plus size={16} /> New task
        </button>
        <div className="cal-section">
          <div className="cal-section-title">Tasks</div>
          {TASK_VIEWS.map(({ view, name, icon: Icon }) => {
            const p: TasksPlace = { kind: 'view', view }
            return (
              <button
                key={view}
                className={`cal-item${same(place, p) ? ' active' : ''}`}
                onClick={() => showTasksPlace(accountId, p)}
              >
                <Icon size={16} />
                <span className="cal-item-name">{name}</span>
                {state && <span className="cal-item-count">{count(view) || ''}</span>}
              </button>
            )
          })}
        </div>
        <div className="cal-section">
          <div className="cal-section-title">{shared.length ? 'My lists' : 'Lists'}</div>
          {own.map(listItem)}
          <button className="cal-item" onClick={newList}>
            <Plus size={16} />
            <span className="cal-item-name">New list</span>
          </button>
        </div>
        {shared.length > 0 && (
          <div className="cal-section">
            <div className="cal-section-title">Shared with me</div>
            {shared.map(listItem)}
          </div>
        )}
        {state?.error && <p className="cal-side-note error">{state.error}</p>}
        <button
          className="cal-side-link"
          onClick={() =>
            void window.hubbub.app.openNextcloud(accountId, `${serverUrl.replace(/\/+$/, '')}/apps/tasks/`)
          }
        >
          <ExternalLink size={13} /> Open Tasks in Nextcloud
        </button>
      </div>
      {menu && (
        <Menu anchor={menu.anchor} onClose={() => setMenu(null)}>
          <MenuItem
            icon={<Pencil size={18} />}
            label="Rename…"
            onClick={() => {
              setMenu(null)
              rename(menu.list)
            }}
          />
          <MenuItem
            icon={<Users size={18} />}
            label="Sharing…"
            onClick={() => {
              setMenu(null)
              showTasksPlace(accountId, { kind: 'list', href: menu.list.href })
              showListSharing(accountId, menu.list.href)
            }}
          />
          <MenuItem
            icon={<Palette size={18} />}
            label="Color…"
            onClick={() => {
              setMenu(null)
              setColoring({ anchor: menu.anchor, list: menu.list })
            }}
          />
          <MenuItem
            icon={<Trash2 size={18} />}
            label="Delete…"
            danger
            onClick={() => {
              setMenu(null)
              void holdsEvents(accountId, menu.list).then((events) =>
                deleteList(accountId, menu.list, events)
              )
            }}
          />
        </Menu>
      )}
      {coloring && (
        <Popover
          anchor={coloring.anchor}
          onClose={() => setColoring(null)}
          className="popover cal-color-menu"
        >
          <div className="smart-picker-title">Color of {coloring.list.name}</div>
          <ColorPicker
            colors={CALENDAR_COLORS}
            value={coloring.list.color}
            onChange={(color) => {
              setColoring(null)
              void recolorList(accountId, coloring.list, color)
            }}
          />
        </Popover>
      )}
      <CallWidget />
    </aside>
  )
}

/** Whether a list is a calendar that holds events too (then it isn't deleted from Tasks) */
async function holdsEvents(accountId: string, list: CalendarInfo): Promise<boolean> {
  const user = useApp.getState().accounts[accountId]?.info.userId ?? ''
  const xml = await window.hubbub.calendars(accountId)
  return parseCalendarList(xml, user, 'VEVENT').some((c) => c.href === list.href)
}
