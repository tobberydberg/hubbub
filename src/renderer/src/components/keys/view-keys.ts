import { useEffect } from 'react'
import type { Note } from '@renderer/api/notes'
import { startOfDay, stepDate, type CalendarViewKind } from '@renderer/lib/calendar-time'
import {
  SHORTCUTS,
  goTo,
  matches,
  matchesCombo,
  shortcut,
  type Platform,
  type ShortcutArea
} from '@renderer/lib/keyboard-shortcuts'
import type { Task, TaskNode } from '@renderer/lib/tasks'
import { setApp, useApp } from '@renderer/store/app'
import { useCalendar } from '@renderer/store/calendar'
import { useCall } from '@renderer/store/call'
import { useMail } from '@renderer/store/mail'
import { notesOf } from '@renderer/store/notes'
import { usePrefs } from '@renderer/store/prefs'
import { setCalendarDate } from '@renderer/sync/calendar'
import { calendarAccess, mayChange } from '@renderer/sync/calendar-access'
import { deleteNote, newNote, openNote } from '@renderer/sync/notes'
import {
  deleteTask,
  openTask,
  setTaskDone,
  showTasksPlace,
  tasksOf,
  type TasksPlace
} from '@renderer/sync/tasks'
import { TASK_VIEWS } from '../tasks/TasksSidebar'
import { openShortcuts } from './KeyboardShortcuts'

// The keys of Calendar, Tasks and Notes, as Mail has them: single letters while nothing is being typed,
// G then a letter to go somewhere, ? for the list. Which key does what is in lib/keyboard-shortcuts.ts;
// here is only what each one does.

const platform: Platform = window.hubbub.platform === 'darwin' ? 'mac' : 'other'

/** Typing in a field or an editor: the keys are its own */
const typing = (el: EventTarget | null): boolean => {
  const e = el as HTMLElement | null
  return (
    !!e &&
    (e.tagName === 'INPUT' || e.tagName === 'TEXTAREA' || e.tagName === 'SELECT' || e.isContentEditable)
  )
}

/** Whether a part's keys may act: no dialog, no mail being written, and the call not over the window */
function free(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || typing(e.target)) return false
  if (useApp.getState().modal || document.querySelector('.modal-backdrop')) return false
  if (useMail.getState().compose?.minimized === false) return false
  return !useCall.getState().active?.expanded
}

/**
 * Listens for an area's keys while its part shows. `act` does what the shortcut with that id does, and says
 * whether it did anything (else the key goes on as usual).
 */
function listen(area: ShortcutArea, act: (id: string) => boolean): () => void {
  const sequences = goTo(area)
  let g = 0
  const onKey = (e: KeyboardEvent): void => {
    if (!free(e)) return
    if (Date.now() - g < 1500) {
      g = 0
      const s = sequences.find((x) => matchesCombo(e, x.keys[1], platform))
      if (s) {
        if (act(s.id)) e.preventDefault()
        return
      }
    }
    if (sequences.length && matchesCombo(e, 'G', platform)) {
      g = Date.now()
      e.preventDefault()
      return
    }
    if (matches(e, shortcut('general.area-keys'), platform)) {
      e.preventDefault()
      openShortcuts(area)
      return
    }
    const s = SHORTCUTS.find((x) => x.area === area && matches(e, x, platform))
    if (s && act(s.id)) e.preventDefault()
  }
  document.addEventListener('keydown', onKey)
  return () => document.removeEventListener('keydown', onKey)
}

/** Brings the row now chosen into view, once it's drawn */
const reveal = (selector: string): void =>
  void requestAnimationFrame(() => document.querySelector(selector)?.scrollIntoView({ block: 'nearest' }))

/** The one after (or before) the current in a list, or the first (last) when none is current */
function stepIn<T>(list: T[], current: number, d: 1 | -1): T | undefined {
  if (!list.length) return undefined
  if (current < 0) return d === 1 ? list[0] : list[list.length - 1]
  return list[Math.min(list.length - 1, Math.max(0, current + d))]
}

const CALENDAR_VIEWS: Record<string, CalendarViewKind> = {
  'calendar.day': 'day',
  'calendar.week': 'week',
  'calendar.month': 'month',
  'calendar.agenda': 'agenda'
}

/** Calendar's keys: today, back and forth, the views, a new event */
export function useCalendarKeys(accountId: string): void {
  useEffect(
    () =>
      listen('calendar', (id) => {
        const view = usePrefs.getState().calendarView
        const date = useCalendar.getState().date
        if (CALENDAR_VIEWS[id]) {
          usePrefs.getState().set({ calendarView: CALENDAR_VIEWS[id] })
          return true
        }
        switch (id) {
          case 'calendar.today':
            setCalendarDate(accountId, startOfDay(Date.now()))
            return true
          case 'calendar.next':
            setCalendarDate(accountId, stepDate(view, date, 1))
            return true
          case 'calendar.previous':
            setCalendarDate(accountId, stepDate(view, date, -1))
            return true
          case 'calendar.new':
            if (!mayChange(calendarAccess(accountId))) return false
            setApp({ modal: { type: 'event-edit', accountId } })
            return true
        }
        return false
      }),
    [accountId]
  )
}

const TASK_GO: Record<string, TasksPlace> = {
  'tasks.go-all': { kind: 'view', view: 'all' },
  'tasks.go-today': { kind: 'view', view: 'today' },
  'tasks.go-upcoming': { kind: 'view', view: 'upcoming' },
  'tasks.go-important': { kind: 'view', view: 'important' },
  'tasks.go-completed': { kind: 'view', view: 'completed' }
}

const flatten = (nodes: TaskNode[]): Task[] => nodes.flatMap((n) => [n.task, ...flatten(n.children)])

/** The views and lists in the order of Tasks' sidebar */
function taskPlaces(accountId: string): TasksPlace[] {
  const lists = tasksOf(accountId).lists
  return [
    ...TASK_VIEWS.map(({ view }): TasksPlace => ({ kind: 'view', view })),
    ...[...lists.filter((l) => !l.sharedBy), ...lists.filter((l) => l.sharedBy)].map((l): TasksPlace => ({
      kind: 'list',
      href: l.href
    }))
  ]
}

/** Tasks' keys: a new task, the tasks shown one by one, done, delete, and the views and lists */
export function useTasksKeys(accountId: string, shown: TaskNode[]): void {
  useEffect(() => {
    const order = flatten(shown)
    return listen('tasks', (id) => {
      const state = tasksOf(accountId)
      const open = [...state.tasks, ...state.done].find((t) => t.href === state.open)
      if (TASK_GO[id]) {
        showTasksPlace(accountId, TASK_GO[id])
        return true
      }
      switch (id) {
        case 'tasks.new':
          window.dispatchEvent(new Event('hubbub:new-task'))
          return true
        case 'tasks.next':
        case 'tasks.previous': {
          const next = stepIn(
            order,
            order.findIndex((t) => t.href === state.open),
            id === 'tasks.next' ? 1 : -1
          )
          if (!next) return false
          openTask(accountId, next.href)
          reveal('.task-row.active')
          return true
        }
        case 'tasks.done':
          if (!open) return false
          void setTaskDone(accountId, open, !open.done)
          return true
        case 'tasks.delete':
          if (!open) return false
          deleteTask(accountId, open)
          return true
        case 'tasks.close':
          if (!state.open) return false
          openTask(accountId, null)
          return true
        case 'tasks.next-list':
        case 'tasks.previous-list': {
          const places = taskPlaces(accountId)
          const here = JSON.stringify(state.place ?? TASK_GO['tasks.go-all'])
          const next = stepIn(
            places,
            places.findIndex((p) => JSON.stringify(p) === here),
            id === 'tasks.next-list' ? 1 : -1
          )
          if (next) showTasksPlace(accountId, next)
          return !!next
        }
      }
      return false
    })
  }, [accountId, shown])
}

/** Notes' keys: a new note, search, the notes shown one by one, delete */
export function useNotesKeys(accountId: string, shown: Note[]): void {
  useEffect(
    () =>
      listen('notes', (id) => {
        const open = notesOf(accountId).open
        switch (id) {
          case 'notes.new':
            void newNote(accountId)
            return true
          case 'notes.search':
            document.querySelector<HTMLInputElement>('.notes-list .files-search input')?.focus()
            return true
          case 'notes.next':
          case 'notes.previous': {
            const next = stepIn(
              shown,
              shown.findIndex((n) => n.id === open?.id),
              id === 'notes.next' ? 1 : -1
            )
            if (!next) return false
            void openNote(accountId, next.id).then(() => reveal('.notes-row.active'))
            return true
          }
          case 'notes.delete': {
            const note = notesOf(accountId).notes?.find((n) => n.id === open?.id)
            if (!note) return false
            deleteNote(accountId, note)
            return true
          }
        }
        return false
      }),
    [accountId, shown]
  )
}
