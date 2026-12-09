import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Eye,
  Flag,
  Globe,
  ListTodo,
  Plus,
  Tag,
  Trash2,
  UserRound,
  Users,
  X
} from 'lucide-react'
import {
  inView,
  overdue,
  parseQuickAdd,
  priorityLevel,
  PRIORITY,
  sortTasksBy,
  subtasksOf,
  taskTree,
  type Task,
  type TaskNode,
  type TaskSort
} from '@renderer/lib/tasks'
import { usePrefs } from '@renderer/store/prefs'
import {
  createTask,
  deleteTask,
  editableLists,
  listOrigin,
  moveTask,
  openTask,
  placeTask,
  saveTask,
  setTaskDone,
  showListSharing,
  tasksShown,
  useTasks,
  type AccountTasks,
  type TasksPlace
} from '@renderer/sync/tasks'
import { openLink } from '@renderer/sync/notifications'
import { TASK_VIEWS } from './TasksSidebar'
import { ListSharing } from './ListSharing'
import { OfflineNotice } from '../common/PendingChanges'
import { dateLocale } from '@renderer/lib/locale'
import { t } from '@renderer/i18n'
import { useTasksKeys } from '../keys/view-keys'
import { useRovingList } from '../common/roving'
import { announce } from '../common/a11y'
import { deckBoardOfList, deckTask } from '@renderer/lib/deck'
import { DeckTaskNote } from '../deck/DeckTaskNote'

// Tasks: the tasks of a view or list, with subtasks under their task, sorted by due date, priority or by
// hand (dragged into place), a line to add one ("Call Erik tomorrow !"), and the details of the one chosen
// beside them. The same tasks as in Nextcloud Tasks and on your phone.

const SORTS: { id: TaskSort; labelKey: `view.sorts.${TaskSort}` }[] = [
  { id: 'due', labelKey: 'view.sorts.due' },
  { id: 'priority', labelKey: 'view.sorts.priority' },
  { id: 'manual', labelKey: 'view.sorts.manual' }
]

const DRAG_TYPE = 'application/x-hubbub-task'

const ALL: TasksPlace = { kind: 'view', view: 'all' }

/** When it's due (or starts), short: "Today", "Tomorrow 14:00", "Mon 3 Dec" */
export function whenText(at: number, allDay: boolean | undefined, now: number): string {
  const day = new Date(at).setHours(0, 0, 0, 0)
  const today = new Date(now).setHours(0, 0, 0, 0)
  const days = Math.round((day - today) / 86_400_000)
  const date =
    days === 0
      ? t('tasks:when.today')
      : days === 1
        ? t('tasks:when.tomorrow')
        : days === -1
          ? t('tasks:when.yesterday')
          : new Date(at).toLocaleDateString(dateLocale(), {
              weekday: 'short',
              day: 'numeric',
              month: 'short',
              ...(new Date(at).getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {})
            })
  return allDay
    ? date
    : `${date} ${new Date(at).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })}`
}

export function TasksView({ accountId }: { accountId: string }) {
  const { t } = useTranslation('tasks')
  const state = useTasks((s) => s.accounts[accountId])
  const sort = usePrefs((s) => s.tasksSort)
  const [adding, setAdding] = useState('')
  const [showDone, setShowDone] = useState(false)
  const addRef = useRef<HTMLInputElement>(null)

  // Finished tasks are read while Tasks shows
  useEffect(() => {
    tasksShown(accountId, true)
    const t = setInterval(() => tasksShown(accountId, true), 120_000)
    return () => {
      clearInterval(t)
      tasksShown(accountId, false)
    }
  }, [accountId])
  useEffect(() => {
    const focus = (): void => addRef.current?.focus()
    window.addEventListener('hubbub:new-task', focus)
    return () => window.removeEventListener('hubbub:new-task', focus)
  }, [])

  const place = state?.place ?? ALL
  const list = place.kind === 'list' ? state?.lists.find((l) => l.href === place.href) : undefined
  const title =
    place.kind === 'list'
      ? (list?.name ?? t('view.listFallback'))
      : (() => {
          const v = TASK_VIEWS.find((v) => v.view === place.view)
          return v ? t(v.nameKey) : ''
        })()
  const all = useMemo(() => [...(state?.tasks ?? []), ...(state?.done ?? [])], [state?.tasks, state?.done])
  const shown = useMemo(() => {
    const open = state?.tasks ?? []
    if (place.kind === 'list') return open.filter((t) => t.listHref === place.href)
    if (place.view === 'completed')
      return [...(state?.done ?? [])].sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0))
    return open.filter((t) => inView(t, place.view, Date.now()))
  }, [state?.tasks, state?.done, place])
  const tree = useMemo(
    () => taskTree(place.kind === 'view' && place.view === 'completed' ? shown : sortTasksBy(shown, sort)),
    [shown, sort, place]
  )
  useTasksKeys(accountId, tree)
  // One Tab stop for the list, on the open task; ↓ ↑ J K (useTasksKeys) open the next one and the focus goes
  // along
  const roving = useRovingList({
    item: '.task-row',
    current: '.task-row.active',
    noArrows: true,
    follow: true
  })
  const doneHere = place.kind === 'list' ? (state?.done ?? []).filter((t) => t.listHref === place.href) : []
  const openTaskNow = all.find((t) => t.href === state?.open)
  const lists = editableLists(state)
  const origin = list ? listOrigin(list) : ''
  const sharingList = list && state?.sharing === list.href ? list : undefined

  const add = async (): Promise<void> => {
    const text = adding.trim()
    if (!text) return
    const draft = parseQuickAdd(text, Date.now())
    // A task added in Today is due today, in Important it's important
    if (place.kind === 'view' && place.view === 'today' && draft.dueDay === undefined)
      draft.dueDay = new Date().setHours(0, 0, 0, 0)
    if (place.kind === 'view' && place.view === 'important' && !draft.priority) draft.priority = PRIORITY.high
    setAdding('')
    const task = await createTask(accountId, draft, place.kind === 'list' ? place.href : undefined)
    if (!task) setAdding(text)
  }

  return (
    <main className="center tasks-view">
      <div className="tasks-main">
        <OfflineNotice accountId={accountId} part="tasks" />
        <header className="tasks-head">
          {list && <span className="task-list-dot big" style={{ background: list.color }} />}
          <h2>{title}</h2>
          <span className="tasks-count">{shown.length || ''}</span>
          {list && (origin || list.canShare) && (
            <button
              className={`tasks-origin${list.writable ? '' : ' view-only'}${sharingList ? ' active' : ''}`}
              title={list.sharedBy ? t('view.whoSharedIt') : t('view.whoItsSharedWith')}
              onClick={() => showListSharing(accountId, sharingList ? null : list.href)}
            >
              {list.sharedBy ? (
                <UserRound size={13} />
              ) : !list.writable ? (
                <Eye size={13} />
              ) : list.publicUrl && !list.shares?.length ? (
                <Globe size={13} />
              ) : (
                <Users size={13} />
              )}
              {origin || t('view.share')}
            </button>
          )}
          <span className="spacer" />
          <label className="tasks-sort">
            {t('view.sortBy')}
            <select
              className="input"
              value={sort}
              onChange={(e) => usePrefs.getState().set({ tasksSort: e.target.value as TaskSort })}
            >
              {SORTS.map((s) => (
                <option key={s.id} value={s.id}>
                  {t(s.labelKey)}
                </option>
              ))}
            </select>
          </label>
        </header>
        {list && deckBoardOfList(list.href) !== null ? (
          <DeckTaskNote accountId={accountId} list={list} />
        ) : list && !list.writable ? (
          <p className="tasks-view-only">
            <Eye size={14} />
            {list.sharedBy ? t('view.viewOnlySharedBy', { name: list.sharedBy }) : t('view.viewOnly')}
          </p>
        ) : (
          !(place.kind === 'view' && place.view === 'completed') && (
            <div className="tasks-add">
              <Plus size={16} />
              <input
                ref={addRef}
                className="input"
                placeholder={
                  list ? t('view.addPlaceholderToList', { list: list.name }) : t('view.addPlaceholder')
                }
                value={adding}
                onChange={(e) => setAdding(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void add()}
              />
            </div>
          )
        )}
        <div className="tasks-scroll" {...roving}>
          {!state || (state.loading && !state.lists.length) ? (
            <div className="empty-state">
              <div className="spinner" />
            </div>
          ) : !tree.length && !doneHere.length ? (
            <div className="empty-state">
              <ListTodo size={40} strokeWidth={1.5} />
              <p>
                {place.kind === 'view' && place.view === 'completed'
                  ? t('view.nothingFinished')
                  : t('view.nothingToDo')}
              </p>
            </div>
          ) : (
            <>
              <TaskRows
                accountId={accountId}
                nodes={tree}
                state={state}
                showList={place.kind === 'view'}
                manual={sort === 'manual'}
              />
              {doneHere.length > 0 && (
                <>
                  <button className="tasks-done-toggle" onClick={() => setShowDone(!showDone)}>
                    {showDone ? <ChevronDown size={14} /> : <ChevronRight size={14} />}{' '}
                    {t('view.completedToggle', { n: doneHere.length })}
                  </button>
                  {showDone && (
                    <TaskRows
                      accountId={accountId}
                      nodes={taskTree(doneHere)}
                      state={state}
                      showList={false}
                      manual={false}
                    />
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
      {sharingList ? (
        <ListSharing accountId={accountId} list={sharingList} />
      ) : (
        openTaskNow &&
        state && (
          <TaskDetails
            key={openTaskNow.href}
            accountId={accountId}
            task={openTaskNow}
            state={state}
            all={all}
            lists={lists}
          />
        )
      )}
    </main>
  )
}

function TaskRows({
  accountId,
  nodes,
  state,
  showList,
  manual,
  depth = 0
}: {
  accountId: string
  nodes: TaskNode[]
  state: AccountTasks
  showList: boolean
  manual: boolean
  depth?: number
}) {
  // t is the task below
  const { t: tr } = useTranslation('tasks')
  const [over, setOver] = useState<string | null>(null)
  const now = Date.now()
  const find = (href: string): Task | undefined => nodes.find((n) => n.task.href === href)?.task
  const drop = (e: DragEvent, target: Task): void => {
    e.preventDefault()
    setOver(null)
    const href = e.dataTransfer.getData(DRAG_TYPE)
    const moved = find(href)
    if (!moved || moved.href === target.href) return
    // Dropped on a task: it goes just before it
    const i = nodes.findIndex((n) => n.task.href === target.href)
    const before = nodes
      .slice(0, i)
      .filter((n) => n.task.href !== href)
      .at(-1)?.task
    void placeTask(accountId, moved, before, target)
  }
  /** Moves a task one place up or down among its neighbours, keeping the focus on it */
  const move = (task: Task, d: -1 | 1): void => {
    const i = nodes.findIndex((n) => n.task.href === task.href)
    const j = i + d
    if (i < 0 || j < 0 || j >= nodes.length) return
    const [before, after] = d < 0 ? [nodes[j - 1]?.task, nodes[j].task] : [nodes[j].task, nodes[j + 1]?.task]
    void placeTask(accountId, task, before, after).then(() =>
      requestAnimationFrame(() => {
        document.querySelector<HTMLElement>(`.task-row[data-href="${CSS.escape(task.href)}"]`)?.focus()
        announce(tr(d < 0 ? 'a11y.movedUp' : 'a11y.movedDown'))
      })
    )
  }
  return (
    <>
      {nodes.map(({ task: t, children }) => {
        const list = state.lists.find((l) => l.href === t.listHref)
        const level = priorityLevel(t.priority)
        const late = overdue(t, now)
        const viewOnly = !!list && !list.writable
        return (
          <div key={t.href} className="task-group">
            <div
              className={`task-row${state.open === t.href ? ' active' : ''}${t.done ? ' done' : ''}${over === t.href ? ' drop-before' : ''}`}
              style={{ paddingLeft: 16 + depth * 24 }}
              role="button"
              tabIndex={0}
              data-href={t.href}
              onClick={() => openTask(accountId, state.open === t.href ? null : t.href)}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return
                if (e.key === 'Enter') openTask(accountId, t.href)
                // Alt+↑ ↓ move it, in your own order, as dragging does
                if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && manual) {
                  e.preventDefault()
                  e.stopPropagation()
                  if (!t.done && !viewOnly) move(t, e.key === 'ArrowUp' ? -1 : 1)
                }
              }}
              draggable={manual && !t.done && !viewOnly}
              onDragStart={(e) => {
                e.dataTransfer.setData(DRAG_TYPE, t.href)
                e.dataTransfer.effectAllowed = 'move'
              }}
              onDragOver={(e) => {
                if (!manual || !e.dataTransfer.types.includes(DRAG_TYPE)) return
                e.preventDefault()
                setOver(t.href)
              }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => drop(e, t)}
            >
              <input
                type="checkbox"
                className="task-check"
                checked={!!t.done}
                disabled={viewOnly && !deckTask(t)}
                title={
                  viewOnly
                    ? list?.sharedBy
                      ? tr('row.viewOnlySharedBy', { name: list.sharedBy })
                      : tr('row.viewOnly')
                    : undefined
                }
                aria-label={
                  t.done ? tr('row.markNotDone', { title: t.title }) : tr('row.markDone', { title: t.title })
                }
                style={{ accentColor: list?.color }}
                onClick={(e) => e.stopPropagation()}
                onChange={() => void setTaskDone(accountId, t, !t.done)}
              />
              <span className="task-text">
                <span className="task-title">{t.title}</span>
                <span className="task-meta">
                  {t.due !== undefined && (
                    <span className={`task-due${late ? ' late' : ''}`}>
                      {whenText(t.due, t.dueAllDay, now)}
                    </span>
                  )}
                  {t.start !== undefined && t.due === undefined && (
                    <span>{tr('row.starts', { when: whenText(t.start, t.startAllDay, now) })}</span>
                  )}
                  {!!t.percent && !t.done && <span>{t.percent}%</span>}
                  {children.length > 0 && (
                    <span>
                      {tr('row.subtasks', {
                        done: children.filter((c) => c.task.done).length,
                        total: children.length
                      })}
                    </span>
                  )}
                  {t.categories?.map((c) => (
                    <span key={c} className="task-tag">
                      {c}
                    </span>
                  ))}
                  {showList && list && (
                    <span className="task-in-list">
                      <span className="task-list-dot" style={{ background: list.color }} /> {list.name}
                    </span>
                  )}
                </span>
              </span>
              {level && level !== 'low' && (
                <Flag
                  size={14}
                  className={`task-flag ${level}`}
                  aria-label={tr(`row.priorityFlag.${level}`)}
                />
              )}
            </div>
            {children.length > 0 && (
              <TaskRows
                accountId={accountId}
                nodes={children}
                state={state}
                showList={false}
                manual={manual}
                depth={depth + 1}
              />
            )}
          </div>
        )
      })}
    </>
  )
}

const pad = (n: number): string => String(n).padStart(2, '0')
const dateValue = (at: number): string => {
  const d = new Date(at)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const timeValue = (at: number): string => {
  const d = new Date(at)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}
/** A date (and time, else a day) from the fields */
function fromFields(date: string, time: string): { at: number; allDay: boolean } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!m) return null
  const t = /^(\d{2}):(\d{2})$/.exec(time)
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), t ? Number(t[1]) : 0, t ? Number(t[2]) : 0)
  return { at: d.getTime(), allDay: !t }
}

/** A date with an optional time: changed when either is */
function WhenField({
  label,
  clearLabel,
  at,
  allDay,
  onChange
}: {
  label: string
  /** The button that takes it away: "No start" */
  clearLabel: string
  at?: number
  allDay?: boolean
  onChange: (v: { at: number; allDay: boolean } | null) => void
}) {
  const { t } = useTranslation('tasks')
  const date = at !== undefined ? dateValue(at) : ''
  const time = at !== undefined && !allDay ? timeValue(at) : ''
  return (
    <label className="task-field">
      <span className="task-field-label">{label}</span>
      <span className="task-when">
        <input
          type="date"
          className="input"
          value={date}
          aria-label={t('details.day', { label })}
          onChange={(e) => onChange(e.target.value ? fromFields(e.target.value, time) : null)}
        />
        <input
          type="time"
          className="input"
          value={time}
          aria-label={t('details.time', { label })}
          disabled={!date}
          onChange={(e) => onChange(fromFields(date, e.target.value))}
        />
        {date && (
          <button className="icon-btn small" title={clearLabel} onClick={() => onChange(null)}>
            <X size={14} />
          </button>
        )}
      </span>
    </label>
  )
}

/** A task's details, to change: beside the list */
function TaskDetails({
  accountId,
  task,
  state,
  all,
  lists
}: {
  accountId: string
  task: Task
  state: AccountTasks
  all: Task[]
  lists: ReturnType<typeof editableLists>
}) {
  const { t } = useTranslation(['tasks', 'common'])
  const [title, setTitle] = useState(task.title)
  const [notes, setNotes] = useState(task.description ?? '')
  const [tags, setTags] = useState((task.categories ?? []).join(', '))
  const [sub, setSub] = useState('')
  // The task as stored, whenever it changes (saved, or read again after a change elsewhere)
  const tagList = (task.categories ?? []).join(', ')
  useEffect(() => {
    setTitle(task.title)
    setNotes(task.description ?? '')
    setTags(tagList)
  }, [task.etag, task.title, task.description, tagList])
  const list = state.lists.find((l) => l.href === task.listHref)
  const readOnly = !list?.writable
  const subtasks = all.filter((t) => t.listHref === task.listHref && t.parentUid === task.uid)
  const level = priorityLevel(task.priority)
  const parent = task.parentUid
    ? all.find((t) => t.listHref === task.listHref && t.uid === task.parentUid)
    : undefined

  const addSubtask = async (): Promise<void> => {
    const text = sub.trim()
    if (!text) return
    setSub('')
    const draft = parseQuickAdd(text, Date.now())
    if (!(await createTask(accountId, { ...draft, parentUid: task.uid }, task.listHref))) setSub(text)
  }

  return (
    <aside className="task-details" aria-label={t('details.label')}>
      <div className="task-details-head">
        <input
          type="checkbox"
          className="task-check"
          checked={!!task.done}
          disabled={readOnly && !deckTask(task)}
          aria-label={task.done ? t('details.notDone') : t('details.done')}
          style={{ accentColor: list?.color }}
          onChange={() => void setTaskDone(accountId, task, !task.done)}
        />
        <input
          className="task-details-title"
          value={title}
          disabled={readOnly}
          aria-label={t('details.title')}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => title.trim() && title !== task.title && void saveTask(accountId, task, { title })}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        <button
          className="icon-btn"
          title={t('common:actions.close')}
          onClick={() => openTask(accountId, null)}
        >
          <X size={18} />
        </button>
      </div>
      <div className="task-details-body">
        {list && deckBoardOfList(list.href) !== null ? (
          <DeckTaskNote accountId={accountId} list={list} task={task} small />
        ) : (
          readOnly && (
            <p className="tasks-view-only small">
              <Eye size={13} />
              {list?.sharedBy
                ? t('details.viewOnlySharedBy', { name: list.sharedBy, list: list.name })
                : t('details.viewOnly')}
            </p>
          )
        )}
        {parent && (
          <button className="link-btn task-parent" onClick={() => openTask(accountId, parent.href)}>
            {t('details.subtaskOf', { title: parent.title })}
          </button>
        )}
        <label className="task-field">
          <span className="task-field-label">{t('details.list')}</span>
          <select
            className="input"
            value={task.listHref}
            disabled={readOnly}
            onChange={(e) => void moveTask(accountId, task, e.target.value)}
          >
            {(lists.some((l) => l.href === task.listHref) ? lists : [...lists, ...(list ? [list] : [])]).map(
              (l) => (
                <option key={l.href} value={l.href}>
                  {l.name}
                </option>
              )
            )}
          </select>
        </label>
        <fieldset className="task-fields" disabled={readOnly}>
          <WhenField
            label={t('details.start')}
            clearLabel={t('details.noStart')}
            at={task.start}
            allDay={task.startAllDay}
            onChange={(v) => void saveTask(accountId, task, { start: v })}
          />
          <WhenField
            label={t('details.due')}
            clearLabel={t('details.noDue')}
            at={task.due}
            allDay={task.dueAllDay}
            onChange={(v) => void saveTask(accountId, task, { due: v })}
          />
          <label className="task-field">
            <span className="task-field-label">{t('details.priority')}</span>
            <select
              className="input"
              value={level ?? ''}
              onChange={(e) =>
                void saveTask(accountId, task, {
                  priority: e.target.value ? PRIORITY[e.target.value as keyof typeof PRIORITY] : 0
                })
              }
            >
              <option value="">{t('details.priorities.none')}</option>
              <option value="high">{t('details.priorities.high')}</option>
              <option value="medium">{t('details.priorities.medium')}</option>
              <option value="low">{t('details.priorities.low')}</option>
            </select>
          </label>
          <label className="task-field">
            <span className="task-field-label">{t('details.percentDone')}</span>
            <span className="task-percent">
              <input
                type="range"
                min={0}
                max={100}
                step={10}
                value={task.percent ?? 0}
                disabled={task.done}
                onChange={(e) => void saveTask(accountId, task, { percent: Number(e.target.value) })}
              />
              <span>{task.percent ?? 0}%</span>
            </span>
          </label>
          <label className="task-field">
            <span className="task-field-label">
              <Tag size={13} /> {t('details.tags')}
            </span>
            <input
              className="input"
              value={tags}
              placeholder={t('details.tagsPlaceholder')}
              onChange={(e) => setTags(e.target.value)}
              onBlur={() => {
                const next = tags
                  .split(',')
                  .map((x) => x.trim())
                  .filter(Boolean)
                if (next.join(',') !== (task.categories ?? []).join(','))
                  void saveTask(accountId, task, { categories: next })
              }}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
          </label>
          <label className="task-field column">
            <span className="task-field-label">{t('details.notes')}</span>
            <textarea
              className="input task-notes"
              rows={5}
              value={notes}
              placeholder={t('details.notesPlaceholder')}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={() =>
                notes !== (task.description ?? '') &&
                void saveTask(accountId, task, { description: notes || null })
              }
            />
          </label>
        </fieldset>
        {task.url && (
          <button className="link-btn task-link" onClick={() => openLink(accountId, task.url!)}>
            <ExternalLink size={13} /> {t('details.whatItsAbout')}
          </button>
        )}
        <div className="task-subtasks">
          <div className="task-field-label">{t('details.subtasks')}</div>
          {subtasks.map((s) => (
            <div key={s.href} className={`task-subtask${s.done ? ' done' : ''}`}>
              <input
                type="checkbox"
                className="task-check"
                checked={!!s.done}
                disabled={readOnly}
                aria-label={
                  s.done ? t('row.markNotDone', { title: s.title }) : t('row.markDone', { title: s.title })
                }
                style={{ accentColor: list?.color }}
                onChange={() => void setTaskDone(accountId, s, !s.done)}
              />
              <button className="link-btn" onClick={() => openTask(accountId, s.href)}>
                {s.title}
              </button>
            </div>
          ))}
          {!readOnly && (
            <input
              className="input"
              placeholder={t('details.addSubtask')}
              value={sub}
              onChange={(e) => setSub(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void addSubtask()}
            />
          )}
        </div>
      </div>
      {!readOnly && (
        <div className="task-details-foot">
          <button className="btn btn-tertiary danger small" onClick={() => deleteTask(accountId, task)}>
            <Trash2 size={14} />{' '}
            {subtasksOf(task, all).length ? t('details.deleteWithSubtasks') : t('details.delete')}
          </button>
        </div>
      )}
    </aside>
  )
}
