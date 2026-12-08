import { useEffect, useRef, useState } from 'react'
import { t } from '@renderer/i18n'
import type { CalendarEvent } from '@renderer/lib/caldav'
import {
  clampCursor,
  initialCursor,
  isArrow,
  moveCursor,
  neighbour,
  shiftedTimes,
  type GridKind
} from '@renderer/lib/calendar-grid'
import { addDays, formatDate, formatTime, startOfDay } from '@renderer/lib/calendar-time'
import { TASK_EVENT } from '@renderer/lib/tasks'
import { setApp, showToast } from '@renderer/store/app'
import { setCalendarDate } from '@renderer/sync/calendar'
import { eventRights, rescheduleEvent } from '@renderer/sync/event-actions'
import type { Anchor } from '../common/Menu'

// The calendar's grids by keyboard. The grid is one stop for Tab: a cursor on a half hour (day, week) or a
// day (month) that the arrow keys move, going to the next or previous days past the edge. Enter or Space
// makes an event there; Shift+F10 opens its menu. The cursor's day's events come next with Tab; on an
// event, Enter opens it, ↑/↓ go to the day's other events, ←/→ back to the cursor on the next or previous
// day, Shift with an arrow moves the event by a half hour or a day (a week up and down in the month; not
// Alt, which the menu's Previous and Next conversation take), and Shift+F10 opens its menu.

interface Options {
  accountId: string
  kind: GridKind
  days: number[]
  events: CalendarEvent[]
  /** New events may be made (Settings → Calendar) */
  changes: boolean
  /** The weekend isn't shown (the week without weekends) */
  skipWeekends: boolean
  onEventMenuAt: (event: CalendarEvent, anchor: Anchor) => void
  onSlotMenuAt: (start: number, allDay: boolean, anchor: Anchor) => void
}

type Focus = { kind: 'cursor' } | { kind: 'event'; id: string; until: number }

const menuKey = (e: React.KeyboardEvent): boolean =>
  e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')

const anchorAt = (el: Element): Anchor => {
  const r = el.getBoundingClientRect()
  return { x: r.left + Math.min(24, r.width / 2), y: r.top + Math.min(20, r.height / 2) }
}

/** The cursor's name for screen readers: its day, and in the time grid its time */
export function cursorLabel(kind: GridKind, cursor: number): string {
  const day = formatDate(cursor, { weekday: 'long', month: 'long' })
  return kind === 'month' ? day : `${day}, ${formatTime(cursor)}`
}

export function useGridKeys(o: Options) {
  const root = useRef<HTMLDivElement>(null)
  const [raw, setRaw] = useState<number | null>(null)
  const focus = useRef<Focus | null>(null)
  const moving = useRef(false)
  const cursor = clampCursor(raw ?? initialCursor(o.days, Date.now(), o.kind), o.days, o.kind)
  const activeDay = startOfDay(cursor)

  // After a move, the cursor or the moved event gets the focus once it's drawn
  useEffect(() => {
    const want = focus.current
    const el = root.current
    if (!want || !el) return
    if (want.kind === 'cursor') {
      el.querySelector<HTMLElement>('[data-cursor]')?.focus()
      focus.current = null
      return
    }
    const sel = `[data-event-id="${CSS.escape(want.id)}"]`
    const found =
      el.querySelector<HTMLElement>(`[data-day="${activeDay}"] ${sel}`) ?? el.querySelector<HTMLElement>(sel)
    if (found) {
      found.focus()
      focus.current = null
    } else if (Date.now() > want.until) focus.current = null
  })

  // Drawn again after each move, so the focus moves even when the cursor stays where it is
  const [, redraw] = useState(0)

  /** The cursor to a new place (the days around when it's beyond those shown), with the focus on it */
  const goTo = (next: number): void => {
    setRaw(next)
    redraw((n) => n + 1)
    focus.current = { kind: 'cursor' }
    const day = startOfDay(next)
    if (!o.days.includes(day)) setCalendarDate(o.accountId, day)
  }

  const moveEvent = async (event: CalendarEvent, key: Parameters<typeof shiftedTimes>[2]): Promise<void> => {
    if (moving.current || event.id.startsWith(TASK_EVENT)) return
    const times = shiftedTimes(o.kind, event, key)
    if (!times) return
    if (!eventRights(o.accountId, event).edit) {
      showToast(t('calendar:calendar.grid.cantMove'), 'error')
      return
    }
    moving.current = true
    focus.current = { kind: 'event', id: event.id, until: Date.now() + 8000 }
    const ok = await rescheduleEvent(o.accountId, event, times.start, times.end)
    moving.current = false
    if (!ok) return
    setRaw(o.kind === 'month' || event.allDay ? startOfDay(times.start) : times.start)
    focus.current = { kind: 'event', id: event.id, until: Date.now() + 8000 }
    const day = startOfDay(times.start)
    if (!o.days.includes(day)) setCalendarDate(o.accountId, day)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>): void => {
    const target = e.target as HTMLElement
    // The month's cursor is the day itself, with its events inside it
    const onCursor = target.hasAttribute('data-cursor') ? target : null
    const eventEl = target.closest<HTMLElement>('[data-event-id]')
    const plain = !e.altKey && !e.metaKey && !e.ctrlKey
    if (onCursor) {
      if (isArrow(e.key) && plain && !e.shiftKey) {
        e.preventDefault()
        goTo(moveCursor(o.kind, cursor, e.key, o.days, o.skipWeekends).cursor)
      } else if ((e.key === 'Enter' || e.key === ' ') && plain) {
        e.preventDefault()
        if (!o.changes) return
        const allDay = o.kind === 'month'
        setApp({
          modal: {
            type: 'event-edit',
            accountId: o.accountId,
            start: cursor,
            end: allDay ? addDays(cursor, 1) : cursor + 3_600_000,
            allDay
          }
        })
      } else if (menuKey(e)) {
        e.preventDefault()
        o.onSlotMenuAt(cursor, o.kind === 'month', anchorAt(onCursor))
      }
      return
    }
    if (!eventEl) return
    const id = eventEl.dataset.eventId ?? ''
    const event = o.events.find((x) => x.id === id)
    if (!event) return
    if (isArrow(e.key) && e.shiftKey && plain) {
      e.preventDefault()
      void moveEvent(event, e.key)
    } else if (isArrow(e.key) && plain && !e.shiftKey) {
      e.preventDefault()
      const day = Number(eventEl.closest<HTMLElement>('[data-day]')?.dataset.day ?? activeDay)
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const inDay = [
          ...(root.current?.querySelectorAll<HTMLElement>(`[data-day="${day}"] [data-event-id]`) ?? [])
        ]
        const next = neighbour(
          inDay.map((x) => x.dataset.eventId ?? ''),
          id,
          e.key === 'ArrowDown'
        )
        const el = next && inDay.find((x) => x.dataset.eventId === next)
        if (el) el.focus()
        else goTo(cursor)
        return
      }
      // The cursor on the day beside, at the event's time
      const from = o.kind === 'month' || event.allDay ? day : day + (event.start - startOfDay(event.start))
      goTo(moveCursor(o.kind, Math.max(from, day), e.key, o.days, o.skipWeekends).cursor)
    } else if (e.key === 'Escape' && plain) {
      e.preventDefault()
      goTo(cursor)
    } else if (menuKey(e)) {
      e.preventDefault()
      o.onEventMenuAt(event, anchorAt(eventEl))
    }
  }

  /** An event got the focus (Tab, a click): its day becomes the cursor's */
  const onEventFocus = (day: number): void => {
    if (day !== activeDay) setRaw(o.kind === 'month' ? day : day + (cursor - activeDay))
  }

  return { root, cursor, activeDay, onKeyDown, onEventFocus }
}
