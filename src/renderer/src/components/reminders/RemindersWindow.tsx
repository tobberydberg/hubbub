import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { BellRing, MapPin, Video } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { defaultMiniPosition } from '@renderer/calls/mini'
import {
  canSnoozeToStart,
  SNOOZE_MINUTES,
  type ReminderItem,
  type SnoozeChoice
} from '@renderer/lib/event-reminders'
import { usePrefs } from '@renderer/store/prefs'
import { useReminders } from '@renderer/store/reminders'
import {
  dismissAllReminders,
  dismissReminder,
  joinReminder,
  openReminder,
  placeText,
  snoozeReminder,
  useRevealReminders,
  whenText
} from '@renderer/sync/event-reminders'
import { PortalDocument } from '../common/Menu'
import { adoptStyles } from '../calls/CallPopout'

// The Reminders window, like Outlook's: event reminders that are due, each with Snooze, Dismiss and Open
// (and Join for a meeting with a call), until each is handled. It is a small window of its own that floats
// over other apps (main/reminders-window.ts), so a reminder can't be missed while you work elsewhere and
// doesn't go away by itself like a notification banner. Like the mini call window it is a child window of
// this page that React draws into. Closed by hand (Cmd/Ctrl+W) it stays away until the next reminder.

const FRAME_NAME = 'hubbub-reminders'
const WIDTH = 360
/** The header and each reminder, for the window's height; more than MAX_SHOWN scroll */
const HEADER = 44
const ROW = 118
const SNOOZE_ROW = 40
const MAX_SHOWN = 4

let current: Window | null = null

/** Where the Reminders window is while it's open, so the incoming call window can keep clear of it */
export function remindersWindowBounds(): { x: number; y: number; width: number; height: number } | null {
  if (!current || current.closed) return null
  return { x: current.screenX, y: current.screenY, width: current.outerWidth, height: current.outerHeight }
}

export function RemindersWindow() {
  const items = useReminders((s) => s.items)
  const style = usePrefs((s) => s.eventReminderStyle)
  const on = usePrefs((s) => s.eventReminders)
  const reveal = useRevealReminders((s) => s.at)
  const [closedAt, setClosedAt] = useState<number | null>(null)
  // A reminder newer than the closing, or a click on a reminder's notification, opens it again
  const newest = items.reduce((m, x) => Math.max(m, x.alarmAt), 0)
  const closed = closedAt !== null && newest <= closedAt && reveal <= closedAt
  if (!on || style !== 'window' || !items.length || closed) return null
  return <ReminderFrame items={items} reveal={reveal} onClosedByHand={() => setClosedAt(Date.now())} />
}

function ReminderFrame({
  items,
  reveal,
  onClosedByHand
}: {
  items: ReminderItem[]
  reveal: number
  onClosedByHand: () => void
}) {
  const [win, setWin] = useState<Window | null>(null)
  const [container, setContainer] = useState<HTMLElement | null>(null)
  const [snoozing, setSnoozing] = useState<string | null>(null)
  const closedByHand = useRef(onClosedByHand)
  closedByHand.current = onClosedByHand

  useEffect(() => {
    const scr = window.screen as Screen & { availLeft: number; availTop: number }
    const corner = defaultMiniPosition(scr, WIDTH, scr.availHeight)
    const at = usePrefs.getState().remindersPos ?? { x: corner.x, y: scr.availTop + 24 }
    const w = window.open(
      'about:blank',
      FRAME_NAME,
      `left=${at.x},top=${at.y},width=${WIDTH},height=${HEADER + ROW}`
    )
    if (!w) return
    current = w
    adoptStyles(w.document)
    w.document.title = document.title
    w.document.body.className = 'reminders-body'
    const el = w.document.createElement('div')
    el.className = 'reminders-root'
    w.document.body.appendChild(el)
    let closing = false
    const remember = (): void => {
      if (w.closed) return
      const pos = { x: w.screenX, y: w.screenY }
      const start = usePrefs.getState().remindersPos ?? at
      if (pos.x !== start.x || pos.y !== start.y) usePrefs.getState().set({ remindersPos: pos })
    }
    const timer = setInterval(remember, 1000)
    const onClose = (): void => {
      if (!closing) closedByHand.current()
    }
    w.addEventListener('pagehide', onClose)
    setWin(w)
    setContainer(el)
    return () => {
      closing = true
      clearInterval(timer)
      remember()
      w.removeEventListener('pagehide', onClose)
      w.close()
      if (current === w) current = null
    }
  }, [])

  // As tall as its reminders
  const height = HEADER + Math.min(items.length, MAX_SHOWN) * ROW + (snoozing ? SNOOZE_ROW : 0)
  useEffect(() => {
    if (win && !win.closed) win.resizeTo(WIDTH, height)
  }, [win, height])

  // A click on a reminder's notification brings it forward
  useEffect(() => {
    if (reveal && win && !win.closed) win.focus()
  }, [reveal, win])

  return container
    ? createPortal(
        <PortalDocument.Provider value={container.ownerDocument}>
          <RemindersList items={items} snoozing={snoozing} setSnoozing={setSnoozing} />
        </PortalDocument.Provider>,
        container
      )
    : null
}

/** Re-renders every half minute, for "in 5 minutes" */
function useNow(): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

export function RemindersList({
  items,
  snoozing,
  setSnoozing
}: {
  items: ReminderItem[]
  snoozing: string | null
  setSnoozing: (key: string | null) => void
}) {
  const { t } = useTranslation('notices')
  const now = useNow()
  return (
    <div className="reminders" role="region" aria-label={t('notify.reminders.title')}>
      <div className="reminders-head">
        <BellRing size={16} aria-hidden="true" />
        <span className="reminders-title">{t('notify.reminders.count', { count: items.length })}</span>
        {items.length > 1 && (
          <button className="reminders-link" onClick={dismissAllReminders}>
            {t('notify.reminders.dismissAll')}
          </button>
        )}
      </div>
      <ul className="reminders-list">
        {items.map((item) => (
          <Reminder
            key={item.key}
            item={item}
            now={now}
            snoozing={snoozing === item.key}
            setSnoozing={(on) => setSnoozing(on ? item.key : null)}
          />
        ))}
      </ul>
    </div>
  )
}

function Reminder({
  item,
  now,
  snoozing,
  setSnoozing
}: {
  item: ReminderItem
  now: number
  snoozing: boolean
  setSnoozing: (on: boolean) => void
}) {
  const { t } = useTranslation(['notices', 'common'])
  const when = whenText(item, now)
  const started = item.start !== undefined && item.start <= now
  const place = placeText(item)
  const joinable = !!item.talkToken || !!item.meetingUrl
  const snooze = (choice: SnoozeChoice): void => {
    setSnoozing(false)
    snoozeReminder(item, choice)
  }
  return (
    <li className="reminder">
      <div className="reminder-top">
        <span className="reminder-title" title={item.title}>
          {item.title}
        </span>
        {when && <span className={`reminder-when${started ? ' started' : ''}`}>{when}</span>}
      </div>
      {place && (
        <div className="reminder-place" title={place}>
          {(item.location || item.meetingService) && <MapPin size={12} aria-hidden="true" />}
          <span>{place}</span>
        </div>
      )}
      {snoozing ? (
        <div className="reminder-actions" role="group" aria-label={t('notify.reminders.snoozeFor')}>
          {SNOOZE_MINUTES.map((m) => (
            <button key={m} className="reminder-chip" onClick={() => snooze(m)}>
              {m === 60 ? t('notify.reminders.hour') : t('notify.reminders.minutes', { count: m })}
            </button>
          ))}
          {canSnoozeToStart(item, now) && (
            <button className="reminder-chip" onClick={() => snooze('start')}>
              {t('notify.reminders.untilStart')}
            </button>
          )}
          <button className="reminder-chip quiet" onClick={() => setSnoozing(false)}>
            {t('common:actions.cancel')}
          </button>
        </div>
      ) : (
        <div className="reminder-actions">
          {joinable && (
            <button
              className="reminder-btn primary"
              title={
                item.meetingService
                  ? t('notify.reminders.joinIn', { service: item.meetingService })
                  : undefined
              }
              onClick={() => joinReminder(item)}
            >
              <Video size={14} aria-hidden="true" />
              {t('notify.reminders.join')}
            </button>
          )}
          <button className="reminder-btn" onClick={() => openReminder(item)}>
            {t('notify.reminders.open')}
          </button>
          <button className="reminder-btn" onClick={() => setSnoozing(true)}>
            {t('notify.reminders.snooze')}
          </button>
          <button className="reminder-btn" onClick={() => dismissReminder(item)}>
            {t('notify.reminders.dismiss')}
          </button>
        </div>
      )}
    </li>
  )
}
