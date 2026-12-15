import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  CalendarDays,
  CheckCircle2,
  ExternalLink,
  Eye,
  Flag,
  Globe,
  ListTodo,
  LogOut,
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
  leaveList,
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
import { SharedByOwner } from '../calendar/OwnerGroups'
import { PartSettingsButton } from '../common/PartSettings'
import { SidebarHead } from '../sidebar/SidebarHead'
import { newTask } from '../sidebar/NewActions'

// Tasks' sidebar: a new task, the views (All, Today, Upcoming, Important, Completed) and the task lists,
// each with its color, to rename, share, recolor or delete: your own, then those shared with you (to
// recolor or leave) under a heading per person who shared them, marked when shared, public or view only.

/** The views, with the key of their name (in tasks.json) */
export const TASK_VIEWS: { view: TaskView; nameKey: `views.${TaskView}`; icon: typeof ListTodo }[] = [
  { view: 'all', nameKey: 'views.all', icon: ListTodo },
  { view: 'today', nameKey: 'views.today', icon: Sun },
  { view: 'upcoming', nameKey: 'views.upcoming', icon: CalendarDays },
  { view: 'important', nameKey: 'views.important', icon: Flag },
  { view: 'completed', nameKey: 'views.completed', icon: CheckCircle2 }
]

const same = (a: TasksPlace | undefined, b: TasksPlace): boolean => JSON.stringify(a) === JSON.stringify(b)

export function TasksSidebar({ accountId }: { accountId: string }) {
  const { t } = useTranslation(['tasks', 'common'])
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
        title: t('sidebar.newList'),
        placeholder: t('sidebar.namePlaceholder'),
        confirmLabel: t('common:actions.create'),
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
        title: t('sidebar.renameTitle', { name: list.name }),
        placeholder: t('sidebar.namePlaceholder'),
        confirmLabel: t('sidebar.renameConfirm'),
        initial: list.name,
        onSubmit: (name) => renameList(accountId, list, name)
      }
    })

  const own = (state?.lists ?? []).filter((l) => !l.sharedBy)
  const shared = (state?.lists ?? []).filter((l) => l.sharedBy)
  const listItem = (l: CalendarInfo): React.ReactNode => {
    const p: TasksPlace = { kind: 'list', href: l.href }
    // Your own lists to rename, share, recolor and delete; those shared with you to recolor and leave
    const mine = l.writable && !l.sharedBy
    const actions = mine || !!l.sharedBy
    const origin = listOrigin(l)
    return (
      <div key={l.href} className="cal-item-row task-list-row">
        <button
          className={`cal-item${same(place, p) ? ' active' : ''}`}
          title={origin ? t('sidebar.listTooltip', { name: l.name, origin }) : undefined}
          onClick={() => showTasksPlace(accountId, p)}
          onContextMenu={(e) => {
            if (!actions) return
            e.preventDefault()
            setMenu({ anchor: { x: e.clientX, y: e.clientY }, list: l })
          }}
        >
          <span className="task-list-dot" style={{ background: l.color }} />
          <span className="cal-item-name">{l.name}</span>
          <span className="task-list-badges">
            {!!l.shares?.length && <Users size={13} aria-label={t('sidebar.shared')} />}
            {l.publicUrl && <Globe size={13} aria-label={t('sidebar.publicLink')} />}
            {!l.writable && <Eye size={13} aria-label={t('sidebar.viewOnly')} />}
          </span>
          <span className="cal-item-count">{tasks.filter((t) => t.listHref === l.href).length || ''}</span>
        </button>
        {actions && (
          <button
            className="cal-item-edit"
            title={t('sidebar.listActions')}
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
      <SidebarHead title={<span className="sidebar-header-title static">{label}</span>}>
        <PartSettingsButton part="tasks" />
      </SidebarHead>
      <div className="sidebar-scroll cal-side ws-side">
        <button className="cal-new" onClick={newTask}>
          <Plus size={16} /> {t('sidebar.newTask')}
        </button>
        <div className="cal-section">
          <div className="cal-section-title">{t('common:apps.tasks')}</div>
          {TASK_VIEWS.map(({ view, nameKey, icon: Icon }) => {
            const p: TasksPlace = { kind: 'view', view }
            return (
              <button
                key={view}
                className={`cal-item${same(place, p) ? ' active' : ''}`}
                onClick={() => showTasksPlace(accountId, p)}
              >
                <Icon size={16} />
                <span className="cal-item-name">{t(nameKey)}</span>
                {state && <span className="cal-item-count">{count(view) || ''}</span>}
              </button>
            )
          })}
        </div>
        <div className="cal-section">
          <div className="cal-section-title">{shared.length ? t('sidebar.myLists') : t('sidebar.lists')}</div>
          {own.map(listItem)}
          <button className="cal-item" onClick={newList}>
            <Plus size={16} />
            <span className="cal-item-name">{t('sidebar.newList')}</span>
          </button>
        </div>
        {shared.length > 0 && (
          <div className="cal-section">
            <div className="cal-section-title">{t('sidebar.sharedWithMe')}</div>
            <SharedByOwner
              accountId={accountId}
              part="tasks"
              items={shared}
              render={listItem}
              folded={(name, count) => t('sidebar.ownerFolded', { name, count })}
            />
          </div>
        )}
        {state?.error && <p className="cal-side-note error">{state.error}</p>}
        <button
          className="cal-side-link"
          onClick={() =>
            void window.hubbub.app.openNextcloud(accountId, `${serverUrl.replace(/\/+$/, '')}/apps/tasks/`)
          }
        >
          <ExternalLink size={13} /> {t('sidebar.openInNextcloud')}
        </button>
      </div>
      {menu && (
        <Menu anchor={menu.anchor} onClose={() => setMenu(null)}>
          {!menu.list.sharedBy && (
            <MenuItem
              icon={<Pencil size={18} />}
              label={t('sidebar.menu.rename')}
              onClick={() => {
                setMenu(null)
                rename(menu.list)
              }}
            />
          )}
          <MenuItem
            icon={<Users size={18} />}
            label={menu.list.sharedBy ? t('sidebar.menu.whoShared') : t('sidebar.menu.sharing')}
            onClick={() => {
              setMenu(null)
              showTasksPlace(accountId, { kind: 'list', href: menu.list.href })
              showListSharing(accountId, menu.list.href)
            }}
          />
          <MenuItem
            icon={<Palette size={18} />}
            label={t('sidebar.menu.color')}
            onClick={() => {
              setMenu(null)
              setColoring({ anchor: menu.anchor, list: menu.list })
            }}
          />
          {menu.list.sharedBy ? (
            <MenuItem
              icon={<LogOut size={18} />}
              label={t('sidebar.menu.leave')}
              danger
              onClick={() => {
                setMenu(null)
                leaveList(accountId, menu.list)
              }}
            />
          ) : (
            <MenuItem
              icon={<Trash2 size={18} />}
              label={t('sidebar.menu.delete')}
              danger
              onClick={() => {
                setMenu(null)
                void holdsEvents(accountId, menu.list).then((events) =>
                  deleteList(accountId, menu.list, events)
                )
              }}
            />
          )}
        </Menu>
      )}
      {coloring && (
        <Popover
          anchor={coloring.anchor}
          onClose={() => setColoring(null)}
          className="popover cal-color-menu"
        >
          <div className="smart-picker-title">{t('sidebar.colorOf', { name: coloring.list.name })}</div>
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
