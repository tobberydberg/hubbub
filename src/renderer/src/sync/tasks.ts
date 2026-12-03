import { create } from 'zustand'
import type { ChatMessage } from '@shared/talk-types'
import { parseCalendarList, type CalendarInfo } from '@renderer/lib/caldav'
import { toPlainText } from '@renderer/lib/messages'
import {
  completeTaskIcs,
  dueTaskIcs,
  newTaskIcs,
  parseTasks,
  sortTasks,
  type Task,
  type TaskDraft
} from '@renderer/lib/tasks'
import { newUid } from '@renderer/lib/ical-edit'
import { showToast, useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { messageLink } from './actions'

// Your open tasks from Nextcloud Tasks (to-dos in your task lists), for Today, and new tasks from
// messages. They're the same tasks as in Nextcloud and on your phone.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export interface AccountTasks {
  lists: CalendarInfo[]
  tasks: Task[]
  loading: boolean
  error?: string
}

export const useTasks = create<{ accounts: Record<string, AccountTasks> }>(() => ({ accounts: {} }))

const patch = (accountId: string, p: Partial<AccountTasks>): void =>
  useTasks.setState((s) => ({
    accounts: {
      ...s.accounts,
      [accountId]: { ...(s.accounts[accountId] ?? { lists: [], tasks: [], loading: false }), ...p }
    }
  }))

/** The lists tasks can be added to: the user's own writable ones */
export const writableLists = (a: AccountTasks | undefined): CalendarInfo[] =>
  (a?.lists ?? []).filter((l) => l.writable && !l.sharedBy && !l.subscription)

/** The list new tasks go into: the one chosen in Today, else one called Tasks, else the first */
export function defaultList(accountId: string): CalendarInfo | undefined {
  const lists = writableLists(useTasks.getState().accounts[accountId])
  const chosen = usePrefs.getState().defaultTaskLists[accountId]
  return lists.find((l) => l.href === chosen) ?? lists.find((l) => /^tasks$/i.test(l.name)) ?? lists[0]
}

export async function loadTasks(accountId: string): Promise<void> {
  const a = useApp.getState().accounts[accountId]
  if (!a || a.status !== 'online') return
  patch(accountId, { loading: true })
  try {
    // Subscriptions (calendar links) can carry to-dos too, but nobody can tick them off
    const lists = parseCalendarList(await window.hubbub.calendars(accountId), a.info.userId, 'VTODO').filter(
      (l) => !l.subscription
    )
    const hidden = usePrefs.getState().hiddenCalendars[accountId] ?? []
    const shown = lists.filter((l) => !hidden.includes(l.href))
    const all = await Promise.all(
      shown.map((l) =>
        window.hubbub
          .calendarTasks(accountId, l.href)
          .then((xml) => parseTasks(xml, l.href))
          .catch(() => [])
      )
    )
    patch(accountId, { lists, tasks: sortTasks(all.flat()), loading: false, error: undefined })
  } catch (err) {
    patch(accountId, { loading: false, error: errorText(err) })
  }
}

export async function addTask(accountId: string, draft: TaskDraft, listHref?: string): Promise<boolean> {
  if (!useTasks.getState().accounts[accountId]?.lists.length) await loadTasks(accountId)
  let list = listHref
    ? writableLists(useTasks.getState().accounts[accountId]).find((l) => l.href === listHref)
    : defaultList(accountId)
  try {
    // No list yet: one called Tasks, as Nextcloud Tasks makes on first use
    if (!list) {
      const href = await window.hubbub.makeTaskList(accountId, 'Tasks')
      await loadTasks(accountId)
      list = writableLists(useTasks.getState().accounts[accountId]).find((l) => l.href === href)
      if (!list) throw new Error('The task list couldn’t be made')
    }
    const uid = newUid()
    const href = `${list.href.replace(/\/?$/, '/')}${uid}.ics`
    const res = await window.hubbub.calendarObject(accountId, {
      method: 'PUT',
      href,
      body: newTaskIcs(draft, uid),
      etag: null
    })
    if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`)
    showToast(`Task added to ${list.name}`)
    void loadTasks(accountId)
    return true
  } catch (err) {
    showToast(`The task couldn’t be added: ${errorText(err)}`, 'error')
    return false
  }
}

/** Ticks a task off (or back on); it leaves the list at once and comes back if that fails */
export async function setTaskDone(accountId: string, task: Task, done: boolean): Promise<void> {
  const before = useTasks.getState().accounts[accountId]?.tasks ?? []
  if (done) patch(accountId, { tasks: before.filter((t) => t.href !== task.href) })
  try {
    for (let attempt = 0; ; attempt++) {
      const got = await window.hubbub.calendarObject(accountId, { method: 'GET', href: task.href })
      if (got.status !== 200) throw new Error(`HTTP ${got.status}`)
      const res = await window.hubbub.calendarObject(accountId, {
        method: 'PUT',
        href: task.href,
        body: completeTaskIcs(got.body, done),
        etag: got.etag
      })
      if (res.status === 412 && attempt === 0) continue
      if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`)
      break
    }
  } catch (err) {
    patch(accountId, { tasks: before })
    showToast(`The task couldn’t be changed: ${errorText(err)}`, 'error')
  }
}

/** Changes a stored task, once more if it changed in between */
async function changeTask(accountId: string, task: Task, edit: (ics: string) => string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const got = await window.hubbub.calendarObject(accountId, { method: 'GET', href: task.href })
    if (got.status !== 200) throw new Error(`HTTP ${got.status}`)
    const res = await window.hubbub.calendarObject(accountId, {
      method: 'PUT',
      href: task.href,
      body: edit(got.body),
      etag: got.etag
    })
    if (res.status === 412 && attempt === 0) continue
    if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`)
    return
  }
}

/** Another due day for a task (local midnight), or none */
export async function setTaskDue(accountId: string, task: Task, dueDay: number | null): Promise<void> {
  try {
    await changeTask(accountId, task, (ics) => dueTaskIcs(ics, dueDay))
    void loadTasks(accountId)
  } catch (err) {
    showToast(`The task couldn’t be changed: ${errorText(err)}`, 'error')
  }
}

/** The task list "Follow up": found, or made when `make` (on first use) */
export async function followUpList(accountId: string, make: boolean): Promise<CalendarInfo | undefined> {
  if (!useTasks.getState().accounts[accountId]?.lists.length) await loadTasks(accountId)
  const find = (): CalendarInfo | undefined =>
    writableLists(useTasks.getState().accounts[accountId]).find((l) => /^follow[ -]?up$/i.test(l.name))
  if (find() || !make) return find()
  const href = await window.hubbub.makeTaskList(accountId, 'Follow up')
  await loadTasks(accountId)
  return find() ?? writableLists(useTasks.getState().accounts[accountId]).find((l) => l.href === href)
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
