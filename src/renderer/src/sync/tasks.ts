import { t } from '@renderer/i18n'
import { create } from 'zustand'
import type { ChatMessage } from '@shared/talk-types'
import { parseCalendarList, type CalendarInfo, type CalendarShare } from '@renderer/lib/caldav'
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
import { errorText, isConnectionError } from '@renderer/lib/connection'
import { refusedOrRetry, shouldRetry } from '@renderer/lib/replay-status'
import type { ReplayOutcome } from '@renderer/lib/offline-queue'
import { calendarListXml } from './calendar-offline'
import { deckBoardOfList, deckTask } from '@renderer/lib/deck'
import { isOn } from '@renderer/lib/features'
import { hasDeck, setDeckCardDone, showDeckCard } from './deck'
import {
  cacheGet,
  cachePut,
  nowOrLater,
  pendingChanges,
  pendingFor,
  queueChange,
  registerReplay,
  serverReachable,
  showingCached,
  type PendingChange
} from './offline'

// Your tasks from Nextcloud Tasks (to-dos in your task lists): for Tasks, Today and Follow up, and new
// tasks from messages and mail. They're the same tasks as in Nextcloud and on your phone. Each change is
// written with the ETag it was read with, so a change made elsewhere meanwhile is never overwritten.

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
  /** The list whose sharing shows beside its tasks (its path) */
  sharing?: string | null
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
  patch(accountId, { place, open: null, sharing: null })

/** Whether Deck shows in Hubbub for the server (else Deck's cards open in Tasks) */
const deckShown = (accountId: string): boolean =>
  isOn(usePrefs.getState().features, 'deck') && hasDeck(accountId)

/** Shows a task in Tasks: its list, with its details. A card from Deck shows in Deck. */
export function showTask(accountId: string, href: string): void {
  const task = [...tasksOf(accountId).tasks, ...tasksOf(accountId).done].find((t) => t.href === href)
  const card = task && deckTask(task)
  if (card && deckShown(accountId)) {
    showDeckCard(accountId, card.boardId, card.cardId)
    return
  }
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
export const openTask = (accountId: string, href: string | null): void =>
  patch(accountId, { open: href, ...(href ? { sharing: null } : {}) })

/** The lists new tasks go to without one chosen: the user's own writable ones */
export const writableLists = (a: AccountTasks | undefined): CalendarInfo[] =>
  (a?.lists ?? []).filter((l) => l.writable && !l.sharedBy && !l.subscription)

/** The lists tasks can be added to and moved into: the user's own, and those shared with them to edit */
export const editableLists = (a: AccountTasks | undefined): CalendarInfo[] =>
  (a?.lists ?? []).filter((l) => l.writable && !l.subscription)

/** Where a list comes from, in a few words: "Shared by Alice · view only", "Shared with 3 · public link" */
export function listOrigin(list: CalendarInfo): string {
  if (list.sharedBy)
    return [
      t('notices:tasks.origin.sharedBy', { name: list.sharedBy }),
      list.writable ? t('notices:tasks.origin.canEdit') : t('notices:tasks.origin.viewOnly'),
      ...(list.publicUrl ? [t('notices:tasks.origin.publicLink')] : [])
    ].join(' · ')
  const parts: string[] = []
  const n = list.shares?.length ?? 0
  if (n === 1) parts.push(t('notices:tasks.origin.sharedWith', { name: list.shares![0].name }))
  else if (n > 1) parts.push(t('notices:tasks.origin.sharedWithMany', { n }))
  if (list.publicUrl)
    parts.push(n ? t('notices:tasks.origin.publicLink') : t('notices:tasks.origin.publicLinkFirst'))
  if (!list.writable)
    parts.push(parts.length ? t('notices:tasks.origin.viewOnly') : t('notices:tasks.origin.viewOnlyFirst'))
  return parts.join(' · ')
}

/**
 * Whether a task's list is one the user may only view (shared with them to view); then a toast says so,
 * and nothing is changed. Nextcloud would refuse the change anyway.
 */
function viewOnly(accountId: string, listHref: string): boolean {
  const list = tasksOf(accountId).lists.find((l) => l.href === listHref)
  if (!list || list.writable) return false
  // A board in Deck: its cards are changed there
  if (deckBoardOfList(listHref) !== null) {
    showToast(t('deck:deck.tasks.changeInDeck', { name: list.name.replace(/^Deck: /, '') }), 'error')
    return true
  }
  showToast(
    list.sharedBy
      ? t('notices:tasks.viewOnlyShared', { name: list.name, owner: list.sharedBy })
      : t('notices:tasks.viewOnly', { name: list.name }),
    'error'
  )
  return true
}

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

/** What's kept on this computer of a server's tasks, to show offline */
interface KeptTasks {
  lists: CalendarInfo[]
  tasks: Task[]
  done: Task[]
}

/** Reads the task lists and their tasks again (with the finished ones while Tasks shows) */
export async function loadTasks(accountId: string): Promise<void> {
  const a = useApp.getState().accounts[accountId]
  if (!a) return
  // Offline: the tasks as kept on this computer, with the changes made since
  if (a.status !== 'online') {
    if (!tasksOf(accountId).lists.length) await showKeptTasks(accountId)
    return
  }
  const full = !!tasksOf(accountId).full
  patch(accountId, { loading: true })
  try {
    // Subscriptions (calendar links) can carry to-dos too, but nobody can tick them off
    const lists = parseCalendarList(await calendarListXml(accountId, 'tasks'), a.info.userId, 'VTODO').filter(
      (l) => !l.subscription
    )
    let reached = true
    const all = await Promise.all(
      lists.map((l) =>
        window.hubbub
          .calendarTasks(accountId, l.href, full)
          .then((xml) => parseTasks(xml, l.href, full))
          .catch((err: unknown) => {
            if (isConnectionError(err)) reached = false
            return []
          })
      )
    )
    if (!reached) {
      await showKeptTasks(accountId)
      return
    }
    const tasks = withPendingTasks(all.flat(), pendingTasks(accountId))
    patch(accountId, {
      lists,
      tasks: sortTasks(tasks.filter((t) => !t.done)),
      ...(full ? { done: tasks.filter((t) => t.done) } : {}),
      loading: false,
      error: undefined
    })
    keepTasks(accountId)
  } catch (err) {
    if (isConnectionError(err) && (await showKeptTasks(accountId))) return
    patch(accountId, { loading: false, error: errorText(err) })
  }
}

/** Shows the tasks kept on this computer; false when none are */
async function showKeptTasks(accountId: string): Promise<boolean> {
  const kept = await cacheGet<KeptTasks>(accountId, 'tasks', 'all')
  if (!kept) {
    patch(accountId, { loading: false })
    return false
  }
  const tasks = withPendingTasks([...kept.tasks, ...kept.done], pendingTasks(accountId))
  patch(accountId, {
    lists: kept.lists,
    tasks: sortTasks(tasks.filter((t) => !t.done)),
    done: tasks.filter((t) => t.done),
    loading: false,
    error: undefined
  })
  showingCached(accountId, 'tasks', true)
  return true
}

const keepTimers = new Map<string, ReturnType<typeof setTimeout>>()

/** Keeps the tasks as shown on this computer (a moment later: changes come in runs) */
function keepTasks(accountId: string): void {
  clearTimeout(keepTimers.get(accountId))
  keepTimers.set(
    accountId,
    setTimeout(() => {
      const a = tasksOf(accountId)
      if (!a.lists.length) return
      void cachePut(accountId, 'tasks', 'all', {
        lists: a.lists,
        tasks: a.tasks,
        done: a.done
      } satisfies KeptTasks)
    }, 1000)
  )
}

const pendingTasks = (accountId: string): PendingChange[] =>
  pendingChanges(accountId).filter((c) => c.kind.startsWith('task.'))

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
  keepTasks(accountId)
}

/** Raised when the task changed elsewhere since it was read */
class Changed extends Error {}

/**
 * Writes a change to a task with the ETag it was read with. When it changed elsewhere in the meantime:
 * a small change of its own (`again`: ticking off, a due day, its place) is made once more on the task as
 * it is now; anything else is not, and the tasks are read again. Offline, the change shows at once and
 * is sent when the connection is back.
 */
async function writeTask(accountId: string, task: Task, edit: TaskEdit): Promise<Task> {
  if (task.ics && (!serverReachable(accountId) || pendingFor(accountId, `task:${task.href}`).length))
    return writeLater(accountId, task, edit)
  try {
    return await putTask(accountId, task, [edit], task.ics, task.etag ?? null)
  } catch (err) {
    if (!isConnectionError(err) || !task.ics) throw err
    return writeLater(accountId, task, edit)
  }
}

/** Puts a task with its edits; once more on the task as it is now when they're all small ones */
async function putTask(
  accountId: string,
  task: Task,
  edits: TaskEdit[],
  ics: string | undefined,
  etag: string | null,
  body?: string
): Promise<Task> {
  const again = edits.every((e) => e.kind !== 'change')
  for (let attempt = 0; ; attempt++) {
    if (!ics || (!etag && !body)) {
      const got = await window.hubbub.calendarObject(accountId, { method: 'GET', href: task.href })
      if (got.status === 404) throw new Gone()
      if (got.status !== 200) throw new Error(`HTTP ${got.status}`)
      ics = got.body
      etag = got.etag
      body = undefined
    }
    const next = body ?? edits.reduce(applyEdit, ics)
    const res = await window.hubbub.calendarObject(accountId, {
      method: 'PUT',
      href: task.href,
      body: next,
      etag
    })
    if (res.status === 412 && again && attempt === 0) {
      ics = undefined
      continue
    }
    if (res.status === 412) throw new Changed()
    if (res.status === 404) throw new Gone()
    if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`)
    const written = taskFromIcs(next, task.href, task.listHref, res.etag ?? undefined) ?? task
    // Without an ETag back, the next change reads it first
    if (!res.etag) delete written.etag
    replaceTask(accountId, task.href, written)
    return written
  }
}

/** A change to a task, by what it is (so it can be made again on the task as it is now) */
type TaskEdit =
  | { kind: 'done'; done: boolean }
  | { kind: 'due'; day: number | null }
  | { kind: 'order'; order: number }
  | { kind: 'change'; change: TaskChange }

function applyEdit(ics: string, e: TaskEdit): string {
  if (e.kind === 'done') return completeTaskIcs(ics, e.done)
  if (e.kind === 'due') return dueTaskIcs(ics, e.day)
  if (e.kind === 'order') return editTaskIcs(ics, { sortOrder: e.order })
  return editTaskIcs(ics, e.change)
}

interface TaskPut {
  href: string
  listHref: string
  /** The task as changed offline */
  body: string
  edits: TaskEdit[]
}

/** The change shown now, and kept to send when the connection is back */
async function writeLater(accountId: string, task: Task, edit: TaskEdit): Promise<Task> {
  const body = applyEdit(task.ics ?? '', edit)
  // Its version stays the one read from the server, which the change is sent to
  const next = taskFromIcs(body, task.href, task.listHref, task.etag) ?? task
  replaceTask(accountId, task.href, next)
  await queueChange(
    accountId,
    {
      target: `task:${task.href}`,
      kind: 'task.put',
      op: 'update',
      label: t('notices:tasks.labelChanged', { title: next.title }),
      base: task.etag ?? null,
      data: { href: task.href, listHref: task.listHref, body, edits: [edit] } satisfies TaskPut
    },
    (earlier, later) => {
      const e = earlier as TaskPut
      const l = later as TaskPut
      return { ...e, body: l.body, edits: [...e.edits, ...l.edits] }
    }
  )
  return next
}

/** Raised when the task was deleted elsewhere */
class Gone extends Error {}

/** Sends a task change made offline */
async function replayTask(accountId: string, c: PendingChange): Promise<ReplayOutcome> {
  try {
    if (c.kind === 'task.put') {
      const data = c.data as TaskPut
      const known = [...tasksOf(accountId).tasks, ...tasksOf(accountId).done].find(
        (t) => t.href === data.href
      )
      const task = known ?? taskFromIcs(data.body, data.href, data.listHref)
      if (!task) return { failed: t('notices:tasks.readFailed') }
      if (c.op === 'create') {
        const res = await window.hubbub.calendarObject(accountId, {
          method: 'PUT',
          href: data.href,
          body: data.body,
          etag: null
        })
        // There already: sent before. Changes made to it offline since then are made on it as it is now
        if (res.status === 412) {
          if (!data.edits?.length) return 'done'
          await putTask(accountId, task, data.edits, undefined, null)
        } else {
          // Not taken for now (busy, maintenance): kept and tried again; refused: dropped
          const refused = refusedOrRetry(res.status, undefined, res.retryAfter?.toString())
          if (refused) return refused
          const made = taskFromIcs(data.body, data.href, data.listHref, res.etag ?? undefined)
          if (made) replaceTask(accountId, data.href, made)
        }
      } else if (c.base) await putTask(accountId, task, data.edits, data.body, c.base, data.body)
      // Without the version it was read at: made again on the task as it is now
      else await putTask(accountId, task, data.edits, undefined, null)
    } else if (c.kind === 'task.delete') {
      const href = (c.data as { href: string }).href
      const res = await window.hubbub.calendarObject(accountId, {
        method: 'DELETE',
        href,
        etag: c.base ?? null
      })
      if (res.status === 404) return 'gone'
      if (res.status === 412) return { conflict: t('notices:tasks.changedNotDeleted') }
      const refused = refusedOrRetry(res.status, undefined, res.retryAfter?.toString())
      if (refused) return refused
    } else return { failed: t('notices:events.cantSend') }
  } catch (err) {
    if (shouldRetry(err)) throw err
    if (err instanceof Changed) return { conflict: t('notices:events.changedWhileOffline') }
    if (err instanceof Gone) return { conflict: t('notices:events.deletedElsewhere') }
    return { failed: errorText(err) }
  }
  clearTimeout(reloadTimer)
  reloadTimer = setTimeout(() => void loadTasks(accountId), 1500)
  return 'done'
}

let reloadTimer: ReturnType<typeof setTimeout> | undefined

registerReplay('task', replayTask)

/** The tasks as the changes waiting make them (they're sent when the connection is back) */
function withPendingTasks(tasks: Task[], pending: PendingChange[]): Task[] {
  let list = tasks
  for (const c of pending) {
    const data = c.data as TaskPut
    if (c.kind === 'task.put') {
      const t = taskFromIcs(data.body, data.href, data.listHref, c.base ?? undefined)
      if (t) list = [...list.filter((x) => x.href !== data.href), t]
    } else if (c.kind === 'task.delete') list = list.filter((x) => x.href !== data.href)
  }
  return list
}

/** Says why a change didn't go through, and reads the tasks again when they changed elsewhere */
function failed(accountId: string, err: unknown): void {
  if (err instanceof Gone) {
    showToast(t('notices:tasks.deletedElsewhere'), 'error')
    void loadTasks(accountId)
  } else if (err instanceof Changed) {
    showToast(t('notices:tasks.changedElsewhere'), 'error')
    void loadTasks(accountId)
  } else showToast(t('notices:tasks.changeFailed', { error: errorText(err) }), 'error')
}

// Lists

/** A new task list, in a color; its path */
export async function createList(accountId: string, name: string, color?: string): Promise<string | null> {
  try {
    const href = await window.hubbub.makeTaskList(accountId, name.trim() || 'Tasks', color)
    await loadTasks(accountId)
    return href
  } catch (err) {
    showToast(t('notices:tasks.listMakeFailed', { error: errorText(err) }), 'error')
    return null
  }
}

export async function renameList(accountId: string, list: CalendarInfo, name: string): Promise<boolean> {
  try {
    await window.hubbub.renameCalendar(accountId, list.href, name)
    await loadTasks(accountId)
    return true
  } catch (err) {
    showToast(t('notices:tasks.listRenameFailed', { error: errorText(err) }), 'error')
    return false
  }
}

export async function recolorList(accountId: string, list: CalendarInfo, color: string): Promise<void> {
  try {
    await window.hubbub.setCalendarColor(accountId, list.href, color)
    await loadTasks(accountId)
  } catch (err) {
    showToast(t('notices:calendar.colorFailed', { error: errorText(err) }), 'error')
  }
}

/** Asks, then deletes a list with its tasks. A calendar that also holds events isn't deleted here. */
export function deleteList(accountId: string, list: CalendarInfo, holdsEvents: boolean): void {
  if (holdsEvents) {
    showToast(t('notices:tasks.holdsEvents', { name: list.name }), 'error')
    return
  }
  const n = tasksOf(accountId).tasks.filter((t) => t.listHref === list.href).length
  setApp({
    modal: {
      type: 'confirm',
      title: t('notices:tasks.deleteListTitle', { name: list.name }),
      body: n ? t('notices:tasks.deleteListBodyOpen', { count: n }) : t('notices:tasks.deleteListBody'),
      confirmLabel: t('notices:tasks.deleteList'),
      danger: true,
      onConfirm: async () => {
        try {
          await window.hubbub.deleteCalendar(accountId, list.href)
          const place = tasksOf(accountId).place
          if (place?.kind === 'list' && place.href === list.href)
            showTasksPlace(accountId, { kind: 'view', view: 'all' })
          await loadTasks(accountId)
        } catch (err) {
          showToast(t('notices:tasks.listDeleteFailed', { error: errorText(err) }), 'error')
        }
      }
    }
  })
}

// Sharing

/** Shows who a list is shared with, beside its tasks (null: no longer) */
export const showListSharing = (accountId: string, href: string | null): void =>
  patch(accountId, { sharing: href, ...(href ? { open: null } : {}) })

/** Makes a change to a list's sharing in Nextcloud, then reads the lists again; whether it was made */
async function changeSharing(accountId: string, what: string, change: () => Promise<void>): Promise<boolean> {
  if (!serverReachable(accountId)) {
    showToast(t('notices:tasks.offlineSharing'), 'error')
    return false
  }
  try {
    await change()
    await loadTasks(accountId)
    return true
  } catch (err) {
    showToast(t('notices:tasks.sharingFailed', { what, error: errorText(err) }), 'error')
    await loadTasks(accountId)
    return false
  }
}

/** Shares a list with a person, group or team (by their principal), to view only as Nextcloud does */
export const shareList = (
  accountId: string,
  list: CalendarInfo,
  principal: string,
  name: string
): Promise<boolean> =>
  changeSharing(accountId, t('notices:tasks.shareFailed', { name: list.name, person: name }), () =>
    window.hubbub.shareCalendar(accountId, list.href, { set: [{ principal, readOnly: true }] })
  )

/** Lets someone a list is shared with edit it, or only view it */
export const setShareAccess = (
  accountId: string,
  list: CalendarInfo,
  share: CalendarShare,
  readOnly: boolean
): Promise<boolean> =>
  changeSharing(accountId, t('notices:tasks.accessFailed'), () =>
    window.hubbub.shareCalendar(accountId, list.href, { set: [{ principal: share.principal, readOnly }] })
  )

/**
 * Publishes a list by a link anyone can read it with (not change it), or stops that; the link is the one
 * to subscribe to in a calendar or tasks app (its tasks as an .ics)
 */
export const publishList = (accountId: string, list: CalendarInfo, publish: boolean): Promise<boolean> =>
  changeSharing(accountId, publish ? t('notices:tasks.linkFailed') : t('notices:tasks.unlinkFailed'), () =>
    window.hubbub.publishCalendar(accountId, list.href, publish)
  )

/** The link to subscribe to a published list with */
export const subscriptionLink = (list: CalendarInfo): string | undefined =>
  list.publicUrl ? `${list.publicUrl.replace(/\/+$/, '')}?export` : undefined

/**
 * Asks, then leaves a list shared with you: it's no longer in your lists, here, in Nextcloud and on your
 * devices (shared through a group or team too: then for you alone). Its owner can share it again.
 */
export function leaveList(accountId: string, list: CalendarInfo): void {
  if (!list.sharedBy) return
  setApp({
    modal: {
      type: 'confirm',
      title: t('notices:tasks.leaveListTitle', { name: list.name }),
      body: t('notices:tasks.leaveListBody', { owner: list.sharedBy }),
      confirmLabel: t('notices:tasks.leaveList'),
      danger: true,
      onConfirm: async () => {
        // Nextcloud ends the share for the person deleting a calendar shared with them
        const left = await changeSharing(accountId, t('notices:tasks.leaveFailed'), () =>
          window.hubbub.deleteCalendar(accountId, list.href)
        )
        const a = tasksOf(accountId)
        if (left && (a.sharing === list.href || (a.place?.kind === 'list' && a.place.href === list.href)))
          showTasksPlace(accountId, { kind: 'view', view: 'all' })
      }
    }
  })
}

/** Stops sharing a list with someone */
export const unshareList = (accountId: string, list: CalendarInfo, share: CalendarShare): Promise<boolean> =>
  changeSharing(accountId, t('notices:tasks.unshareFailed', { name: share.name }), () =>
    window.hubbub.shareCalendar(accountId, list.href, { remove: [share.principal] })
  )

// Tasks

/** A new task in a list (else the usual one, made when there's none); the task, or null */
export async function createTask(
  accountId: string,
  draft: TaskDraft,
  listHref?: string
): Promise<Task | null> {
  if (!tasksOf(accountId).lists.length) await loadTasks(accountId)
  if (listHref && viewOnly(accountId, listHref)) return null
  let list = listHref
    ? editableLists(tasksOf(accountId)).find((l) => l.href === listHref)
    : defaultList(accountId)
  try {
    // No list yet: one called Tasks, as Nextcloud Tasks makes on first use
    if (!list) {
      const href = await window.hubbub.makeTaskList(accountId, 'Tasks')
      await loadTasks(accountId)
      list = writableLists(tasksOf(accountId)).find((l) => l.href === href)
      if (!list) throw new Error(t('notices:tasks.defaultListFailed'))
    }
    const uid = newUid()
    const href = `${list.href.replace(/\/?$/, '/')}${uid}.ics`
    const body = newTaskIcs(draft, uid)
    if (serverReachable(accountId)) {
      try {
        const res = await window.hubbub.calendarObject(accountId, { method: 'PUT', href, body, etag: null })
        if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`)
        const task = taskFromIcs(body, href, list.href, res.etag ?? undefined)
        if (task) replaceTask(accountId, href, task)
        return task
      } catch (err) {
        if (!isConnectionError(err)) throw err
      }
    }
    // Offline: shown now, made in Nextcloud when the connection is back
    const task = taskFromIcs(body, href, list.href)
    if (!task) return null
    replaceTask(accountId, href, task)
    await queueChange(accountId, {
      target: `task:${href}`,
      kind: 'task.put',
      op: 'create',
      label: t('notices:tasks.labelAdded', { title: task.title }),
      data: { href, listHref: list.href, body, edits: [] } satisfies TaskPut
    })
    return task
  } catch (err) {
    showToast(t('notices:tasks.addFailed', { error: errorText(err) }), 'error')
    return null
  }
}

/** A new task (from Today, a message, a mail), with a word that it was added */
export async function addTask(accountId: string, draft: TaskDraft, listHref?: string): Promise<boolean> {
  const task = await createTask(accountId, draft, listHref)
  if (!task) return false
  const list = tasksOf(accountId).lists.find((l) => l.href === task.listHref)
  showToast(t('notices:tasks.addedTo', { name: list?.name ?? t('common:apps.tasks') }))
  return true
}

/** Changes a task (its title, notes, dates, priority, tags, …) */
export async function saveTask(accountId: string, task: Task, change: TaskChange): Promise<boolean> {
  if (viewOnly(accountId, task.listHref)) return false
  try {
    await writeTask(accountId, task, { kind: 'change', change })
    return true
  } catch (err) {
    failed(accountId, err)
    return false
  }
}

/** Ticks a task off (with its open subtasks, as Nextcloud Tasks does) or opens it again (and the task
 *  it is a subtask of) */
export async function setTaskDone(accountId: string, task: Task, done: boolean): Promise<void> {
  // A card from Deck: marked done through Deck, then read again here
  const card = deckTask(task)
  if (card) {
    if (await setDeckCardDone(accountId, card.boardId, card.stackId, card.cardId, done))
      await loadTasks(accountId)
    return
  }
  if (viewOnly(accountId, task.listHref)) return
  const a = tasksOf(accountId)
  const all = [...a.tasks, ...a.done]
  const also = done
    ? subtasksOf(task, all).filter((t) => !t.done)
    : all.filter((t) => t.done && t.listHref === task.listHref && t.uid === task.parentUid)
  // Out of the open list at once (back if it fails)
  if (done) patch(accountId, { tasks: a.tasks.filter((t) => t.href !== task.href) })
  try {
    for (const t of [task, ...also]) await writeTask(accountId, t, { kind: 'done', done })
  } catch (err) {
    failed(accountId, err)
    void loadTasks(accountId)
  }
}

/** Another due day for a task (local midnight), or none */
export async function setTaskDue(accountId: string, task: Task, dueDay: number | null): Promise<void> {
  if (viewOnly(accountId, task.listHref)) return
  try {
    await writeTask(accountId, task, { kind: 'due', day: dueDay })
  } catch (err) {
    failed(accountId, err)
  }
}

/** Asks, then deletes a task with its subtasks */
export function deleteTask(accountId: string, task: Task): void {
  if (viewOnly(accountId, task.listHref)) return
  const a = tasksOf(accountId)
  const subs = subtasksOf(task, [...a.tasks, ...a.done])
  setApp({
    modal: {
      type: 'confirm',
      title: t('notices:tasks.deleteTaskTitle', { title: task.title }),
      body: subs.length
        ? t('notices:tasks.deleteTaskBodySubtasks', { count: subs.length })
        : t('notices:tasks.deleteTaskBody'),
      confirmLabel: t('common:actions.delete'),
      danger: true,
      onConfirm: async () => {
        try {
          for (const one of [...subs.reverse(), task]) {
            const later = await nowOrLater(
              accountId,
              serverReachable(accountId),
              async () => {
                const res = await window.hubbub.calendarObject(accountId, {
                  method: 'DELETE',
                  href: one.href,
                  etag: one.etag ?? null
                })
                if (res.status === 412) throw new Changed()
                if (res.status !== 404 && (res.status < 200 || res.status >= 300))
                  throw new Error(`HTTP ${res.status}`)
              },
              {
                target: `task:${one.href}`,
                kind: 'task.delete',
                op: 'delete',
                label: t('notices:tasks.labelDeleted', { title: one.title }),
                base: one.etag ?? null,
                data: { href: one.href }
              }
            )
            replaceTask(accountId, one.href, null)
            if (later && one === task) showToast(t('notices:tasks.deletedOffline'))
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
  if (viewOnly(accountId, task.listHref) || viewOnly(accountId, listHref)) return
  if (!serverReachable(accountId)) {
    showToast(t('notices:tasks.offlineMove'), 'error')
    return
  }
  const a = tasksOf(accountId)
  const list = a.lists.find((l) => l.href === listHref)
  try {
    // A subtask moved alone leaves its parent behind: it stands on its own there
    if (task.parentUid) await writeTask(accountId, task, { kind: 'change', change: { parentUid: null } })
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
    showToast(list ? t('notices:events.movedTo', { name: list.name }) : t('notices:tasks.movedToList'))
  } catch (err) {
    failed(accountId, err)
  }
  await loadTasks(accountId)
}

/** Puts a task between two others in the order by hand (as Nextcloud Tasks keeps it) */
export async function placeTask(accountId: string, task: Task, before?: Task, after?: Task): Promise<void> {
  if (viewOnly(accountId, task.listHref)) return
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
    await writeTask(accountId, task, { kind: 'order', order })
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
  const first = text.split('\n').find((l) => l.trim()) ?? t('notices:followup.message')
  const title = first.length > 80 ? `${first.slice(0, 77)}…` : first
  const room = useApp.getState().accounts[accountId]?.rooms[token]?.displayName
  return addTask(accountId, {
    title,
    description: `${room ? t('notices:followup.saidIn', { name: msg.actorDisplayName, room }) : t('notices:followup.said', { name: msg.actorDisplayName })}\n${text}`,
    url: messageLink(accountId, token, msg.id)
  })
}
