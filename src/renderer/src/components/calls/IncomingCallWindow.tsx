import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Phone, PhoneOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { RoomType } from '@shared/talk-types'
import {
  INCOMING_WIDTH,
  incomingHead,
  incomingWindowHeight,
  incomingWindowPosition,
  incomingWindowWanted,
  useIncomingWindow
} from '@renderer/calls/incoming-window'
import { dismissIncoming } from '@renderer/calls/ringing'
import { useApp } from '@renderer/store/app'
import { useCall, type IncomingCall } from '@renderer/store/call'
import { usePrefs } from '@renderer/store/prefs'
import { PortalDocument } from '../common/Menu'
import { remindersWindowBounds } from '../reminders/RemindersWindow'
import { RoomIcon } from '../sidebar/Sidebar'
import { adoptStyles } from './CallPopout'
import { joinIncoming, useIncomingText } from './IncomingCalls'

// The incoming call window, like Microsoft Teams': while a call rings and Hubbub's window isn't in front
// (hidden, minimised, behind another app or on another desktop), the call shows in a small window on top of
// everything, with Join and Decline, until it's answered or ends. With Hubbub in front the popup in its
// window shows it instead (IncomingCalls). Settings → Notifications can leave it to the notification.
//
// Like the Reminders window it is a child window of this page that React draws into; the main process makes
// it float, keeps it out of your own screen share, and shows it without taking the focus
// (incoming-call-window.ts). Closed by hand (Cmd/Ctrl+W) it stays away until the next call.

const FRAME_NAME = 'hubbub-incoming-call'
/** How often Hubbub's window is looked at for the focus */
const POLL = 400

export function IncomingCallWindow() {
  const incoming = useCall((s) => s.incoming)
  const style = usePrefs((s) => s.incomingCallStyle)
  const ringing = style !== 'notification' && incoming.length > 0
  const [mainFocused, setMainFocused] = useState(true)
  const [closedAt, setClosedAt] = useState<number | null>(null)

  useEffect(() => {
    if (!ringing) return
    const look = (): void => setMainFocused(document.hasFocus())
    look()
    const timer = setInterval(look, POLL)
    window.addEventListener('focus', look)
    window.addEventListener('blur', look)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', look)
      window.removeEventListener('blur', look)
    }
  }, [ringing])

  // A call newer than the closing opens it again
  const newest = incoming.reduce((m, c) => Math.max(m, c.since), 0)
  const wanted = incomingWindowWanted({
    style,
    ringing: incoming.length,
    mainFocused,
    closedByHand: closedAt !== null && newest <= closedAt
  })
  if (!wanted) return null
  return <CallFrame calls={incoming} onClosedByHand={() => setClosedAt(Date.now())} />
}

/** Opens the window where it was left, draws the calls into it, and remembers where it's dragged */
function CallFrame({ calls, onClosedByHand }: { calls: IncomingCall[]; onClosedByHand: () => void }) {
  const [win, setWin] = useState<Window | null>(null)
  const [container, setContainer] = useState<HTMLElement | null>(null)
  const closedByHand = useRef(onClosedByHand)
  closedByHand.current = onClosedByHand
  const height = incomingWindowHeight(calls.length)
  const firstHeight = useRef(height)

  useEffect(() => {
    const scr = window.screen as Screen & { availLeft: number; availTop: number }
    const h = firstHeight.current
    const at = incomingWindowPosition(scr, usePrefs.getState().incomingCallPos, remindersWindowBounds(), h)
    const w = window.open(
      'about:blank',
      FRAME_NAME,
      `left=${at.x},top=${at.y},width=${INCOMING_WIDTH},height=${h}`
    )
    if (!w) return
    adoptStyles(w.document)
    w.document.title = document.title
    w.document.body.className = 'icw-body'
    const el = w.document.createElement('div')
    el.className = 'icw-root'
    w.document.body.appendChild(el)
    useIncomingWindow.setState({ open: true })
    let closing = false
    const remember = (): void => {
      if (w.closed) return
      const pos = { x: w.screenX, y: w.screenY }
      const start = usePrefs.getState().incomingCallPos ?? at
      if (pos.x !== start.x || pos.y !== start.y) usePrefs.getState().set({ incomingCallPos: pos })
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
      useIncomingWindow.setState({ open: false })
    }
  }, [])

  // As tall as its calls
  useEffect(() => {
    if (win && !win.closed) win.resizeTo(INCOMING_WIDTH, height)
  }, [win, height])

  return container
    ? createPortal(
        <PortalDocument.Provider value={container.ownerDocument}>
          <IncomingCallList calls={calls} />
        </PortalDocument.Provider>,
        container
      )
    : null
}

function IncomingCallList({ calls }: { calls: IncomingCall[] }) {
  const { t } = useTranslation('calls')
  const first = calls[0]
  const direct = useApp(
    (s) => !first || s.accounts[first.accountId]?.rooms[first.token]?.type === RoomType.OneToOne
  )
  const head = incomingHead(calls.length, direct)
  // The newest on top
  const newest = [...calls].sort((a, b) => b.since - a.since)
  return (
    <div className="icw">
      <div className="icw-head">
        <Phone size={12} aria-hidden="true" />
        <span>
          {head === 'count'
            ? t('incomingWindow.count', { count: calls.length })
            : head === 'started'
              ? t('incomingWindow.started')
              : t('incomingWindow.incoming')}
        </span>
      </div>
      {calls.length === 1 ? (
        <OneCall call={calls[0]} />
      ) : (
        <ul className="icw-list">
          {newest.map((c) => (
            <CallRow key={`${c.accountId}/${c.token}`} call={c} />
          ))}
        </ul>
      )}
    </div>
  )
}

/** Join brings Hubbub forward, to the call and its conversation */
function join(call: IncomingCall): void {
  joinIncoming(call)
  void window.hubbub.app.focusWindow()
}

/** A conversation's picture big enough to see, or its icon in a circle */
function CallerIcon({ call, size }: { call: IncomingCall; size: number }) {
  const room = useApp((s) => s.accounts[call.accountId]?.rooms[call.token])
  if (!room) return null
  const picture = room.type === RoomType.OneToOne || room.isCustomAvatar
  return (
    <span className={`icw-avatar${picture ? '' : ' icon'}`} style={{ width: size, height: size }}>
      <RoomIcon accountId={call.accountId} room={room} size={picture ? size - 2 : Math.round(size / 2)} />
    </span>
  )
}

function OneCall({ call }: { call: IncomingCall }) {
  const { t } = useTranslation('calls')
  const text = useIncomingText(call)
  if (!text) return null
  return (
    <div className="icw-one" role="alertdialog" aria-label={text.label}>
      <div className="icw-who">
        <CallerIcon call={call} size={40} />
        <div className="icw-text">
          <div className="icw-title" title={text.title}>
            {text.title}
          </div>
          <div className="icw-sub" title={text.sub}>
            {text.sub}
          </div>
        </div>
      </div>
      <div className="icw-actions">
        <button className="icw-btn decline" onClick={() => dismissIncoming(call.accountId, call.token)}>
          <PhoneOff size={16} aria-hidden="true" />
          {t('incoming.decline')}
        </button>
        <button className="icw-btn join" title={t('callButton.join')} onClick={() => join(call)}>
          <Phone size={16} aria-hidden="true" />
          {t('incoming.join')}
        </button>
      </div>
    </div>
  )
}

function CallRow({ call }: { call: IncomingCall }) {
  const { t } = useTranslation('calls')
  const text = useIncomingText(call)
  if (!text) return null
  return (
    <li className="icw-row" role="alertdialog" aria-label={text.label}>
      <CallerIcon call={call} size={28} />
      <div className="icw-text">
        <div className="icw-title" title={text.title}>
          {text.title}
        </div>
        <div className="icw-sub" title={text.sub}>
          {text.sub}
        </div>
      </div>
      <button
        className="icw-round decline"
        aria-label={t('incoming.decline')}
        title={t('incoming.decline')}
        onClick={() => dismissIncoming(call.accountId, call.token)}
      >
        <PhoneOff size={16} aria-hidden="true" />
      </button>
      <button
        className="icw-round join"
        aria-label={t('incoming.join')}
        title={t('callButton.join')}
        onClick={() => join(call)}
      >
        <Phone size={16} aria-hidden="true" />
      </button>
    </li>
  )
}
