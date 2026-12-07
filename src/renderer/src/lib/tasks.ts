import ICAL from 'ical.js'
import { cleanEtag } from '@shared/etag'
import { decode, element, text } from './calendars'
import type { CalendarEvent } from './caldav'
import { t } from '@renderer/i18n'

// To-dos (VTODO), as Nextcloud Tasks keeps them: in calendars that hold tasks ("task lists", also a
// calendar for events and tasks both), synced with phones and other apps over CalDAV like events.
// Subtasks name their parent (RELATED-TO), tags are CATEGORIES, and the order chosen by hand is
// X-APPLE-SORT-ORDER, as Nextcloud Tasks and Apple Reminders write them.

export interface Task {
  /** Path of the task's .ics */
  href: string
  listHref: string
  uid: string
  title: string
  description?: string
  /** Milliseconds; for a day without a time, local midnight */
  due?: number
  dueAllDay?: boolean
  start?: number
  startAllDay?: boolean
  /** 1 (high) … 9 (low), 0 none */
  priority: number
  /** A link to what the task is about (a Talk message) */
  url?: string
  /** 0 … 100 */
  percent?: number
  /** Finished (or cancelled) */
  done?: boolean
  completedAt?: number
  /** Tags */
  categories?: string[]
  /** The task it is a subtask of (its UID) */
  parentUid?: string
  /** Its place in the order chosen by hand (lower first) */
  sortOrder?: number
  created?: number
  /** What the server has, to change it with (If-Match) */
  etag?: string
  /** The .ics as read, changed in place to keep what Hubbub doesn't know (alarms, other apps' fields) */
  ics?: string
}

const time = (v: unknown): ICAL.Time | null => (v instanceof ICAL.Time ? v : null)

/** The tasks in a calendar-query REPORT response; finished and cancelled ones only with `withDone` */
export function parseTasks(xml: string, listHref: string, withDone = false): Task[] {
  const tasks: Task[] = []
  for (const response of element('response', xml)) {
    const href = decode(text('href', response))
    const data = decode(text('calendar-data', response).replace(/^<!\[CDATA\[|\]\]>$/g, ''))
    const etag = cleanEtag(decode(text('getetag', response))) ?? undefined
    const task = taskFromIcs(data, href, listHref, etag)
    if (task && (withDone || !task.done)) tasks.push(task)
  }
  return tasks
}

/** A task from its .ics; null when it isn't one */
export function taskFromIcs(data: string, href: string, listHref: string, etag?: string): Task | null {
  if (!data.includes('BEGIN:VCALENDAR')) return null
  let calendar: ICAL.Component
  try {
    calendar = new ICAL.Component(ICAL.parse(data))
  } catch {
    return null
  }
  const todo = calendar.getFirstSubcomponent('vtodo')
  if (!todo) return null
  const status = String(todo.getFirstPropertyValue('status') ?? '').toUpperCase()
  const done = status === 'COMPLETED' || status === 'CANCELLED' || todo.hasProperty('completed')
  const due = time(todo.getFirstPropertyValue('due'))
  const start = time(todo.getFirstPropertyValue('dtstart'))
  const completed = time(todo.getFirstPropertyValue('completed'))
  const created = time(todo.getFirstPropertyValue('created'))
  const url = todo.getFirstPropertyValue('url')
  const parent = todo
    .getAllProperties('related-to')
    .find((p) => String(p.getParameter('reltype') ?? 'PARENT').toUpperCase() === 'PARENT')
  const sort = todo.getFirstPropertyValue('x-apple-sort-order')
  return {
    href,
    listHref,
    uid: String(todo.getFirstPropertyValue('uid') ?? href),
    title: String(todo.getFirstPropertyValue('summary') ?? '').trim() || t('tasks:untitled'),
    description: (todo.getFirstPropertyValue('description') as string | null) || undefined,
    due: due ? due.toJSDate().getTime() : undefined,
    dueAllDay: due ? due.isDate : undefined,
    start: start ? start.toJSDate().getTime() : undefined,
    startAllDay: start ? start.isDate : undefined,
    priority: Number(todo.getFirstPropertyValue('priority') ?? 0) || 0,
    url: typeof url === 'string' && url ? url : undefined,
    percent: done ? 100 : Number(todo.getFirstPropertyValue('percent-complete') ?? 0) || 0,
    done,
    completedAt: completed ? completed.toJSDate().getTime() : undefined,
    categories: todo
      .getAllProperties('categories')
      .flatMap((p) => p.getValues().map(String))
      .map((c) => c.trim())
      .filter(Boolean),
    parentUid: parent ? String(parent.getFirstValue() ?? '') || undefined : undefined,
    sortOrder: sort !== null && sort !== undefined && sort !== '' ? Number(sort) : undefined,
    created: created ? created.toJSDate().getTime() : undefined,
    ...(etag ? { etag } : {}),
    ics: data
  }
}

/** Overdue first, then by due date (undated last), then by priority */
export function sortTasks(tasks: Task[]): Task[] {
  const prio = (t: Task): number => (t.priority > 0 ? t.priority : 10)
  return [...tasks].sort(
    (a, b) => (a.due ?? Infinity) - (b.due ?? Infinity) || prio(a) - prio(b) || a.title.localeCompare(b.title)
  )
}

export type TaskSort = 'due' | 'priority' | 'manual'

/** A task's place in the order by hand: its own, else (as Nextcloud Tasks counts) the seconds from
 *  2001 to when it was made */
export const manualOrder = (t: Task): number =>
  t.sortOrder ?? Math.round((t.created ?? 0) / 1000) - 978_307_200

/** Tasks in the order chosen: by due date, by priority, or by hand (as Nextcloud Tasks keeps it) */
export function sortTasksBy(tasks: Task[], by: TaskSort): Task[] {
  const prio = (t: Task): number => (t.priority > 0 ? t.priority : 10)
  if (by === 'due') return sortTasks(tasks)
  if (by === 'priority')
    return [...tasks].sort(
      (a, b) =>
        prio(a) - prio(b) || (a.due ?? Infinity) - (b.due ?? Infinity) || a.title.localeCompare(b.title)
    )
  return [...tasks].sort((a, b) => manualOrder(a) - manualOrder(b) || a.title.localeCompare(b.title))
}

/** Priority as Nextcloud Tasks shows it: 1–4 high, 5 medium, 6–9 low */
export function priorityLevel(priority: number): 'high' | 'medium' | 'low' | null {
  if (priority >= 1 && priority <= 4) return 'high'
  if (priority === 5) return 'medium'
  if (priority >= 6 && priority <= 9) return 'low'
  return null
}

export const PRIORITY: Record<'high' | 'medium' | 'low', number> = { high: 1, medium: 5, low: 9 }

export type TaskView = 'all' | 'today' | 'upcoming' | 'important' | 'completed'

const dayStart = (at: number): number => new Date(at).setHours(0, 0, 0, 0)

/** Whether a task shows in one of the views: All (open), Today (due or starting today, and overdue),
 *  Upcoming (due or starting later), Important (high priority), Completed */
export function inView(t: Task, view: TaskView, now: number): boolean {
  if (view === 'completed') return !!t.done
  if (t.done) return false
  const tomorrow = dayStart(now) + 86_400_000
  switch (view) {
    case 'today':
      return (
        (t.due !== undefined && t.due < tomorrow) ||
        (t.start !== undefined && dayStart(t.start) === dayStart(now))
      )
    case 'upcoming':
      return (t.due !== undefined && t.due >= tomorrow) || (t.start !== undefined && t.start >= tomorrow)
    case 'important':
      return priorityLevel(t.priority) === 'high'
    default:
      return true
  }
}

/** Whether it's past its due time (a day without a time: once the day is over) */
export function overdue(t: Task, now: number): boolean {
  if (t.done || t.due === undefined) return false
  return t.dueAllDay ? t.due < dayStart(now) : t.due < now
}

export interface TaskNode {
  task: Task
  children: TaskNode[]
}

/** Tasks with their subtasks under them; a subtask whose parent isn't among them stands on its own */
export function taskTree(tasks: Task[]): TaskNode[] {
  const byUid = new Map(tasks.map((t) => [`${t.listHref}#${t.uid}`, { task: t, children: [] as TaskNode[] }]))
  const roots: TaskNode[] = []
  for (const t of tasks) {
    const node = byUid.get(`${t.listHref}#${t.uid}`)!
    const parent = t.parentUid ? byUid.get(`${t.listHref}#${t.parentUid}`) : undefined
    if (parent && parent !== node) parent.children.push(node)
    else roots.push(node)
  }
  return roots
}

/** The subtasks of a task, and theirs, in the same list */
export function subtasksOf(task: Task, all: Task[]): Task[] {
  const out: Task[] = []
  const walk = (uid: string): void => {
    for (const t of all) {
      if (t.listHref === task.listHref && t.parentUid === uid && !out.includes(t)) {
        out.push(t)
        walk(t.uid)
      }
    }
  }
  walk(task.uid)
  return out
}

const utcNow = (): ICAL.Time => ICAL.Time.fromJSDate(new Date(), true)

/** A day (local midnight) as a date, or a moment as a time in UTC */
function icalTime(at: number, allDay: boolean): ICAL.Time {
  if (!allDay) return ICAL.Time.fromJSDate(new Date(at), true)
  const d = new Date(at)
  return ICAL.Time.fromData({
    year: d.getFullYear(),
    month: d.getMonth() + 1,
    day: d.getDate(),
    isDate: true
  })
}

export interface TaskDraft {
  title: string
  description?: string
  /** A day (local midnight) the task is due */
  dueDay?: number
  /** A due time, or day with `dueAllDay` (instead of dueDay) */
  due?: number
  dueAllDay?: boolean
  start?: number
  startAllDay?: boolean
  priority?: number
  categories?: string[]
  /** The task it is a subtask of (its UID) */
  parentUid?: string
  sortOrder?: number
  url?: string
}

/** A new task as an .ics */
export function newTaskIcs(draft: TaskDraft, uid: string): string {
  const calendar = new ICAL.Component('vcalendar')
  calendar.addPropertyWithValue('prodid', '-//Hubbub//Hubbub Tasks//EN')
  calendar.addPropertyWithValue('version', '2.0')
  const todo = new ICAL.Component('vtodo')
  todo.addPropertyWithValue('uid', uid)
  todo.addPropertyWithValue('created', utcNow())
  todo.addPropertyWithValue('dtstamp', utcNow())
  todo.addPropertyWithValue('last-modified', utcNow())
  todo.addPropertyWithValue('summary', draft.title)
  todo.addPropertyWithValue('status', 'NEEDS-ACTION')
  calendar.addSubcomponent(todo)
  const ics = calendar.toString()
  const due =
    draft.due !== undefined
      ? { at: draft.due, allDay: !!draft.dueAllDay }
      : draft.dueDay !== undefined
        ? { at: draft.dueDay, allDay: true }
        : undefined
  return editTaskIcs(ics, {
    ...(draft.description ? { description: draft.description } : {}),
    ...(draft.url ? { url: draft.url } : {}),
    ...(due ? { due } : {}),
    ...(draft.start !== undefined ? { start: { at: draft.start, allDay: !!draft.startAllDay } } : {}),
    ...(draft.priority ? { priority: draft.priority } : {}),
    ...(draft.categories?.length ? { categories: draft.categories } : {}),
    ...(draft.parentUid ? { parentUid: draft.parentUid } : {}),
    ...(draft.sortOrder !== undefined ? { sortOrder: draft.sortOrder } : {}),
    touch: false
  })
}

/** A change to a task; null takes a field away */
export interface TaskChange {
  title?: string
  description?: string | null
  url?: string | null
  due?: { at: number; allDay: boolean } | null
  start?: { at: number; allDay: boolean } | null
  priority?: number
  percent?: number
  categories?: string[]
  parentUid?: string | null
  sortOrder?: number | null
  /** Marks it modified now (default) */
  touch?: boolean
}

/** Changes a stored task, keeping everything else in it as it is */
export function editTaskIcs(ics: string, change: TaskChange): string {
  const calendar = new ICAL.Component(ICAL.parse(ics))
  const todo = calendar.getFirstSubcomponent('vtodo')
  if (!todo) throw new Error('This is not a task')
  const replace = (name: string, value: unknown): void => {
    todo.removeAllProperties(name)
    if (value !== null && value !== undefined && value !== '')
      todo.addPropertyWithValue(name, value as string)
  }
  if (change.title !== undefined) replace('summary', change.title.trim() || t('tasks:untitled'))
  if (change.description !== undefined) replace('description', change.description)
  if (change.url !== undefined) replace('url', change.url)
  if (change.due !== undefined) replace('due', change.due && icalTime(change.due.at, change.due.allDay))
  if (change.start !== undefined)
    replace('dtstart', change.start && icalTime(change.start.at, change.start.allDay))
  if (change.priority !== undefined) replace('priority', change.priority > 0 ? change.priority : null)
  if (change.percent !== undefined) {
    const p = Math.max(0, Math.min(100, Math.round(change.percent)))
    replace('percent-complete', p > 0 ? p : null)
    // Under way, or back to not started (finishing is completeTaskIcs)
    const status = String(todo.getFirstPropertyValue('status') ?? '').toUpperCase()
    if (status !== 'COMPLETED' && status !== 'CANCELLED')
      replace('status', p > 0 ? 'IN-PROCESS' : 'NEEDS-ACTION')
  }
  if (change.categories !== undefined) {
    todo.removeAllProperties('categories')
    const tags = [...new Set(change.categories.map((c) => c.trim()).filter(Boolean))]
    if (tags.length) {
      const prop = new ICAL.Property('categories', todo)
      prop.setValues(tags)
      todo.addProperty(prop)
    }
  }
  if (change.parentUid !== undefined) {
    for (const p of todo.getAllProperties('related-to'))
      if (String(p.getParameter('reltype') ?? 'PARENT').toUpperCase() === 'PARENT') todo.removeProperty(p)
    if (change.parentUid) todo.addPropertyWithValue('related-to', change.parentUid)
  }
  // Start and due are both days or both times (CalDAV servers refuse a task with one of each): the start
  // follows the due date, unless only the start changed
  const start = time(todo.getFirstPropertyValue('dtstart'))
  const due = time(todo.getFirstPropertyValue('due'))
  if (start && due && start.isDate !== due.isDate) {
    const [keep, follow, name] = change.due === undefined ? [start, due, 'due'] : [due, start, 'dtstart']
    const at = follow.isDate
      ? new Date(follow.year, follow.month - 1, follow.day).getTime()
      : follow.toJSDate().getTime()
    replace(name, icalTime(at, keep.isDate))
  }
  if (change.sortOrder !== undefined)
    replace('x-apple-sort-order', change.sortOrder === null ? null : String(Math.round(change.sortOrder)))
  if (change.touch !== false) {
    todo.updatePropertyWithValue('last-modified', utcNow())
    todo.updatePropertyWithValue('dtstamp', utcNow())
  }
  return calendar.toString()
}

/** Marks a stored task done (or open again), as Nextcloud Tasks does */
export function completeTaskIcs(ics: string, done: boolean): string {
  const calendar = new ICAL.Component(ICAL.parse(ics))
  const todo = calendar.getFirstSubcomponent('vtodo')
  if (!todo) throw new Error('This is not a task')
  for (const name of ['status', 'completed', 'percent-complete']) todo.removeAllProperties(name)
  if (done) {
    todo.addPropertyWithValue('status', 'COMPLETED')
    todo.addPropertyWithValue('completed', utcNow())
    todo.addPropertyWithValue('percent-complete', 100)
  } else {
    todo.addPropertyWithValue('status', 'NEEDS-ACTION')
  }
  todo.updatePropertyWithValue('last-modified', utcNow())
  todo.updatePropertyWithValue('dtstamp', utcNow())
  return calendar.toString()
}

/** Gives a stored task another due day (local midnight), or none */
export function dueTaskIcs(ics: string, dueDay: number | null): string {
  return editTaskIcs(ics, { due: dueDay === null ? null : { at: dueDay, allDay: true } })
}

// The words for days, in English and in Swedish, whichever language Hubbub speaks: Sunday first, as getDay()
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const WEEKDAYS_SV = ['söndag', 'måndag', 'tisdag', 'onsdag', 'torsdag', 'fredag', 'lördag']

/**
 * A task typed in one line: "Call Erik tomorrow !" — today, tomorrow, a weekday (the next one), "next
 * week" (its Monday) or "in 3 days" make it due that day, "!" makes it important, and #words are tags.
 * The Swedish words work too: idag, imorgon (i morgon, imorn), måndag, nästa vecka, om 3 dagar.
 */
export function parseQuickAdd(input: string, now: number): TaskDraft {
  let text = ` ${input.trim()} `
  const draft: TaskDraft = { title: '' }
  const today = dayStart(now)
  const day = (n: number): number => new Date(today).setDate(new Date(today).getDate() + n)
  const take = (re: RegExp, fn: (m: RegExpExecArray) => number | undefined): void => {
    const m = re.exec(text)
    if (!m || draft.dueDay !== undefined) return
    const at = fn(m)
    if (at === undefined) return
    draft.dueDay = at
    text = text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length)
  }
  take(/\s(?:(?:due\s+)?today|idag|i dag)\s/i, () => today)
  take(/\s(?:(?:due\s+)?tomorrow|imorgon|i morgon|imorn)\s/i, () => day(1))
  take(/\s(?:next week|nästa vecka)\s/i, () => {
    const d = new Date(today).getDay()
    return day((8 - d) % 7 || 7)
  })
  take(/\s(?:in|om) (\d{1,3}) (?:days?|dagar|dag)\s/i, (m) => day(Number(m[1])))
  take(
    new RegExp(`\\s(?:on\\s+|due\\s+|på\\s+)?(${[...WEEKDAYS, ...WEEKDAYS_SV].join('|')})\\s`, 'i'),
    (m) => {
      const name = m[1].toLowerCase()
      const want = WEEKDAYS.includes(name) ? WEEKDAYS.indexOf(name) : WEEKDAYS_SV.indexOf(name)
      const d = new Date(today).getDay()
      return day((want - d + 7) % 7 || 7)
    }
  )
  if (/\s!{1,3}\s/.test(text)) {
    draft.priority = PRIORITY.high
    text = text.replace(/\s!{1,3}\s/, ' ')
  }
  const tags = [...text.matchAll(/\s#([\p{L}\p{N}_-]+)/gu)].map((m) => m[1])
  if (tags.length) {
    draft.categories = tags
    text = text.replace(/\s#[\p{L}\p{N}_-]+/gu, ' ')
  }
  draft.title = text.replace(/\s+/g, ' ').trim() || input.trim()
  return draft
}

/** The prefix of a task shown in the calendar, in place of an event's id */
export const TASK_EVENT = 'task:'

/** Open tasks with a due date, to show in the calendar on their day (or at their time, half an hour) */
export function tasksAsEvents(tasks: Task[]): CalendarEvent[] {
  return tasks
    .filter((t) => !t.done && t.due !== undefined)
    .map((t) => {
      const start = t.due!
      return {
        id: `${TASK_EVENT}${t.href}`,
        href: t.href,
        calendarHref: t.listHref,
        uid: t.uid,
        title: `☐ ${t.title}`,
        start,
        end: t.dueAllDay ? new Date(start).setDate(new Date(start).getDate() + 1) : start + 30 * 60_000,
        allDay: !!t.dueAllDay,
        attendees: [],
        reminders: [],
        free: true
      }
    })
}
