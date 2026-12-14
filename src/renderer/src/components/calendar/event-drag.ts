import { useEffect, useRef, useState } from 'react'
import type { CalendarEvent } from '@renderer/lib/caldav'
import {
  daysBetween,
  moved,
  resized,
  resizedToDay,
  shiftedLike,
  type DragEdge,
  type Span
} from '@renderer/lib/calendar-drag'
import { saveFor } from '@renderer/lib/event-jobs'
import { TASK_EVENT } from '@renderer/lib/tasks'
import { useEventJobs } from '@renderer/sync/event-jobs'
import { dragBlock, rescheduleEvent, whenText } from '@renderer/sync/event-actions'

// Changing an event's time with the mouse, as in Apple Calendar and Outlook: drag it to another time or
// day, or drag its top or bottom edge (in the month and the all-day row, its end) for another start or
// end. A click that doesn't move still opens it. Only events the user may change (their own, in a calendar
// they can write to); dragging another one says why it can't move. A repeating event asks, once dropped,
// whether only that occurrence or all of them move.

/** Moving the mouse further than this with the button down drags the event; less is a click */
const SLOP_PX = 4

/** Where the event being dragged would go, shown in its place */
export interface DragPreview extends Span {
  event: CalendarEvent
}

/** Whether the event being dragged would be on a day */
export const previewOn = (preview: DragPreview | null, day: number, nextDay: number): boolean =>
  !!preview && preview.start < nextDay && (preview.end > day || preview.start >= day)

/** Which grid an event is dragged in: hours (day and week) or whole days (month, all-day row) */
type GridKind = 'time' | 'day'

interface Spot {
  day: number
  /** Minutes into the day (0 in a grid of whole days) */
  minutes: number
}

interface Gesture {
  event: CalendarEvent
  edge: DragEdge
  grid: GridKind
  /** Where it was picked up */
  from: Spot
  x: number
  y: number
  /** The day column it was picked up in, for its edges */
  column: HTMLElement
  lifted: boolean
  /** Why it can't be moved, said beside the pointer while it's dragged */
  blocked: string | null
  to?: Span
}

/** A repeating event dropped somewhere else: waiting for "this one or all of them" */
export interface DropQuestion {
  event: CalendarEvent
  to: Span
  /** Moved, or only its start or end changed */
  resize: boolean
  x: number
  y: number
}

/** What shows beside the pointer while dragging: the new time, or why it can't move */
export interface DragTip {
  x: number
  y: number
  text: string
  blocked: boolean
}

/** An event dragged and dropped, shown there until the calendar has it so */
interface Placed {
  event: CalendarEvent
  to: Span
  /** The whole series moves: its other occurrences as much */
  series: boolean
}

/** The day (and time) under the pointer, from the cells' data-day */
function spotAt(x: number, y: number, grid: GridKind, hourPx: number, column?: HTMLElement): Spot | null {
  const cell =
    column ??
    document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>(
        grid === 'time' ? '.cal-col[data-day]' : '.cal-allday-cell[data-day], .cal-month-cell[data-day]'
      )
  if (!cell) return null
  const day = Number(cell.dataset.day)
  if (grid === 'day') return { day, minutes: 0 }
  const y0 = y - cell.getBoundingClientRect().top
  return { day, minutes: Math.max(0, Math.min(24 * 60, (y0 / hourPx) * 60)) }
}

/** Scrolls the hours along when the pointer is near their top or bottom */
function scrollNear(column: HTMLElement, y: number): void {
  const scroller = column.closest<HTMLElement>('.cal-scroll')
  if (!scroller) return
  const r = scroller.getBoundingClientRect()
  if (y < r.top + 24) scroller.scrollTop -= 12
  else if (y > r.bottom - 24) scroller.scrollTop += 12
}

/** A click right after a drag would open the event (or start a new one where it was let go): it's swallowed */
function swallowClick(): void {
  const stop = (e: MouseEvent): void => {
    e.stopPropagation()
    e.preventDefault()
  }
  window.addEventListener('click', stop, { capture: true, once: true })
  setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 0)
}

export interface EventDrag {
  preview: DragPreview | null
  /** Beside the pointer while dragging */
  tip: DragTip | null
  /** A repeating event dropped: this one or all of them? */
  question: DropQuestion | null
  /** Answers the question: only this occurrence, all of them, or none (it goes back) */
  answer: (scope: 'this' | 'all' | null) => void
  /** The events with the times they were just dragged to, while that's being saved */
  placed: (events: CalendarEvent[]) => CalendarEvent[]
  /** Whether an event can be dragged */
  movable: (event: CalendarEvent) => boolean
  /** Why an event can't be dragged (a task or an event that can: none) */
  blocked: (event: CalendarEvent) => string | null
  /** Pointer down on an event (moved, it's dragged) or on one of its edges */
  press: (e: React.PointerEvent<HTMLElement>, event: CalendarEvent, edge: DragEdge, grid: GridKind) => void
}

export function useEventDrag(accountId: string, hourPx: number): EventDrag {
  const [preview, setPreview] = useState<DragPreview | null>(null)
  const [tip, setTip] = useState<DragTip | null>(null)
  const [question, setQuestion] = useState<DropQuestion | null>(null)
  const [saving, setSaving] = useState<Record<string, Placed>>({})
  const gesture = useRef<Gesture | null>(null)
  const stopRef = useRef<() => void>(() => {})

  useEffect(() => () => stopRef.current(), [])

  // Tasks move in Tasks; an event being saved (or not saved) isn't moved meanwhile
  const isTask = (event: CalendarEvent): boolean =>
    event.id.startsWith(TASK_EVENT) || !!saveFor(useEventJobs.getState().jobs, event.id)
  const blocked = (event: CalendarEvent): string | null =>
    isTask(event) ? null : dragBlock(accountId, event)
  const movable = (event: CalendarEvent): boolean => !isTask(event) && !blocked(event)

  const placeAt = (g: Gesture, x: number, y: number): void => {
    // An edge in the hours stays in its day's column; anything else goes where the pointer is
    const spot = spotAt(x, y, g.grid, hourPx, g.grid === 'time' && g.edge !== 'move' ? g.column : undefined)
    if (!spot) return
    const span = { start: g.event.start, end: g.event.end }
    const at = spot.day + spot.minutes * 60_000
    g.to =
      g.edge === 'move'
        ? moved(
            span,
            daysBetween(g.from.day, spot.day),
            spot.minutes - g.from.minutes,
            g.event.allDay || g.grid === 'day'
          )
        : g.grid === 'day'
          ? resizedToDay(span, g.event.allDay, spot.day)
          : resized(span, g.edge, at)
    setPreview({ event: g.event, ...g.to })
    setTip({ x, y, text: whenText(g.event, g.to), blocked: false })
  }

  const lift = (g: Gesture, x: number, y: number): void => {
    g.lifted = true
    window.getSelection()?.removeAllRanges()
    if (g.blocked) {
      document.body.classList.add('cal-drag-blocked')
      setTip({ x, y, text: g.blocked, blocked: true })
      return
    }
    document.body.classList.add('cal-dragging')
    placeAt(g, x, y)
  }

  const place = (p: Placed): void => setSaving((s) => ({ ...s, [p.event.id]: p }))
  const unplace = (id: string): void => setSaving(({ [id]: _, ...rest }) => rest)

  const save = async (event: CalendarEvent, to: Span, scope?: 'this' | 'all'): Promise<void> => {
    place({ event, to, series: scope === 'all' })
    await rescheduleEvent(accountId, event, to.start, to.end, scope)
    unplace(event.id)
  }

  const answer: EventDrag['answer'] = (scope) => {
    const q = question
    setQuestion(null)
    if (!q) return
    if (scope) void save(q.event, q.to, scope)
    else unplace(q.event.id)
  }

  const press: EventDrag['press'] = (e, event, edge, grid) => {
    if (e.button !== 0 || e.pointerType === 'touch' || isTask(event)) return
    const column = e.currentTarget.closest<HTMLElement>('[data-day]')
    const from = spotAt(e.clientX, e.clientY, grid, hourPx, column ?? undefined)
    if (!column || !from) return
    // An edge is dragged, not the event it's on
    if (edge !== 'move') {
      e.preventDefault()
      e.stopPropagation()
    }
    stopRef.current()
    const g: Gesture = {
      event,
      edge,
      grid,
      from,
      x: e.clientX,
      y: e.clientY,
      column,
      lifted: false,
      blocked: blocked(event)
    }
    gesture.current = g

    const onMove = (m: PointerEvent): void => {
      if (!g.lifted) {
        // Not yet: a click wobbles a little
        if (edge === 'move' && Math.hypot(m.clientX - g.x, m.clientY - g.y) <= SLOP_PX) return
        lift(g, m.clientX, m.clientY)
        return
      }
      m.preventDefault()
      if (g.blocked) {
        setTip({ x: m.clientX, y: m.clientY, text: g.blocked, blocked: true })
        return
      }
      if (g.grid === 'time') scrollNear(g.column, m.clientY)
      placeAt(g, m.clientX, m.clientY)
    }
    const onUp = (u: PointerEvent): void => {
      const { lifted, to } = g
      stop()
      if (!lifted) return
      swallowClick()
      if (g.blocked || !to || (to.start === event.start && to.end === event.end)) return
      if (!event.recurrenceId) {
        void save(event, to)
        return
      }
      // Shown where it was put while the question is open
      place({ event, to, series: false })
      setQuestion({ event, to, resize: edge !== 'move', x: u.clientX, y: u.clientY })
    }
    const onKey = (k: KeyboardEvent): void => {
      if (k.key !== 'Escape' || !g.lifted) return
      k.preventDefault()
      k.stopPropagation()
      stop()
      // Let go of later, the mouse would still click the event
      window.addEventListener('pointerup', swallowClick, { once: true })
    }
    const stop = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', stop)
      window.removeEventListener('keydown', onKey, true)
      document.body.classList.remove('cal-dragging', 'cal-drag-blocked')
      if (gesture.current === g) gesture.current = null
      stopRef.current = () => {}
      setPreview(null)
      setTip(null)
    }
    stopRef.current = stop
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', stop)
    window.addEventListener('keydown', onKey, true)
    if (edge !== 'move') lift(g, e.clientX, e.clientY)
  }

  const placed = (events: CalendarEvent[]): CalendarEvent[] => {
    const all = Object.values(saving)
    if (!all.length) return events
    return events.map((e) => {
      const own = saving[e.id]
      if (own) return { ...e, ...own.to }
      const series = all.find((p) => p.series && p.event.href === e.href && e.recurrenceId)
      return series ? { ...e, ...shiftedLike(e, series.event, series.to, e.allDay) } : e
    })
  }

  return { preview, tip, question, answer, placed, movable, blocked, press }
}
