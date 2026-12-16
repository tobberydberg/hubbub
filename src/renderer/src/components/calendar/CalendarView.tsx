import { draggedKinds, droppedItem } from '@renderer/lib/drag'
import { eventFromDrop } from '@renderer/sync/drops'
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { t as tr } from '@renderer/i18n'
import {
  CalendarX2,
  ChevronLeft,
  ChevronRight,
  Lock,
  Pencil,
  RefreshCw,
  RotateCcw,
  Video
} from 'lucide-react'
import { placeOf, type CalendarEvent, type CalendarInfo } from '@renderer/lib/caldav'
import { isMsHref } from '@renderer/lib/graph-map'
import {
  DAY_MS,
  addDays,
  formatEventTime,
  formatTime,
  isWeekend,
  weekNumberOf,
  isSameDay,
  layoutDay,
  onDay,
  startOfDay,
  stepDate,
  viewRange,
  viewTitle,
  type CalendarViewKind
} from '@renderer/lib/calendar-time'
import { setApp, useApp, type AccountState } from '@renderer/store/app'
import { allCalendars, eventsOf, useCalendar } from '@renderer/store/calendar'
import { usePrefs } from '@renderer/store/prefs'
import { TASK_EVENT, tasksAsEvents } from '@renderer/lib/tasks'
import { useFeatureOn } from '@renderer/sync/features'
import { useCalendarHidden } from '@renderer/sync/ms-calendar'
import { loadTasks, showTask, useTasks } from '@renderer/sync/tasks'
import { OfflineNotice } from '../common/PendingChanges'
import { useCalendarKeys } from '../keys/view-keys'
import { Linkified } from '../common/Linkified'
import { EventMenu, SlotMenu, type EventMenuState, type SlotMenuState } from './EventMenu'
import type { Anchor } from '../common/Menu'
import { cursorLabel, useGridKeys } from './grid-keys'
import { calendarAccess, mayChange, useCalendarAccess } from '@renderer/sync/calendar-access'
import {
  joinEventCall,
  loadView,
  openEvent,
  refreshCalendars,
  setCalendarDate
} from '@renderer/sync/calendar'
import { dateLocale } from '@renderer/lib/locale'
import { lastDayOf } from '@renderer/lib/calendar-drag'
import { Popover } from '../common/Menu'
import { saveFor, withJobs, type EventJob } from '@renderer/lib/event-jobs'
import { editSave, retrySave, useEventJobs } from '@renderer/sync/event-jobs'
import { previewOn, useEventDrag, type DragPreview, type EventDrag } from './event-drag'

// The calendar of one server: day, week, month or agenda, from the user's Nextcloud calendars.

const HOUR_PX = 48
const VIEWS: CalendarViewKind[] = ['day', 'week', 'month', 'agenda']

/** The current time, updated every minute */
function useNow(): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])
  return now
}

export function CalendarView({ account }: { account: AccountState }) {
  const { t } = useTranslation('calendar')
  const accountId = account.info.id
  const data = useCalendar((s) => s.accounts[accountId])
  const date = useCalendar((s) => s.date)
  const view = usePrefs((s) => s.calendarView)
  const weekends = usePrefs((s) => s.calendarWeekends)
  const selected = useApp((s) => (s.rhs?.type === 'event' ? s.rhs.eventId : null))
  const changes = mayChange(useCalendarAccess(accountId))
  const cutId = useCalendar((s) =>
    s.clipboard?.cut && s.clipboard.accountId === accountId ? s.clipboard.event.id : null
  )
  const [eventMenu, setEventMenu] = useState<EventMenuState | null>(null)
  const [slotMenu, setSlotMenu] = useState<SlotMenuState | null>(null)
  useCalendarKeys(accountId)

  useEffect(() => {
    void loadView(accountId)
  }, [accountId, view])

  const { days } = viewRange(view, date)
  const taskLists = useTasks((s) => s.accounts[accountId]?.lists)
  // As chosen in the sidebar, and only a Microsoft account's in its hub
  const taskHrefs = useMemo(() => (taskLists ?? []).map((l) => l.href), [taskLists])
  const hidden = useCalendarHidden(accountId, taskHrefs)
  const calendars = useMemo(
    () => Object.fromEntries([...(taskLists ?? []), ...allCalendars(data)].map((c) => [c.href, c])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data?.calendars, data?.external, taskLists]
  )
  // With tasks that have a due date, when that's chosen (Settings → Calendar)
  const tasksFeature = useFeatureOn('tasks')
  const tasksOn = usePrefs((s) => s.calendarTasks) && tasksFeature
  const taskData = useTasks((s) => (tasksOn ? s.accounts[accountId] : undefined))
  useEffect(() => {
    if (tasksOn) void loadTasks(accountId)
  }, [accountId, tasksOn])
  const listed = useMemo(() => {
    const shown = eventsOf(data?.view ?? null, hidden ?? [])
    if (!taskData) return shown
    const tasks = taskData.tasks.filter((t) => !hidden?.includes(t.listHref))
    return [...shown, ...tasksAsEvents(tasks)]
  }, [data?.view, hidden, taskData])
  // Moved or resized with the mouse: at the new time while that's saved
  const drag = useEventDrag(accountId, HOUR_PX)
  // Saved or deleted in the background: as it will be, meanwhile
  const jobs = useEventJobs((s) => s.jobs)
  const withWork = useMemo(() => withJobs(listed, jobs, accountId), [listed, jobs, accountId])
  const events = drag.placed(withWork)
  const shownDays = view === 'week' && !weekends ? days.filter((d) => !isWeekend(d)) : days

  const setView = (v: CalendarViewKind): void => usePrefs.getState().set({ calendarView: v })
  const menus: MenuProps = {
    drag,
    changes,
    cutId,
    onEventMenu: (e, event) => {
      e.preventDefault()
      e.stopPropagation()
      // A task has its menu in Tasks
      if (event.id.startsWith(TASK_EVENT) || jobOf(event)) return
      setSlotMenu(null)
      setEventMenu({ anchor: { x: e.clientX, y: e.clientY }, event })
    },
    onSlotMenu: (e, start, allDay) => {
      e.preventDefault()
      setEventMenu(null)
      if (changes) setSlotMenu({ anchor: { x: e.clientX, y: e.clientY }, start, allDay })
    },
    // The same menus from the keyboard (Shift+F10, the menu key), beside what has the focus
    onEventMenuAt: (event, anchor) => {
      if (event.id.startsWith(TASK_EVENT)) return
      setSlotMenu(null)
      setEventMenu({ anchor, event })
    },
    onSlotMenuAt: (start, allDay, anchor) => {
      setEventMenu(null)
      if (changes) setSlotMenu({ anchor, start, allDay })
    }
  }
  const go = (d: number): void => setCalendarDate(accountId, d)

  return (
    <main className="center calendar">
      <div className="cal-toolbar">
        <button className="btn btn-tertiary small" onClick={() => go(startOfDay(Date.now()))}>
          {t('view.today')}
        </button>
        <button className="icon-btn" title={t('view.previous')} onClick={() => go(stepDate(view, date, -1))}>
          <ChevronLeft size={18} />
        </button>
        <button className="icon-btn" title={t('view.next')} onClick={() => go(stepDate(view, date, 1))}>
          <ChevronRight size={18} />
        </button>
        <h2 className="cal-title">{viewTitle(view, date, shownDays)}</h2>
        {data?.loading && <span className="spinner small" />}
        <span className="cal-toolbar-end">
          {view === 'week' && (
            <label className="cal-weekends">
              <input
                type="checkbox"
                checked={weekends}
                onChange={(e) => usePrefs.getState().set({ calendarWeekends: e.target.checked })}
              />
              {t('view.weekends')}
            </label>
          )}
          <button
            className="icon-btn"
            title={t('view.refresh')}
            onClick={() => void refreshCalendars(accountId, true)}
          >
            <RefreshCw size={16} />
          </button>
          <span className="cal-views" role="radiogroup" aria-label={t('view.label')}>
            {VIEWS.map((v) => (
              <button
                key={v}
                role="radio"
                aria-checked={view === v}
                className={view === v ? 'selected' : ''}
                onClick={() => setView(v)}
              >
                {t(`view.kinds.${v}`)}
              </button>
            ))}
          </span>
        </span>
      </div>
      <OfflineNotice accountId={accountId} part="calendar" />

      {data?.error && !data.calendars ? (
        <div className="empty-state">
          <CalendarX2 size={48} strokeWidth={1.5} />
          <h2>{t('view.loadFailed')}</h2>
          <p>{data.error}</p>
        </div>
      ) : view === 'month' ? (
        <MonthGrid
          {...menus}
          accountId={accountId}
          date={date}
          days={days}
          events={events}
          calendars={calendars}
          selected={selected}
        />
      ) : view === 'agenda' ? (
        <Agenda
          {...menus}
          accountId={accountId}
          days={days}
          events={events}
          calendars={calendars}
          selected={selected}
        />
      ) : (
        <TimeGrid
          {...menus}
          accountId={accountId}
          skipWeekends={view === 'week' && !weekends}
          days={shownDays}
          events={events}
          calendars={calendars}
          selected={selected}
        />
      )}
      {eventMenu && <EventMenu accountId={accountId} state={eventMenu} onClose={() => setEventMenu(null)} />}
      {drag.tip && (
        <div
          className={`cal-drag-tip${drag.tip.blocked ? ' blocked' : ''}`}
          style={{ left: drag.tip.x + 14, top: drag.tip.y + 18 }}
          aria-hidden
        >
          {drag.tip.text}
        </div>
      )}
      {drag.question && <DropQuestion drag={drag} />}
      {slotMenu && <SlotMenu accountId={accountId} state={slotMenu} onClose={() => setSlotMenu(null)} />}
    </main>
  )
}

/** Right-click menus, and what clicking a free time may do */
interface MenuProps {
  /** Moving and resizing events with the mouse */
  drag: EventDrag
  /** Events may be created and changed (Settings → Calendar) */
  changes: boolean
  /** The event that was cut, shown faded until it is pasted */
  cutId: string | null
  onEventMenu: (e: React.MouseEvent, event: CalendarEvent) => void
  onSlotMenu: (e: React.MouseEvent, start: number, allDay: boolean) => void
  onEventMenuAt: (event: CalendarEvent, anchor: Anchor) => void
  onSlotMenuAt: (start: number, allDay: boolean, anchor: Anchor) => void
}

interface GridProps extends MenuProps {
  accountId: string
  days: number[]
  events: CalendarEvent[]
  calendars: Record<string, CalendarInfo>
  selected: string | null
}

/** The save under way for an event shown, if any */
const jobOf = (e: CalendarEvent): EventJob | undefined => saveFor(useEventJobs.getState().jobs, e.id)

/**
 * Opens an event, or a task shown in the calendar in Tasks. One that couldn't be saved opens in its form
 * again; one being saved waits
 */
const openItem = (accountId: string, e: CalendarEvent): void => {
  const job = jobOf(e)
  if (job?.state === 'failed') editSave(job.id)
  else if (job) return
  else if (e.id.startsWith(TASK_EVENT)) showTask(accountId, e.href)
  else openEvent(accountId, e)
}

const colorOf = (calendars: Record<string, CalendarInfo>, e: CalendarEvent): string =>
  calendars[e.calendarHref]?.color ?? 'var(--button-bg)'

const eventClass = (
  e: CalendarEvent,
  selected: string | null,
  cutId: string | null = null,
  drag?: EventDrag
): string =>
  [
    'cal-event',
    e.id === cutId ? 'cut' : '',
    drag?.preview?.event.id === e.id ? 'dragging' : '',
    drag?.movable(e) ? 'movable' : '',
    e.myAnswer === 'NEEDS-ACTION' ? 'unanswered' : '',
    e.myAnswer === 'DECLINED' ? 'declined' : '',
    e.status === 'TENTATIVE' || e.myAnswer === 'TENTATIVE' ? 'tentative' : '',
    e.id === selected ? 'selected' : '',
    jobOf(e)?.state === 'running' ? 'pending' : '',
    jobOf(e)?.state === 'failed' ? 'failed' : ''
  ]
    .filter(Boolean)
    .join(' ')

/** The calendar someone shares with the user to view only, that the event is in */
const readOnlyShare = (
  calendars: Record<string, CalendarInfo>,
  e: CalendarEvent
): CalendarInfo | undefined => {
  const c = calendars[e.calendarHref]
  return c?.sharedBy && !c.writable ? c : undefined
}

/** What people the calendar is shared with see of the event, when not everything */
const privacyText = (e: CalendarEvent, calendars?: Record<string, CalendarInfo>): string =>
  !e.privacy
    ? ''
    : calendars?.[e.calendarHref]?.source || isMsHref(e.calendarHref)
      ? tr('calendar:privacy.eventPrivate')
      : e.privacy === 'busy'
        ? tr('calendar:privacy.eventBusy')
        : tr('calendar:privacy.eventHidden')

/** A small lock before the title of an event kept from those the calendar is shared with */
function PrivacyMark({
  event,
  calendars
}: {
  event: CalendarEvent
  calendars: Record<string, CalendarInfo>
}) {
  if (!event.privacy) return null
  return (
    <Lock size={11} className="cal-event-private" role="img" aria-label={privacyText(event, calendars)} />
  )
}

const eventTitle = (e: CalendarEvent, calendars?: Record<string, CalendarInfo>, drag?: EventDrag): string => {
  const shared = calendars && readOnlyShare(calendars, e)
  return [
    e.title,
    formatEventTime(e),
    e.location,
    privacyText(e, calendars),
    e.myAnswer === 'NEEDS-ACTION' ? tr('calendar:view.notAnsweredYet') : '',
    shared ? tr('calendar:calendar.shared.eventReadOnly', { owner: shared.sharedBy }) : '',
    jobOf(e)?.state === 'running'
      ? tr('calendar:view.saving')
      : jobOf(e)?.state === 'failed'
        ? tr('calendar:view.notSavedError', { error: jobOf(e)?.error ?? '' })
        : drag
          ? drag.movable(e)
            ? tr('calendar:view.dragToMove')
            : (drag.blocked(e) ?? '')
          : ''
  ]
    .filter(Boolean)
    .join('\n')
}

/** Day and week: a column per day, with all-day events on top and the hours below */
function TimeGrid({
  accountId,
  days,
  events,
  calendars,
  selected,
  changes,
  cutId,
  onEventMenu,
  onSlotMenu,
  onEventMenuAt,
  onSlotMenuAt,
  drag,
  skipWeekends = false
}: GridProps & { skipWeekends?: boolean }) {
  const { t } = useTranslation('calendar')
  const now = useNow()
  const weeks = usePrefs((s) => s.calendarWeekNumbers)
  const scroller = useRef<HTMLDivElement>(null)
  const hint = useId()
  const keys = useGridKeys({
    accountId,
    kind: 'time',
    days,
    events,
    changes,
    skipWeekends,
    onEventMenuAt,
    onSlotMenuAt
  })
  /** An event's keyboard reach: only the cursor's day's events are on the Tab path */
  const reach = (e: CalendarEvent, day: number) => ({
    'data-event-id': e.id,
    tabIndex: day === keys.activeDay ? 0 : -1,
    onFocus: () => keys.onEventFocus(day)
  })
  const firstDay = days[0]
  const allDay = (day: number): CalendarEvent[] => events.filter((e) => e.allDay && onDay(e, day))
  const hasAllDay = days.some((d) => allDay(d).length > 0)

  // The earliest hour a meeting on screen starts, so early meetings aren't above the visible part
  const earliest = Math.min(
    24,
    ...events
      .filter((e) => !e.allDay && days.some((d) => onDay(e, d)))
      .map((e) => (days.some((d) => isSameDay(d, e.start)) ? new Date(e.start).getHours() : 0))
  )

  // Start around the working day, or earlier for an early meeting or an hour before now
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const today = days.find((d) => isSameDay(d, now))
    let hour = Math.min(8, earliest)
    if (today) hour = Math.min(hour, Math.max(0, new Date(now).getHours() - 1))
    el.scrollTop = hour * HOUR_PX - 8
    // Only when the shown days or the earliest meeting change, not every minute
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstDay, days.length, earliest])

  const columns = { gridTemplateColumns: `56px repeat(${days.length}, minmax(0, 1fr))` }
  return (
    <div className="cal-time" ref={keys.root} onKeyDown={keys.onKeyDown}>
      <span id={hint} className="sr-only">
        {t('calendar.grid.hint')}
      </span>
      <div className="cal-days" style={columns}>
        {weeks ? (
          <span className="cal-weeknum" title={t('sidebar.weekN', { week: weekNumberOf(days[0]) })}>
            {t('view.weekShortN', { week: weekNumberOf(days[0]) })}
          </span>
        ) : (
          <span />
        )}
        {days.map((d) => (
          <button
            key={d}
            className={`cal-day-head${isSameDay(d, now) ? ' today' : ''}`}
            title={t('view.showDay')}
            onClick={() => {
              usePrefs.getState().set({ calendarView: 'day' })
              setCalendarDate(accountId, d)
            }}
          >
            <span>{new Date(d).toLocaleDateString(dateLocale(), { weekday: 'short' })}</span>
            <b>{new Date(d).getDate()}</b>
          </button>
        ))}
      </div>
      {hasAllDay && (
        <div className="cal-allday" style={columns}>
          <span className="cal-allday-label">{t('view.allDay')}</span>
          {days.map((d) => (
            <div
              key={d}
              data-day={d}
              className={`cal-allday-cell${drag.preview?.event.allDay && previewOn(drag.preview, d, addDays(d, 1)) ? ' drop-target' : ''}`}
              title={changes ? t('view.newAllDay') : undefined}
              onClick={(e) => {
                if (changes && e.target === e.currentTarget) newEvent(accountId, d, addDays(d, 1), true)
              }}
              onContextMenu={(e) => e.target === e.currentTarget && onSlotMenu(e, d, true)}
            >
              {allDay(d).map((e) => (
                <button
                  key={e.id}
                  {...reach(e, d)}
                  className={`${eventClass(e, selected, cutId, drag)} chip`}
                  style={{ ['--c' as string]: colorOf(calendars, e) }}
                  title={eventTitle(e, calendars, drag)}
                  onPointerDown={(ev) => drag.press(ev, e, 'move', 'day')}
                  onClick={() => openItem(accountId, e)}
                  onContextMenu={(ev) => onEventMenu(ev, e)}
                >
                  <PrivacyMark event={e} calendars={calendars} />
                  {e.title}
                  <EndGrip drag={drag} event={e} day={d} />
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
      <div className="cal-scroll" ref={scroller}>
        <div className="cal-grid" style={{ ...columns, height: 24 * HOUR_PX }}>
          <div className="cal-hours">
            {Array.from({ length: 23 }, (_, i) => (
              <span key={i} style={{ top: (i + 1) * HOUR_PX }}>
                {formatTime(new Date(2000, 0, 1, i + 1).getTime())}
              </span>
            ))}
          </div>
          {days.map((d) => (
            <div
              key={d}
              data-day={d}
              className={`cal-col${isSameDay(d, now) ? ' today' : ''}`}
              {...(changes ? dropToCalendar(accountId, (e) => halfHourAt(e, d), false) : {})}
              onClick={(e) => {
                if (e.target !== e.currentTarget || !changes) return
                // The half hour that was clicked, an hour long
                const start = halfHourAt(e, d)
                newEvent(accountId, start, start + 3_600_000, false)
              }}
              onContextMenu={(e) => e.target === e.currentTarget && onSlotMenu(e, halfHourAt(e, d), false)}
            >
              {d === keys.activeDay && (
                <div
                  data-cursor=""
                  className="cal-cursor"
                  tabIndex={0}
                  role="button"
                  aria-label={cursorLabel('time', keys.cursor)}
                  aria-describedby={hint}
                  style={{ top: ((keys.cursor - d) / 3_600_000) * HOUR_PX, height: HOUR_PX / 2 }}
                />
              )}
              {layoutDay(events, d).map((p) => (
                <button
                  key={p.event.id}
                  {...reach(p.event, d)}
                  onContextMenu={(ev) => onEventMenu(ev, p.event)}
                  onPointerDown={(ev) => drag.press(ev, p.event, 'move', 'time')}
                  className={`${eventClass(p.event, selected, cutId, drag)}${p.lanes >= 3 || days.length > 5 ? ' narrow' : ''}`}
                  style={{
                    ['--c' as string]: colorOf(calendars, p.event),
                    top: (p.top / 60) * HOUR_PX,
                    height: Math.max(18, (p.height / 60) * HOUR_PX - 2),
                    left: `calc(${(p.lane / p.lanes) * 100}% + 2px)`,
                    width: `calc(${100 / p.lanes}% - 5px)`
                  }}
                  title={eventTitle(p.event, calendars, drag)}
                  onClick={() => openItem(accountId, p.event)}
                >
                  <b>
                    <PrivacyMark event={p.event} calendars={calendars} />
                    {p.event.title}
                  </b>
                  {/* Not saved: Retry and Edit take the time's place */}
                  {p.height >= 40 && jobOf(p.event)?.state !== 'failed' && (
                    <span className="cal-event-time">{formatEventTime(p.event)}</span>
                  )}
                  <JobLine event={p.event} short={p.height < 64} />
                  {p.event.talkToken && <Video size={12} className="cal-event-call" />}
                  {readOnlyShare(calendars, p.event) && <Lock size={11} className="cal-event-lock" />}
                  {drag.movable(p.event) && (
                    <>
                      {p.event.start >= d && (
                        <span
                          className="cal-resize top"
                          title={t('view.dragStart')}
                          onPointerDown={(ev) => drag.press(ev, p.event, 'start', 'time')}
                        />
                      )}
                      {p.event.end <= addDays(d, 1) && (
                        <span
                          className="cal-resize bottom"
                          title={t('view.dragEnd')}
                          onPointerDown={(ev) => drag.press(ev, p.event, 'end', 'time')}
                        />
                      )}
                    </>
                  )}
                </button>
              ))}
              {drag.preview && !drag.preview.event.allDay && previewOn(drag.preview, d, addDays(d, 1)) && (
                <DragGhost preview={drag.preview} day={d} calendars={calendars} />
              )}
              {isSameDay(d, now) && (
                <div className="cal-now" style={{ top: ((now - startOfDay(now)) / 3_600_000) * HOUR_PX }} />
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

/** On an event being saved: what's being done; on one that couldn't be: Retry and Edit */
function JobLine({ event, short }: { event: CalendarEvent; short: boolean }) {
  const { t } = useTranslation(['calendar', 'common'])
  const job = useEventJobs((s) => saveFor(s.jobs, event.id))
  if (!job) return null
  if (job.state === 'failed')
    return (
      <span className="cal-event-job failed" title={short ? t('view.notSaved') : undefined}>
        {/* A short event has room for the buttons only: its red edge says it */}
        {!short && <span>{t('view.notSaved')}</span>}
        <span className="cal-job-actions">
          {[
            [t('common:actions.retry'), <RotateCcw size={11} key="i" />, () => retrySave(job.id)] as const,
            [t('common:actions.edit'), <Pencil size={11} key="i" />, () => editSave(job.id)] as const
          ].map(([label, icon, run]) => (
            <span
              key={label}
              role="button"
              tabIndex={0}
              title={short ? label : undefined}
              aria-label={label}
              className="cal-job-btn"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                run()
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return
                e.preventDefault()
                e.stopPropagation()
                run()
              }}
            >
              {/* A short event has room for their icons */}
              {short ? icon : label}
            </span>
          ))}
        </span>
      </span>
    )
  const people = event.attendees.filter((a) => !a.isMe && !a.resource).length
  return (
    <span className="cal-event-job">
      <span className="spinner tiny" aria-hidden />
      {job.step === 'files'
        ? t('view.jobFiles')
        : job.step === 'talk'
          ? t('view.jobTalk')
          : people
            ? t('view.jobInviting', { count: people })
            : t('view.saving')}
    </span>
  )
}

/** The end of an event in the month or the all-day row, on its last day: dragged, it ends on another day */
function EndGrip({ drag, event, day }: { drag: EventDrag; event: CalendarEvent; day: number }) {
  const { t } = useTranslation('calendar')
  if (!drag.movable(event) || lastDayOf(event) !== day) return null
  return (
    <span
      className="cal-resize end"
      title={t('view.dragLastDay')}
      onPointerDown={(ev) => drag.press(ev, event, 'end', 'day')}
    />
  )
}

/** A repeating event dropped at another time: only this occurrence, or all of them? */
function DropQuestion({ drag }: { drag: EventDrag }) {
  const { t } = useTranslation(['calendar', 'common'])
  const q = drag.question
  if (!q) return null
  return (
    <Popover
      anchor={{ x: q.x, y: q.y + 8 }}
      onClose={() => drag.answer(null)}
      className="popover cal-drop-ask"
      role="dialog"
    >
      <p className="cal-drop-ask-title">{q.resize ? t('view.changeRepeating') : t('view.moveRepeating')}</p>
      <div className="cal-drop-ask-buttons">
        <button className="btn btn-primary small" autoFocus onClick={() => drag.answer('this')}>
          {t('panel.thisOne')}
        </button>
        <button className="btn btn-tertiary small" onClick={() => drag.answer('all')}>
          {t('panel.allOfThem')}
        </button>
        <button className="btn small" onClick={() => drag.answer(null)}>
          {t('common:actions.cancel')}
        </button>
      </div>
    </Popover>
  )
}

/** Where the event being dragged would go, on one day of the hours grid */
function DragGhost({
  preview,
  day,
  calendars
}: {
  preview: DragPreview
  day: number
  calendars: Record<string, CalendarInfo>
}) {
  const from = Math.max(preview.start, day)
  const to = Math.min(preview.end, addDays(day, 1))
  const at = { ...preview.event, start: preview.start, end: preview.end }
  return (
    <div
      className="cal-event cal-drag-ghost"
      aria-hidden
      style={{
        ['--c' as string]: colorOf(calendars, preview.event),
        top: ((from - day) / 3_600_000) * HOUR_PX,
        height: Math.max(18, ((to - from) / 3_600_000) * HOUR_PX - 2)
      }}
    >
      <b>{preview.event.title}</b>
      <span className="cal-event-time">{formatEventTime(at)}</span>
    </div>
  )
}

/**
 * Dropping something from another part on a day or a time: a new event there, from a mail (its subject, the
 * sender invited), a message, a file or a person (invited)
 */
function dropToCalendar(
  accountId: string,
  at: (e: React.DragEvent<HTMLElement>) => number,
  allDay: boolean
): Pick<React.HTMLAttributes<HTMLElement>, 'onDragOver' | 'onDragLeave' | 'onDrop'> {
  const takes = (e: React.DragEvent): boolean => draggedKinds(e.dataTransfer.types).length > 0
  return {
    onDragOver: (e) => {
      if (!takes(e)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      e.currentTarget.classList.add('drop-target')
    },
    onDragLeave: (e) => {
      if (e.target === e.currentTarget) e.currentTarget.classList.remove('drop-target')
    },
    onDrop: (e) => {
      e.currentTarget.classList.remove('drop-target')
      const item = droppedItem(e, ['mail', 'message', 'file', 'person'])
      if (!item) return
      e.preventDefault()
      eventFromDrop(accountId, item, at(e), allDay)
    }
  }
}

/** The start of the half hour under the mouse in a day's column */
function halfHourAt(e: React.MouseEvent<HTMLElement> | React.DragEvent<HTMLElement>, day: number): number {
  const y = e.clientY - e.currentTarget.getBoundingClientRect().top
  return day + Math.floor((y / HOUR_PX) * 2) * 30 * 60_000
}

/** Opens the new-event dialog at a time, in calendars the user can write to */
function newEvent(accountId: string, start: number, end: number, allDay: boolean): void {
  setApp({ modal: { type: 'event-edit', accountId, start, end, allDay } })
}

const MONTH_CHIPS = 3

function MonthGrid({
  accountId,
  date,
  days,
  events,
  calendars,
  selected,
  cutId,
  changes,
  onEventMenu,
  onSlotMenu,
  onEventMenuAt,
  onSlotMenuAt,
  drag
}: GridProps & { date: number }) {
  const { t } = useTranslation('calendar')
  const now = useNow()
  const hint = useId()
  const keys = useGridKeys({
    accountId,
    kind: 'month',
    days,
    events,
    changes,
    skipWeekends: false,
    onEventMenuAt,
    onSlotMenuAt
  })
  const weeks = usePrefs((s) => s.calendarWeekNumbers)
  const showWeek = (d: number): void => {
    usePrefs.getState().set({ calendarView: 'week' })
    setCalendarDate(accountId, d)
  }
  const month = new Date(date).getMonth()
  const showDay = (d: number): void => {
    usePrefs.getState().set({ calendarView: 'day' })
    setCalendarDate(accountId, d)
  }
  return (
    <div className={`cal-month${weeks ? ' weeks' : ''}`} ref={keys.root} onKeyDown={keys.onKeyDown}>
      <span id={hint} className="sr-only">
        {t('calendar.grid.hintMonth')}
      </span>
      <div className="cal-month-head">
        {weeks && <span className="cal-weeknum">{t('sidebar.weekShort')}</span>}
        {days.slice(0, 7).map((d) => (
          <span key={d}>{new Date(d).toLocaleDateString(dateLocale(), { weekday: 'short' })}</span>
        ))}
      </div>
      <div className="cal-month-grid">
        {days.map((d, i) => {
          const dayEvents = events
            .filter((e) => onDay(e, d))
            .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start - b.start)
          return (
            <Fragment key={d}>
              {weeks && i % 7 === 0 && (
                <button className="cal-month-week" title={t('view.showWeek')} onClick={() => showWeek(d)}>
                  {weekNumberOf(d)}
                </button>
              )}
              <div
                data-day={d}
                {...(d === keys.activeDay
                  ? {
                      'data-cursor': '',
                      tabIndex: 0,
                      role: 'button',
                      'aria-label': t('calendar.grid.dayEvents', {
                        day: cursorLabel('month', d),
                        count: dayEvents.length
                      }),
                      'aria-describedby': hint
                    }
                  : {})}
                className={`cal-month-cell${new Date(d).getMonth() !== month ? ' other' : ''}${isSameDay(d, now) ? ' today' : ''}${previewOn(drag.preview, d, addDays(d, 1)) ? ' drop-target' : ''}`}
                {...(mayChange(calendarAccess(accountId)) ? dropToCalendar(accountId, () => d, true) : {})}
                onContextMenu={(e) => e.target === e.currentTarget && onSlotMenu(e, d, true)}
              >
                <button
                  className="cal-month-day"
                  title={t('view.showDay')}
                  tabIndex={d === keys.activeDay ? 0 : -1}
                  onClick={() => showDay(d)}
                >
                  {new Date(d).getDate()}
                </button>
                {dayEvents.slice(0, MONTH_CHIPS).map((e) => (
                  <button
                    key={e.id}
                    data-event-id={e.id}
                    tabIndex={d === keys.activeDay ? 0 : -1}
                    onFocus={() => keys.onEventFocus(d)}
                    className={`${eventClass(e, selected, cutId, drag)} chip${e.allDay ? '' : ' timed'}`}
                    style={{ ['--c' as string]: colorOf(calendars, e) }}
                    title={eventTitle(e, calendars, drag)}
                    onPointerDown={(ev) => drag.press(ev, e, 'move', 'day')}
                    onClick={() => openItem(accountId, e)}
                    onContextMenu={(ev) => onEventMenu(ev, e)}
                  >
                    {!e.allDay && <span className="cal-chip-time">{formatTime(Math.max(e.start, d))}</span>}
                    <PrivacyMark event={e} calendars={calendars} />
                    {e.title}
                    <EndGrip drag={drag} event={e} day={d} />
                  </button>
                ))}
                {dayEvents.length > MONTH_CHIPS && (
                  <button
                    className="cal-more"
                    tabIndex={d === keys.activeDay ? 0 : -1}
                    onClick={() => showDay(d)}
                  >
                    {t('view.more', { count: dayEvents.length - MONTH_CHIPS })}
                  </button>
                )}
              </div>
            </Fragment>
          )
        })}
      </div>
    </div>
  )
}

function Agenda({
  accountId,
  days,
  events,
  calendars,
  selected,
  cutId,
  onEventMenu,
  onEventMenuAt
}: GridProps) {
  const { t } = useTranslation('calendar')
  const now = useNow()
  const groups = days
    .map((d) => ({
      day: d,
      events: events
        .filter((e) => onDay(e, d) && !(isSameDay(d, now) && e.end <= now && !e.allDay))
        .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start - b.start)
    }))
    .filter((g) => g.events.length)
  if (!groups.length) {
    return (
      <div className="empty-state">
        <h2>
          {t('view.agendaEmpty', { count: Math.round((days[days.length - 1] - days[0]) / DAY_MS) + 1 })}
        </h2>
        <p>{t('view.agendaEmptyHelp')}</p>
      </div>
    )
  }
  return (
    <div className="cal-agenda">
      {groups.map((g) => (
        <section key={g.day} className="cal-agenda-day">
          <h3 className={isSameDay(g.day, now) ? 'today' : ''}>
            {isSameDay(g.day, now)
              ? t('view.today')
              : new Date(g.day).toLocaleDateString(dateLocale(), {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long'
                })}
          </h3>
          {g.events.map((e) => {
            const live = e.start - 10 * 60_000 <= now && now < e.end
            return (
              <div
                key={e.id}
                className={`cal-agenda-row${e.id === selected ? ' selected' : ''}${e.id === cutId ? ' cut' : ''}${jobOf(e) ? ` job-${jobOf(e)?.state}` : ''}`}
                tabIndex={0}
                role="button"
                onClick={() => openItem(accountId, e)}
                onContextMenu={(ev) => onEventMenu(ev, e)}
                onKeyDown={(ev) => {
                  if (ev.target !== ev.currentTarget) return
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault()
                    openItem(accountId, e)
                  } else if (ev.key === 'ContextMenu' || (ev.shiftKey && ev.key === 'F10')) {
                    ev.preventDefault()
                    const r = ev.currentTarget.getBoundingClientRect()
                    onEventMenuAt(e, { x: r.left + 24, y: r.top + r.height / 2 })
                  }
                }}
              >
                <span className="cal-agenda-time">{formatEventTime(e)}</span>
                <span className="cal-dot" style={{ background: colorOf(calendars, e) }} />
                <span className="cal-agenda-title">
                  <b className={e.myAnswer === 'DECLINED' ? 'declined' : ''}>
                    <PrivacyMark event={e} calendars={calendars} />
                    {e.title}
                  </b>
                  {e.myAnswer === 'NEEDS-ACTION' && (
                    <span className="cal-badge">{t('view.notAnswered')}</span>
                  )}
                  {placeOf(e) && (
                    <span className="sub">
                      <Linkified text={placeOf(e)!} />
                    </span>
                  )}
                </span>
                {e.talkToken && live && (
                  <button
                    className="cal-join"
                    onClick={(ev) => {
                      ev.stopPropagation()
                      joinEventCall(accountId, e)
                    }}
                  >
                    <Video size={13} /> {t('sidebar.join')}
                  </button>
                )}
              </div>
            )
          })}
        </section>
      ))}
    </div>
  )
}
