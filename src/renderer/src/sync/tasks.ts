import { create } from 'zustand'
import type { ChatMessage } from '@shared/talk-types'
import { parseCalendarList, type CalendarInfo } from '@renderer/lib/caldav'
import { toPlainText } from '@renderer/lib/messages'
import {
  completeTaskIcs,
  dueTaskIcs,
  editTaskIcs,
  manualOrder,
  newTaskIcs,
  parseTasks,
  sortTasks,
  subtasksOf,
  taskFromIcs,
  type Task,
  type TaskChange,
  type TaskDraft,
  type TaskView
} from '@renderer/lib/tasks'
import { newUid } from '@renderer/lib/ical-edit'
import { setApp, showToast, useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { messageLink } from './actions'

// Your tasks from Nextcloud Tasks (to-dos in your task lists): for Tasks, Today and Follow up, and new
// tasks from messages and mail. They're the same tasks as in Nextcloud and on your phone. Each change is
// written with the ETag it was read with, so a change made elsewhere meanwhile is never overwritten.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** What Tasks shows: one of the views, or a list */
export type TasksPlace = { kind: 'view'; view: TaskView } | { kind: 'list'; href: string }

export interface AccountTasks {
  lists: CalendarInfo[]
  /** The open tasks */
  tasks: Task[]
  /** The finished ones, read while Tasks shows (see `full`) */
  done: Task[]
  loading: boolean
  error?: string
  /** Tasks shows: finished tasks are read too */
  full?: boolean
  place?: TasksPlace
  /** The task whose details show (its path) */
  open?: string | null
}

const empty = (): AccountTasks => ({ lists: [], tasks: [], done: [], loading: false })

export const useTasks = create<{ accounts: Record<string, AccountTasks> }>(() => ({ accounts: {} }))

const patch = (accountId: string, p: Partial<AccountTasks>): void =>
  useTasks.setState((s) => ({
    accounts: { ...s.accounts, [accountId]: { ...(s.accounts[accountId] ?? empty()), ...p } }
  }))

export const tasksOf = (accountId: string): AccountTasks => useTasks.getState().accounts[accountId] ?? empty()

/** Shows a view or list in Tasks */
export const showTasksPlace = (accountId: string, place: TasksPlace): void =>
  patch(accountId, { place, open: null })

/** Shows a task in Tasks: its list, with its details */
export function showTask(accountId: string, href: string): void {
  const task = [...tasksOf(accountId).tasks, ...tasksOf(accountId).done].find((t) => t.href === href)
  setApp((s) => {
    const a = s.accounts[accountId]
    if (!a) return
    s.activeAccountId = accountId
    a.view = 'tasks'
    s.rhs = null
  })
  if (task) patch(accountId, { place: { kind: 'list', href: task.listHref }, open: href })
}

/** Shows a task's details (null: none) */
export const openTask = (accountId: string, href: string | null): void => patch(accountId, { open: href })

/** The lists tasks can be added to: the user's own writable ones */
export const writableLists = (a: AccountTasks | undefined): CalendarInfo[] =>
  (a?.lists ?? []).filter((l) => l.writable && !l.sharedBy && !l.subscription)

/** The list new tasks go into: the one chosen in Today, else one called Tasks, else the first */
export function defaultList(accountId: string): CalendarInfo | undefined {
  const lists = writableLists(useTasks.getState().accounts[accountId])
  const chosen = usePrefs.getState().defaultTaskLists[accountId]
  return lists.find((l) => l.href === chosen) ?? lists.find((l) => /^tasks$/i.test(l.name)) ?? lists[0]
}

/** The open tasks not in calendars hidden in Calendar (for Today) */
export function shownTasks(accountId: string): Task[] {
  const hidden = usePrefs.getState().hiddenCalendars[accountId] ?? []
  return tasksOf(accountId).tasks.filter((t) => !hidden.includes(t.listHref))
}

/** Reads the task lists and their tasks again (with the finished ones while Tasks shows) */
export async function loadTasks(accountId: string): Promise<void> {
  const a = useApp.getState().accounts[accountId]
  if (!a || a.status !== 'online') return
  const full = !!tasksOf(accountId).full
  patch(accountId, { loading: true })
  try {
    // Subscriptions (calendar links) can carry to-dos too, but nobody can tick them off
    const lists = parseCalendarList(await window.hubbub.calendars(accountId), a.info.userId, 'VTODO').filter(
      (l) => !l.subscription
    )
    const all = await Promise.all(
      lists.map((l) =>
        window.hubbub
          .calendarTasks(accountId, l.href, full)
          .then((xml) => parseTasks(xml, l.href, full))
          .catch(() => [])
      )
    )
    const tasks = all.flat()
    patch(accountId, {
      lists,
      tasks: sortTasks(tasks.filter((t) => !t.done)),
      ...(full ? { done: tasks.filter((t) => t.done) } : {}),
      loading: false,
      error: undefined
    })
  } catch (err) {
    patch(accountId, { loading: false, error: errorText(err) })
  }
}

/** Tasks shows (finished tasks are read too while it does), or no longer */
export function tasksShown(accountId: string, shown: boolean): void {
  patch(accountId, { full: shown })
  if (shown) void loadTasks(accountId)
}

/** Puts a task as it is now in place of the one before (or takes it away, `next` null) */
function replaceTask(accountId: string, href: string, next: Task | null): void {
  const a = tasksOf(accountId)
  const rest = (list: Task[]): Task[] => list.filter((t) => t.href !== href)
  const tasks = rest(a.tasks)
  const done = rest(a.done)
  if (next) (next.done ? done : tasks).push(next)
  patch(accountId, { tasks: sortTasks(tasks), done, ...(a.open === href && !next ? { open: null } : {}) })
}

/** Raised when the task changed elsewhere since it was read */
class Changed extends Error {}

/**
 * Writes a change to a task with the ETag it was read with. When it changed elsewhere in the meantime:
 * a small change of its own (`again`: ticking off, a due day, its place) is made once more on the task as
 * it is now; anything else is not, and the tasks are read again
 */
async function writeTask(
  accountId: string,
  task: Task,
  edit: (ics: string) => string,
  again = false
): Promise<Task> {
  let ics = task.ics
  let etag = task.etag ?? null
  for (let attempt = 0; ; attempt++) {
    if (!ics || !etag) {
      const got = await window.hubbub.calendarObject(accountId, { method: 'GET', href: task.href })
      if (got.status !== 200) throw new Error(`HTTP ${got.status}`)
      ics = got.body
      etag = got.etag
    }
    const body = edit(ics)
    const res = await window.hubbub.calendarObject(accountId, { method: 'PUT', href: task.href, body, etag })
    if (res.status === 412 && again && attempt === 0) {
      ics = undefined
      continue
    }
    if (res.status === 412) throw new Changed()
    if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`)
    const next = taskFromIcs(body, task.href, task.listHref, res.etag ?? undefined) ?? task
    // Without an ETag back, the next change reads it first
    if (!res.etag) delete next.etag
    replaceTask(accountId, task.href, next)
    return next
  }
}

/** Says why a change didn't go through, and reads the tasks again when they changed elsewhere */
function failed(accountId: string, err: unknown): void {
  if (err instanceof Changed) {
    showToast(
      'The task was changed elsewhere meanwhile. Here it is as it is now: make your change again.',
      'error'
    )
    void loadTasks(accountId)
  } else showToast(`The task couldn’t be changed: ${errorText(err)}`, 'error')
}

// Lists

/** A new task list, in a color; its path */
export async function createList(accountId: string, name: string, color?: string): Promise<string | null> {
  try {
    const href = await window.hubbub.makeTaskList(accountId, name.trim() || 'Tasks', color)
    await loadTasks(accountId)
    return href
  } catch (err) {
    showToast(`The list couldn’t be made: ${errorText(err)}`, 'error')
    return null
  }
}

export async function renameList(accountId: string, list: CalendarInfo, name: string): Promise<boolean> {
  try {
    await window.hubbub.renameCalendar(accountId, list.href, name)
    await loadTasks(accountId)
    return true
  } catch (err) {
    showToast(`The list couldn’t be renamed: ${errorText(err)}`, 'error')
    return false
  }
}

export async function recolorList(accountId: string, list: CalendarInfo, color: string): Promise<void> {
  try {
    await window.hubbub.setCalendarColor(accountId, list.href, color)
    await loadTasks(accountId)
  } catch (err) {
    showToast(`The color couldn’t be changed: ${errorText(err)}`, 'error')
  }
}

/** Asks, then deletes a list with its tasks. A calendar that also holds events isn't deleted here. */
export function deleteList(accountId: string, list: CalendarInfo, holdsEvents: boolean): void {
  if (holdsEvents) {
    showToast(`${list.name} is a calendar with events too: delete it in Calendar, or in Nextcloud`, 'error')
    return
  }
  const n = tasksOf(accountId).tasks.filter((t) => t.listHref === list.href).length
  setApp({
    modal: {
      type: 'confirm',
      title: `Delete ${list.name}?`,
      body: `The list and all its tasks${n ? ` (${n} open)` : ''} are deleted, here, in Nextcloud and on your devices.`,
      confirmLabel: 'Delete list',
      danger: true,
      onConfirm: async () => {
        try {
          await window.hubbub.deleteCalendar(accountId, list.href)
          const place = tasksOf(accountId).place
          if (place?.kind === 'list' && place.href === list.href)
            showTasksPlace(accountId, { kind: 'view', view: 'all' })
          await loadTasks(accountId)
        } catch (err) {
          showToast(`The list couldn’t be deleted: ${errorText(err)}`, 'error')
        }
      }
    }
  })
}

// Tasks

/** A new task in a list (else the usual one, made when there's none); the task, or null */
export async function createTask(
  accountId: string,
  draft: TaskDraft,
  listHref?: string
): Promise<Task | null> {
  if (!tasksOf(accountId).lists.length) await loadTasks(accountId)
  let list = listHref
    ? writableLists(tasksOf(accountId)).find((l) => l.href === listHref)
    : defaultList(accountId)
  try {
    // No list yet: one called Tasks, as Nextcloud Tasks makes on first use
    if (!list) {
      const href = await window.hubbub.makeTaskList(accountId, 'Tasks')
      await loadTasks(accountId)
      list = writableLists(tasksOf(accountId)).find((l) => l.href === href)
      if (!list) throw new Error('The task list couldn’t be made')
    }
    const uid = newUid()
    const href = `${list.href.replace(/\/?$/, '/')}${uid}.ics`
    const body = newTaskIcs(draft, uid)
    const res = await window.hubbub.calendarObject(accountId, { method: 'PUT', href, body, etag: null })
    if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`)
    const task = taskFromIcs(body, href, list.href, res.etag ?? undefined)
    if (task) replaceTask(accountId, href, task)
    return task
  } catch (err) {
    showToast(`The task couldn’t be added: ${errorText(err)}`, 'error')
    return null
  }
}

/** A new task (from Today, a message, a mail), with a word that it was added */
export async function addTask(accountId: string, draft: TaskDraft, listHref?: string): Promise<boolean> {
  const task = await createTask(accountId, draft, listHref)
  if (!task) return false
  const list = tasksOf(accountId).lists.find((l) => l.href === task.listHref)
  showToast(`Task added to ${list?.name ?? 'Tasks'}`)
  return true
}

/** Changes a task (its title, notes, dates, priority, tags, …) */
export async function saveTask(accountId: string, task: Task, change: TaskChange): Promise<boolean> {
  try {
    await writeTask(accountId, task, (ics) => editTaskIcs(ics, change))
    return true
  } catch (err) {
    failed(accountId, err)
    return false
  }
}

/** Ticks a task off (with its open subtasks, as Nextcloud Tasks does) or opens it again (and the task
 *  it is a subtask of) */
export async function setTaskDone(accountId: string, task: Task, done: boolean): Promise<void> {
  const a = tasksOf(accountId)
  const all = [...a.tasks, ...a.done]
  const also = done
    ? subtasksOf(task, all).filter((t) => !t.done)
    : all.filter((t) => t.done && t.listHref === task.listHref && t.uid === task.parentUid)
  // Out of the open list at once (back if it fails)
  if (done) patch(accountId, { tasks: a.tasks.filter((t) => t.href !== task.href) })
  try {
    for (const t of [task, ...also]) await writeTask(accountId, t, (ics) => completeTaskIcs(ics, done), true)
  } catch (err) {
    failed(accountId, err)
    void loadTasks(accountId)
  }
}

/** Another due day for a task (local midnight), or none */
export async function setTaskDue(accountId: string, task: Task, dueDay: number | null): Promise<void> {
  try {
    await writeTask(accountId, task, (ics) => dueTaskIcs(ics, dueDay), true)
  } catch (err) {
    failed(accountId, err)
  }
}

/** Asks, then deletes a task with its subtasks */
export function deleteTask(accountId: string, task: Task): void {
  const a = tasksOf(accountId)
  const subs = subtasksOf(task, [...a.tasks, ...a.done])
  setApp({
    modal: {
      type: 'confirm',
      title: `Delete “${task.title}”?`,
      body: subs.length
        ? `It's deleted with its ${subs.length === 1 ? 'subtask' : `${subs.length} subtasks`}, here, in Nextcloud and on your devices.`
        : 'It’s deleted here, in Nextcloud and on your devices.',
      confirmLabel: 'Delete',
      danger: true,
      onConfirm: async () => {
        try {
          for (const t of [...subs.reverse(), task]) {
            const res = await window.hubbub.calendarObject(accountId, {
              method: 'DELETE',
              href: t.href,
              etag: t.etag ?? null
            })
            if (res.status === 412) throw new Changed()
            if (res.status !== 404 && (res.status < 200 || res.status >= 300))
              throw new Error(`HTTP ${res.status}`)
            replaceTask(accountId, t.href, null)
          }
        } catch (err) {
          failed(accountId, err)
        }
      }
    }
  })
}

/** Moves a task (with its subtasks) to another list */
export async function moveTask(accountId: string, task: Task, listHref: string): Promise<void> {
  if (listHref === task.listHref) return
  const a = tasksOf(accountId)
  const list = a.lists.find((l) => l.href === listHref)
  try {
    // A subtask moved alone leaves its parent behind: it stands on its own there
    if (task.parentUid) await writeTask(accountId, task, (ics) => editTaskIcs(ics, { parentUid: null }), true)
    const moved =
      tasksOf(accountId)
        .tasks.concat(tasksOf(accountId).done)
        .find((t) => t.href === task.href) ?? task
    for (const t of [moved, ...subtasksOf(moved, [...a.tasks, ...a.done])]) {
      const res = await window.hubbub.calendarObject(accountId, {
        method: 'MOVE',
        href: t.href,
        etag: t.etag ?? null,
        destination: listHref
      })
      if (res.status === 412) throw new Changed()
      if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`)
    }
    if (a.open === task.href)
      patch(accountId, { open: `${listHref.replace(/\/?$/, '/')}${task.href.split('/').pop()}` })
    showToast(`Moved to ${list?.name ?? 'the list'}`)
  } catch (err) {
    failed(accountId, err)
  }
  await loadTasks(accountId)
}

/** Puts a task between two others in the order by hand (as Nextcloud Tasks keeps it) */
export async function placeTask(accountId: string, task: Task, before?: Task, after?: Task): Promise<void> {
  const lo = before ? manualOrder(before) : undefined
  const hi = after ? manualOrder(after) : undefined
  const order =
    lo !== undefined && hi !== undefined
      ? Math.floor((lo + hi) / 2) > lo
        ? Math.floor((lo + hi) / 2)
        : lo + 1
      : lo !== undefined
        ? lo + 1
        : hi !== undefined
          ? hi - 1
          : 0
  try {
    await writeTask(accountId, task, (ics) => editTaskIcs(ics, { sortOrder: order }), true)
  } catch (err) {
    failed(accountId, err)
  }
}

/** The task list "Follow up": found, or made when `make` (on first use) */
export async function followUpList(accountId: string, make: boolean): Promise<CalendarInfo | undefined> {
  if (!tasksOf(accountId).lists.length) await loadTasks(accountId)
  const find = (): CalendarInfo | undefined =>
    writableLists(tasksOf(accountId)).find((l) => /^follow[ -]?up$/i.test(l.name))
  if (find() || !make) return find()
  const href = await window.hubbub.makeTaskList(accountId, 'Follow up')
  await loadTasks(accountId)
  return find() ?? writableLists(tasksOf(accountId)).find((l) => l.href === href)
}

/** A task from a message: its first line as the title, the message and a link back to it */
export function taskFromMessage(accountId: string, token: string, msg: ChatMessage): Promise<boolean> {
  const text = toPlainText(msg)
  const first = text.split('\n').find((l) => l.trim()) ?? 'Message'
  const title = first.length > 80 ? `${first.slice(0, 77)}…` : first
  const room = useApp.getState().accounts[accountId]?.rooms[token]?.displayName
  return addTask(accountId, {
    title,
    description: `${msg.actorDisplayName}${room ? ` in ${room}` : ''}:\n${text}`,
    url: messageLink(accountId, token, msg.id)
  })
}
