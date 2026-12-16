import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Hand, Maximize2, Mic, MicOff, MonitorOff, PhoneOff, Video, VideoOff, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  callStream,
  leaveCall,
  setCallExpanded,
  setHandRaised,
  setMuted,
  setVideo,
  setVisibleVideos,
  toggleScreenShare
} from '@renderer/calls/call'
import {
  MINI_HEIGHT,
  MINI_WIDTH,
  defaultMiniPosition,
  dismissMini,
  dismissalAfter,
  miniSpeaker,
  miniWanted,
  type Dismissal
} from '@renderer/calls/mini'
import { callWindow, callWindowFocused } from '@renderer/calls/popout-window'
import { roomTitle } from '@renderer/lib/rooms'
import { hasFeature, useApp } from '@renderer/store/app'
import { useCall, type ActiveCall } from '@renderer/store/call'
import { usePrefs } from '@renderer/store/prefs'
import { Avatar } from '../common/Avatar'
import { PortalDocument } from '../common/Menu'
import { adoptStyles } from './CallPopout'
import { useElapsed } from './useElapsed'
import { VideoStream } from './VideoStream'

// The mini call window, like Microsoft Teams': while you're in a call and Hubbub's window with it isn't in
// front (hidden, minimised, or another app has the focus), a small window on top of everything shows who
// is talking with the main buttons, and goes away when the call is in front again. Its × (or Cmd/Ctrl+W)
// hides it without leaving the call, until you've really been back in Hubbub (see dismissalAfter in mini.ts).
// Settings → Chat and calls switches it off.
//
// Like the popped-out call it is a child window of this page that React draws into, so it plays the
// call's video directly: the media stays with this page and nothing is copied or reconnected. The main
// process makes it float, keeps it out of your own screen share, and shows it without taking the focus
// (calls.ts).

const FRAME_NAME = 'hubbub-call-mini'
/** How often the windows' focus and visibility are looked at */
const POLL = 400

export function CallMini() {
  const call = useCall((s) => s.active)
  const enabled = usePrefs((s) => s.callMiniWindow)
  const inCall = !!call && call.status !== 'connecting'
  const poppedOut = !!call?.poppedOut
  const [wanted, setWanted] = useState(false)
  // Hidden by hand: away until you've been back in the main window or the popped-out call for a moment
  const dismissed = useRef<Dismissal | null>(null)

  useEffect(() => {
    if (!inCall || !enabled) {
      // Hiding it was for that call
      if (!inCall) dismissed.current = null
      setWanted(false)
      return
    }
    const look = (): void => {
      const mainFocused = document.hasFocus()
      const popoutFocused = callWindowFocused()
      if (dismissed.current) {
        dismissed.current = dismissalAfter(dismissed.current, { mainFocused, popoutFocused }, Date.now())
      }
      const popout = callWindow()
      setWanted(
        miniWanted({
          enabled,
          inCall,
          mainFocused,
          poppedOut,
          popoutShown: !!popout && popout.document.visibilityState === 'visible',
          popoutFocused,
          dismissed: dismissed.current !== null
        })
      )
    }
    look()
    const timer = setInterval(look, POLL)
    window.addEventListener('focus', look)
    window.addEventListener('blur', look)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', look)
      window.removeEventListener('blur', look)
    }
  }, [inCall, enabled, poppedOut])

  if (!wanted || !call) return null
  return (
    <MiniWindow
      onClosedByHand={() => {
        dismissed.current = dismissMini(Date.now())
        setWanted(false)
      }}
    />
  )
}

/** Opens the window where it was left, draws the call into it, and remembers where it's dragged */
function MiniWindow({ onClosedByHand }: { onClosedByHand: () => void }) {
  const [container, setContainer] = useState<HTMLElement | null>(null)
  const closedByHand = useRef(onClosedByHand)
  closedByHand.current = onClosedByHand

  useEffect(() => {
    const at =
      usePrefs.getState().callMiniPos ??
      defaultMiniPosition(
        window.screen as Screen & { availLeft: number; availTop: number },
        MINI_WIDTH,
        MINI_HEIGHT
      )
    const win = window.open(
      'about:blank',
      FRAME_NAME,
      `left=${at.x},top=${at.y},width=${MINI_WIDTH},height=${MINI_HEIGHT}`
    )
    if (!win) return
    adoptStyles(win.document)
    win.document.title = document.title
    win.document.body.className = 'mini-body'
    const el = win.document.createElement('div')
    el.className = 'mini-root'
    win.document.body.appendChild(el)
    let closing = false
    // Where it is, once dragged somewhere else
    const remember = (): void => {
      if (win.closed) return
      const pos = { x: win.screenX, y: win.screenY }
      const prev = usePrefs.getState().callMiniPos
      const start = prev ?? at
      if (pos.x !== start.x || pos.y !== start.y) usePrefs.getState().set({ callMiniPos: pos })
    }
    const timer = setInterval(remember, 1000)
    const onClose = (): void => {
      if (!closing) closedByHand.current()
    }
    win.addEventListener('pagehide', onClose)
    setContainer(el)
    return () => {
      closing = true
      clearInterval(timer)
      remember()
      win.removeEventListener('pagehide', onClose)
      win.close()
    }
  }, [])

  const call = useCall((s) => s.active)
  return container && call
    ? createPortal(
        <PortalDocument.Provider value={container.ownerDocument}>
          <MiniView call={call} onHide={() => closedByHand.current()} />
        </PortalDocument.Provider>,
        container
      )
    : null
}

function MiniView({ call, onHide }: { call: ActiveCall; onHide: () => void }) {
  const { t } = useTranslation(['calls', 'common'])
  const account = useApp((s) => s.accounts[call.accountId])
  const room = account?.rooms[call.token]
  const self = account?.user
  const elapsed = useElapsed(call.joinedAt)
  const mirror = usePrefs((s) => s.callMirrorSelf)
  const speaker = miniSpeaker(Object.values(call.participants))

  // Its video in a medium quality, besides what the call view shows
  const wantVideo = speaker?.videoOn ? speaker.sessionId : null
  useEffect(() => {
    setVisibleVideos(wantVideo ? { [wantVideo]: 1 } : {}, 'mini')
  }, [wantVideo])
  useEffect(() => () => setVisibleVideos({}, 'mini'), [])

  const id = speaker?.sessionId ?? 'self'
  const stream = callStream(id)
  const videoOn = speaker ? speaker.videoOn : call.videoOn
  const hasVideo = videoOn && !!stream?.getVideoTracks().length
  const name = speaker ? speaker.name : self?.displayname || t('view.you')
  const muted = speaker ? speaker.muted : call.muted || call.listenOnly
  const speaking = speaker ? speaker.speaking : call.speaking && !call.muted
  const hand = speaker ? speaker.handRaisedAt > 0 : call.handRaised
  const title = room ? roomTitle(room, self?.displayname) : t('call')
  const status =
    call.status === 'reconnecting'
      ? t('controls.reconnecting')
      : call.status === 'connecting'
        ? t('controls.connecting')
        : elapsed

  const back = (): void => {
    if (call.poppedOut) void window.hubbub.app.focusWindow('call')
    else {
      setCallExpanded(true)
      void window.hubbub.app.focusWindow()
    }
  }

  return (
    <div className="mini" role="region" aria-label={t('callsUx.mini.label', { title })}>
      <div className={`mini-video${speaking ? ' speaking' : ''}`} onDoubleClick={back}>
        {hasVideo ? (
          <VideoStream
            stream={stream!}
            version={speaker?.streamVersion ?? call.selfStreamVersion}
            mirror={!speaker && mirror}
          />
        ) : (
          <Avatar
            accountId={call.accountId}
            name={name}
            userId={speaker ? speaker.userId : self?.id}
            size={64}
          />
        )}
        <div className="mini-top">
          <span className={`cw-dot ${call.status}`} />
          <span className="mini-title">{title}</span>
          <span className="mini-time">{status}</span>
          <button
            className="mini-hide"
            title={t('callsUx.mini.hide')}
            aria-label={t('callsUx.mini.hide')}
            onClick={onHide}
          >
            <X size={14} />
          </button>
        </div>
        <span className="mini-name">
          {muted && <MicOff size={12} />}
          {hand && <span aria-hidden="true">✋</span>}
          {speaker ? name : t('callsUx.mini.alone')}
        </span>
      </div>
      <div className="mini-controls">
        <button
          className={`mini-btn${call.muted || call.listenOnly ? ' off' : ''}`}
          disabled={call.listenOnly}
          title={
            call.listenOnly
              ? t('controls.noMicrophone')
              : call.muted
                ? t('controls.unmute')
                : t('controls.mute')
          }
          onClick={() => setMuted(!call.muted)}
        >
          {call.muted || call.listenOnly ? <MicOff size={18} /> : <Mic size={18} />}
        </button>
        <button
          className={`mini-btn${call.videoOn ? '' : ' off'}`}
          disabled={!call.cameraAvailable}
          title={
            !call.cameraAvailable
              ? t('controls.noCamera')
              : call.videoOn
                ? t('controls.cameraOff')
                : t('controls.cameraOn')
          }
          onClick={() => void setVideo(!call.videoOn)}
        >
          {call.videoOn ? <Video size={18} /> : <VideoOff size={18} />}
        </button>
        {call.sharing && (
          <button className="mini-btn active" title={t('controls.stopSharing')} onClick={toggleScreenShare}>
            <MonitorOff size={18} />
          </button>
        )}
        {hasFeature(account, 'raise-hand') && (
          <button
            className={`mini-btn${call.handRaised ? ' hand' : ''}`}
            title={call.handRaised ? t('view.lowerHand') : t('view.raiseHand')}
            onClick={() => setHandRaised(!call.handRaised)}
          >
            <Hand size={18} />
          </button>
        )}
        <button className="mini-btn" title={t('callsUx.mini.back')} onClick={back}>
          <Maximize2 size={18} />
        </button>
        <button className="mini-btn leave" title={t('controls.leaveCall')} onClick={() => void leaveCall()}>
          <PhoneOff size={18} />
        </button>
      </div>
    </div>
  )
}
