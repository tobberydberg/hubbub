import ICAL from 'ical.js'
import { decode, element, text } from './calendars'

// To-dos (VTODO), as Nextcloud Tasks keeps them: in calendars that hold tasks ("task lists"), synced
// with phones and other apps over CalDAV like events.

export interface Task {
  /** Path of the task's .ics */
  href: string
  listHref: string
  uid: string
  title: string
  description?: string
  /** Milliseconds; for a due date without a time, local midnight */
  due?: number
  dueAllDay?: boolean
  /** 1 (high) … 9 (low), 0 none */
  priority: number
  /** A link to what the task is about (a Talk message) */
  url?: string
}

/** The open tasks in a calendar-query REPORT response (finished and cancelled ones are left out) */
export function parseTasks(xml: string, listHref: string): Task[] {
  const tasks: Task[] = []
  for (const response of element('response', xml)) {
    const href = decode(text('href', response))
    const data = decode(text('calendar-data', response).replace(/^<!\[CDATA\[|\]\]>$/g, ''))
    if (!data.includes('BEGIN:VCALENDAR')) continue
    let calendar: ICAL.Component
    try {
      calendar = new ICAL.Component(ICAL.parse(data))
    } catch {
      continue
    }
    const todo = calendar.getFirstSubcomponent('vtodo')
    if (!todo) continue
    const status = String(todo.getFirstPropertyValue('status') ?? '').toUpperCase()
    if (status === 'COMPLETED' || status === 'CANCELLED' || todo.hasProperty('completed')) continue
    const due = todo.getFirstPropertyValue('due') as ICAL.Time | null
    const url = todo.getFirstPropertyValue('url')
    tasks.push({
      href,
      listHref,
      uid: String(todo.getFirstPropertyValue('uid') ?? href),
      title: String(todo.getFirstPropertyValue('summary') ?? '').trim() || 'Untitled task',
      description: (todo.getFirstPropertyValue('description') as string | null) || undefined,
      due: due ? due.toJSDate().getTime() : undefined,
      dueAllDay: due ? due.isDate : undefined,
      priority: Number(todo.getFirstPropertyValue('priority') ?? 0) || 0,
      url: typeof url === 'string' && url ? url : undefined
    })
  }
  return tasks
}

/** Overdue first, then by due date (undated last), then by priority */
export function sortTasks(tasks: Task[]): Task[] {
  const prio = (t: Task): number => (t.priority > 0 ? t.priority : 10)
  return [...tasks].sort(
    (a, b) => (a.due ?? Infinity) - (b.due ?? Infinity) || prio(a) - prio(b) || a.title.localeCompare(b.title)
  )
}

const utcNow = (): ICAL.Time => ICAL.Time.fromJSDate(new Date(), true)

export interface TaskDraft {
  title: string
  description?: string
  /** A day (local midnight) the task is due */
  dueDay?: number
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
  if (draft.description) todo.addPropertyWithValue('description', draft.description)
  if (draft.url) todo.addPropertyWithValue('url', draft.url)
  if (draft.dueDay !== undefined) {
    const d = new Date(draft.dueDay)
    todo.addPropertyWithValue(
      'due',
      ICAL.Time.fromData({ year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), isDate: true })
    )
  }
  calendar.addSubcomponent(todo)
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
  const calendar = new ICAL.Component(ICAL.parse(ics))
  const todo = calendar.getFirstSubcomponent('vtodo')
  if (!todo) throw new Error('This is not a task')
  todo.removeAllProperties('due')
  if (dueDay !== null) {
    const d = new Date(dueDay)
    todo.addPropertyWithValue(
      'due',
      ICAL.Time.fromData({ year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), isDate: true })
    )
  }
  todo.updatePropertyWithValue('last-modified', utcNow())
  todo.updatePropertyWithValue('dtstamp', utcNow())
  return calendar.toString()
}
