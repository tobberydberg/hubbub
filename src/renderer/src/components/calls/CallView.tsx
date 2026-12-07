import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import {
  Captions,
  CircleDot,
  ExternalLink,
  Hand,
  LayoutGrid,
  Maximize,
  MessageSquare,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  Minimize,
  PanelBottomClose,
  PanelBottomOpen,
  PanelLeftOpen,
  PhoneOff,
  Presentation as BoardIcon,
  SmilePlus,
  Sparkles,
  SquareUser,
  Users,
  UserPlus,
  Video,
  VideoOff
} from 'lucide-react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import {
  callStream,
  layerForWidth,
  leaveCall,
  screenKey,
  sendReaction,
  setBackgroundBlur,
  setCaptions,
  setRecording,
  setCallExpanded,
  setHandRaised,
  setCallPoppedOut,
  setMuted,
  setVideo,
  setVisibleVideos,
  toggleScreenShare
} from '@renderer/calls/call'
import { allTilesShape, gridShape, pickTiles } from '@renderer/calls/layout'
import { usePrefs } from '@renderer/store/prefs'
import { openRoom, selectAccount } from '@renderer/sync/actions'
import { chatRoom, hasFeature, useApp } from '@renderer/store/app'
import { updateCall, useCall, type ActiveCall } from '@renderer/store/call'
import { Avatar } from '../common/Avatar'
import { SharedBoardNotice, WhiteboardButton, WhiteboardStage } from '../whiteboard/CallWhiteboard'
import { showOnStage } from '@renderer/sync/whiteboard'
import { AddPeople } from './AddPeople'
import { DeviceMenu } from './DeviceMenu'
import { useParticipantMenu } from './ParticipantMenu'
import { MeetingInfoButton } from './MeetingInfo'
import { ScreenPicker } from './ScreenPicker'
import { useElapsed } from './useElapsed'
import { roomTitle } from '@renderer/lib/rooms'
import { canModerate } from '@renderer/sync/moderation'
import { CallSide, type SidePerson } from './CallSide'
import { ModeratorRequestsBar } from './ModeratorRequests'
import { Menu, MenuItem, anchorFrom, type Anchor } from '../common/Menu'

// The expanded call: a grid of video tiles in place of the conversation, Mattermost-style, or in a
// window of its own (popout). A shared screen or a whiteboard takes the stage, with the people in a row
// below it; the row can be hidden for a larger stage, and the call can fill the screen.

const MAX_TILES = 16
const MAX_STRIP_TILES = 8
/** Width of the tiles in the row below a stage (see .cv-strip in app.css) */
const STRIP_TILE_WIDTH = 192
const GAP = 8
/** Smallest tile when everyone is shown; below it the grid scrolls */
const MIN_ALL_TILE_WIDTH = 200

interface Tile {
  id: string
  self?: boolean
  name: string
  /** Our own tile without a display name: its name is the word for "you" */
  anonymous?: boolean
  userId?: string
  muted: boolean
  videoOn: boolean
  speaking: boolean
  lastSpokeAt: number
  connecting: boolean
  handRaised: boolean
  streamVersion: number
}

interface Presentation {
  key: string
  name: string
  self: boolean
  streamVersion: number
}

export function CallView({ popout = false }: { popout?: boolean }) {
  const call = useCall((s) => s.active)
  if (!call) return null
  return <View call={call} popout={popout} />
}

function View({ call, popout }: { call: ActiveCall; popout: boolean }) {
  const { t } = useTranslation(['calls', 'common'])
  const account = useApp((s) => s.accounts[call.accountId])
  const room = account?.rooms[call.token]
  const self = account?.user
  const elapsed = useElapsed(call.joinedAt)

  const tiles = useMemo<Tile[]>(() => {
    const others = Object.values(call.participants)
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map((p) => ({
        id: p.sessionId,
        name: p.name,
        userId: p.userId,
        muted: p.muted,
        videoOn: p.videoOn,
        speaking: p.speaking,
        lastSpokeAt: p.lastSpokeAt,
        connecting: !p.connected,
        handRaised: p.handRaisedAt > 0,
        streamVersion: p.streamVersion
      }))
    const me: Tile = {
      id: 'self',
      self: true,
      name: self?.displayname || t('view.you'),
      anonymous: !self?.displayname,
      userId: self?.id,
      muted: call.muted || call.listenOnly,
      videoOn: call.videoOn,
      speaking: call.speaking && !call.muted,
      lastSpokeAt: 0,
      connecting: false,
      handRaised: call.handRaised,
      streamVersion: call.selfStreamVersion
    }
    return [me, ...others]
  }, [call, self, t])

  const participantMenu = useParticipantMenu(call.accountId, call.token)

  // The most recently started screen of someone else; our own only when nobody else shares
  const presentation = useMemo<Presentation | null>(() => {
    const sharer = Object.values(call.participants)
      .filter((p) => p.screen)
      .sort((a, b) => b.screenSince - a.screenSince)[0]
    if (sharer) {
      return {
        key: screenKey(sharer.sessionId),
        name: sharer.name,
        self: false,
        streamVersion: sharer.streamVersion
      }
    }
    if (call.sharing)
      return {
        key: screenKey('self'),
        name: t('view.you'),
        self: true,
        streamVersion: call.selfStreamVersion
      }
    return null
  }, [call, t])

  // Speaker view: whoever is talking or talked last (not us), else whoever joined first
  const layout = usePrefs((s) => s.callLayout)
  const blur = usePrefs((s) => s.backgroundBlur)
  // A whiteboard on everyone's stage, over the speaker; with a screen shared too, whichever you chose
  const board = call.whiteboard
  const boardShown = board && (!presentation || call.stageShows === 'board') ? board : null
  const speaker = useMemo<Tile | null>(() => {
    if (board || presentation || layout !== 'speaker') return null
    const others = tiles.filter((t) => !t.self)
    return (
      [...others].sort(
        (a, b) => Number(b.speaking) - Number(a.speaking) || b.lastSpokeAt - a.lastSpokeAt
      )[0] ?? null
    )
  }, [board, presentation, layout, tiles])

  const staged = board !== null || presentation !== null || speaker !== null
  const raisedHands = tiles.filter((t) => t.handRaised).length
  const sidePeople = useMemo<SidePerson[]>(
    () =>
      tiles.map((tile) => ({
        ...tile,
        name: tileLabel(t, tile),
        handRaisedAt: tile.self ? undefined : call.participants[tile.id]?.handRaisedAt
      })),
    [tiles, call.participants, t]
  )
  // The row of people under the stage, unless hidden for a larger stage
  const hidePeople = usePrefs((s) => s.callHidePeople)
  const strip = staged && !hidePeople
  const stripTiles = speaker ? tiles.filter((t) => t.id !== speaker.id) : tiles
  const showAll = call.showAllTiles
  const { shown, hidden } = pickTiles(
    stripTiles,
    showAll ? Number.POSITIVE_INFINITY : staged ? MAX_STRIP_TILES : MAX_TILES
  )
  const trimmed = stripTiles.length > (staged ? MAX_STRIP_TILES : MAX_TILES)
  const count = shown.length + (hidden ? 1 : 0)

  const presenting = staged
  const gridRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = gridRef.current
    if (!el) return
    // The observer of the element's own window, which may be the popped-out one
    const Observer = el.ownerDocument.defaultView?.ResizeObserver ?? ResizeObserver
    const observer = new Observer(([entry]) =>
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height })
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [presenting])
  // Everyone at once: tiles keep a usable size and the grid scrolls
  const { cols, tileWidth, scrolling } = showAll
    ? allTilesShape(count, size.width, size.height, GAP, MIN_ALL_TILE_WIDTH)
    : { ...gridShape(count, size.width, size.height, GAP), scrolling: false }

  // Only download the video that is on screen, in the quality its tile needs
  const layers: Record<string, number> = {}
  for (const t of staged && !strip ? [] : shown) {
    if (!t.self && t.videoOn) layers[t.id] = layerForWidth(staged ? STRIP_TILE_WIDTH : tileWidth)
  }
  if (speaker?.videoOn) layers[speaker.id] = 2
  if (presentation && !presentation.self && !boardShown) layers[presentation.key] = 2
  const visible = JSON.stringify(layers)
  useEffect(() => {
    setVisibleVideos(JSON.parse(visible) as Record<string, number>)
  }, [visible])
  useEffect(() => () => setVisibleVideos({}), [])

  // Full screen: the window fills the screen and the call covers the rest of Hubbub (Esc leaves it).
  // The whole window rather than the call alone, so its menus and dialogs still show.
  const mainRef = useRef<HTMLElement>(null)
  const [fullScreen, setFullScreen] = useState(false)
  useEffect(() => {
    const doc = mainRef.current?.ownerDocument
    if (!doc) return
    const update = (): void => {
      if (!doc.fullscreenElement) setFullScreen(false)
    }
    doc.addEventListener('fullscreenchange', update)
    return () => {
      doc.removeEventListener('fullscreenchange', update)
      // The call ended (or moved to another window) in full screen
      if (doc.fullscreenElement) void doc.exitFullscreen().catch(() => undefined)
    }
  }, [])
  const toggleFullScreen = (): void => {
    const doc = mainRef.current?.ownerDocument
    if (!doc) return
    if (doc.fullscreenElement) {
      void doc.exitFullscreen().catch(() => undefined)
      return
    }
    void doc.documentElement
      .requestFullscreen()
      .then(() => setFullScreen(true))
      .catch(() => undefined)
  }
  // Who is speaking, shown on the stage while the people are hidden
  const speakingNames = tiles.filter((t) => !t.self && t.speaking && t.id !== speaker?.id).map((t) => t.name)

  const status =
    call.status === 'connecting'
      ? t('controls.connecting')
      : call.status === 'reconnecting'
        ? t('controls.reconnecting')
        : elapsed
  const callConfig = account?.caps?.config.call as { 'supported-reactions'?: string[] } | undefined
  const reactions = callConfig?.['supported-reactions'] ?? []

  const people = (
    <>
      {shown.map((t) => (
        <TileView
          key={t.id}
          tile={t}
          accountId={call.accountId}
          onContextMenu={participantMenu.onContextMenu(t)}
        />
      ))}
      {hidden > 0 && (
        <button
          className="cv-tile cv-more"
          title={t('view.showEveryone')}
          onClick={() => updateCall((c) => void (c.showAllTiles = true))}
        >
          <span>+{hidden}</span>
          <small>{t('view.moreShowAll')}</small>
        </button>
      )}
    </>
  )

  return (
    <main className={`call-view${fullScreen ? ' full-screen' : ''}`} ref={mainRef}>
      {participantMenu.menu}
      <div className="cv-header">
        <span className={`cw-dot ${call.status}`} />
        <span className="cv-title">{room ? roomTitle(room, account?.user?.displayname) : t('call')}</span>
        <span className="cv-sub">{t('controls.inCall', { status, n: tiles.length })}</span>
        <RecordingBadge state={room?.callRecording} />
        {showAll && trimmed && (
          <button className="cv-fewer" onClick={() => updateCall((c) => void (c.showAllTiles = false))}>
            {t('view.showFewer')}
          </button>
        )}
        <span className="cv-layout" role="group" aria-label={t('view.layout')}>
          <button
            className={layout === 'grid' ? 'active' : ''}
            title={t('view.grid')}
            onClick={() => usePrefs.getState().set({ callLayout: 'grid' })}
          >
            <LayoutGrid size={16} />
          </button>
          <button
            className={layout === 'speaker' ? 'active' : ''}
            title={t('view.speaker')}
            onClick={() => usePrefs.getState().set({ callLayout: 'speaker' })}
          >
            <SquareUser size={16} />
          </button>
          {staged && (
            <button
              className={hidePeople ? 'active' : ''}
              title={hidePeople ? t('view.showPeople') : t('view.hidePeople')}
              aria-pressed={hidePeople}
              onClick={() => usePrefs.getState().set({ callHidePeople: !hidePeople })}
            >
              {hidePeople ? <PanelBottomOpen size={16} /> : <PanelBottomClose size={16} />}
            </button>
          )}
          <button
            className={fullScreen ? 'active' : ''}
            title={fullScreen ? t('view.leaveFullScreen') : t('view.fullScreen')}
            onClick={toggleFullScreen}
          >
            {fullScreen ? <Minimize size={16} /> : <Maximize size={16} />}
          </button>
        </span>
        <span className="cv-layout" role="group" aria-label={t('view.sidePanel')}>
          <WhiteboardButton call={call} />
          <MeetingInfoButton accountId={call.accountId} token={call.token} />
          <button
            className={call.side === 'people' ? 'active' : ''}
            title={call.side === 'people' ? t('view.hideWho') : t('view.who')}
            onClick={() => updateCall((c) => void (c.side = c.side === 'people' ? null : 'people'))}
          >
            <Users size={16} />
            {raisedHands > 0 && <span className="cv-side-badge">{raisedHands}</span>}
          </button>
          <button
            className={call.side === 'chat' ? 'active' : ''}
            title={call.side === 'chat' ? t('view.hideChat') : t('common:apps.chat')}
            onClick={() => updateCall((c) => void (c.side = c.side === 'chat' ? null : 'chat'))}
          >
            <MessageSquare size={16} />
            {call.side !== 'chat' && account && room && chatRoom(account, room).unreadMessages > 0 && (
              <span className="cv-side-dot" />
            )}
          </button>
        </span>
        {popout ? (
          <button
            className="cv-back"
            title={t('view.backToMainTitle')}
            onClick={() => {
              setCallExpanded(true)
              void window.hubbub.app.focusWindow()
            }}
          >
            <PanelLeftOpen size={16} />
            {t('view.backToMain')}
          </button>
        ) : (
          <>
            <button className="cv-back" title={t('view.popOutTitle')} onClick={() => setCallPoppedOut(true)}>
              <ExternalLink size={16} />
              {t('view.popOut')}
            </button>
            <button
              className="cv-back"
              onClick={() => {
                setCallExpanded(false)
                selectAccount(call.accountId)
                openRoom(call.accountId, call.token)
              }}
            >
              <MessageSquare size={16} />
              {t('view.backToChat')}
            </button>
          </>
        )}
      </div>

      <ModeratorRequestsBar call={call} />
      <SharedBoardNotice call={call} selfId={self?.id} />
      <div className="cv-main">
        <div className="cv-area">
          {boardShown ? (
            <>
              <div className="cv-stage">
                <WhiteboardStage
                  call={call}
                  board={boardShown}
                  screen={presentation ? presentation.name : null}
                />
              </div>
              {strip && <div className="cv-strip">{people}</div>}
            </>
          ) : presentation ? (
            <>
              <div className="cv-stage" onDoubleClick={toggleFullScreen}>
                <ScreenStage presentation={presentation} board={board?.name ?? null} />
                {!strip && <SpeakingNow names={speakingNames} />}
              </div>
              {strip && <div className="cv-strip">{people}</div>}
            </>
          ) : speaker ? (
            <>
              <div className="cv-stage">
                <TileView
                  tile={speaker}
                  accountId={call.accountId}
                  stage
                  onContextMenu={participantMenu.onContextMenu(speaker)}
                />
                {!strip && <SpeakingNow names={speakingNames} />}
              </div>
              {strip && <div className="cv-strip">{people}</div>}
            </>
          ) : (
            <div
              className={`cv-grid${scrolling ? ' scrolling' : ''}`}
              ref={gridRef}
              style={{ gridTemplateColumns: `repeat(${cols}, ${tileWidth}px)`, gap: GAP }}
            >
              {people}
            </div>
          )}
        </div>
        {call.side && <CallSide call={call} people={sidePeople} />}
      </div>

      <div className="cv-controls">
        <span className="cv-split">
          <button
            className={`cv-btn${call.muted || call.listenOnly ? ' off' : ''}`}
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
            {call.muted || call.listenOnly ? <MicOff size={20} /> : <Mic size={20} />}
          </button>
          <DeviceMenu kind="audio" variant="cv" />
        </span>
        <span className="cv-split">
          <button
            className={`cv-btn${call.videoOn ? '' : ' off'}`}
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
            {call.videoOn ? <Video size={20} /> : <VideoOff size={20} />}
          </button>
          <DeviceMenu kind="video" variant="cv" disabled={!call.cameraAvailable} />
        </span>
        {call.cameraAvailable && (
          <button
            className={`cv-btn${blur ? ' active' : ''}`}
            title={blur ? t('view.stopBlur') : t('view.blur')}
            onClick={() => void setBackgroundBlur(!blur)}
          >
            <Sparkles size={20} />
          </button>
        )}
        <button
          className={`cv-btn${call.sharing ? ' active' : ''}`}
          disabled={!call.canShareScreen}
          title={
            !call.canShareScreen
              ? t('controls.shareNotAllowed')
              : call.sharing
                ? t('controls.stopSharing')
                : t('controls.shareScreen')
          }
          onClick={toggleScreenShare}
        >
          {call.sharing ? <MonitorOff size={20} /> : <MonitorUp size={20} />}
        </button>
        {hasFeature(account, 'raise-hand') && (
          <button
            className={`cv-btn${call.handRaised ? ' hand' : ''}`}
            title={call.handRaised ? t('view.lowerHand') : t('view.raiseHand')}
            onClick={() => setHandRaised(!call.handRaised)}
          >
            <Hand size={20} />
          </button>
        )}
        {reactions.length > 0 && <ReactionButton reactions={reactions} />}
        {account?.caps?.config.call?.['live-transcription'] && (
          <button
            className={`cv-btn${call.captionsOn ? ' active' : ''}`}
            title={call.captionsOn ? t('view.captionsOff') : t('view.captionsOn')}
            onClick={() => void setCaptions(!call.captionsOn)}
          >
            <Captions size={20} />
          </button>
        )}
        {account?.caps?.config.call?.recording && room && canModerate(room) && (
          <RecordButton state={room.callRecording ?? 0} />
        )}
        <button
          className="cv-btn"
          title={t('controls.addPeople')}
          onClick={() => updateCall((c) => void (c.addPeople = true))}
        >
          <UserPlus size={20} />
        </button>
        <button className="cv-btn leave" title={t('controls.leaveCall')} onClick={() => void leaveCall()}>
          <PhoneOff size={20} />
          {t('controls.leave')}
        </button>
      </div>

      {call.captionsOn && call.captions.length > 0 && (
        <div className="cv-captions" aria-live="polite">
          {call.captions.slice(-3).map((c) => (
            <p key={c.id} className={c.final ? '' : 'partial'}>
              {c.name && <b>{t('view.captionName', { name: c.name })} </b>}
              {c.text}
            </p>
          ))}
        </div>
      )}

      <div className="cv-reactions" aria-live="polite">
        {call.reactions.map((r) => (
          <span key={r.id} className="cv-reaction">
            <span className="cv-reaction-emoji">{r.emoji}</span>
            {r.name}
          </span>
        ))}
      </div>

      {popout && call.screenPicker && <ScreenPicker />}
      {popout && call.addPeople && <AddPeople />}
    </main>
  )
}

/** Who else is speaking, on the stage while the row of people is hidden */
function SpeakingNow({ names }: { names: string[] }) {
  const { t } = useTranslation(['calls', 'common'])
  if (!names.length) return null
  const text =
    names.length === 1
      ? t('view.speaking.one', { name: names[0] })
      : names.length === 2
        ? t('view.speaking.two', { first: names[0], second: names[1] })
        : t('view.speaking.many', { name: names[0], count: names.length - 1 })
  return (
    <span className="cv-speaking-now" aria-live="polite">
      <Mic size={14} /> {text}
    </span>
  )
}

function ScreenStage({ presentation, board }: { presentation: Presentation; board: string | null }) {
  const { t } = useTranslation(['calls', 'common'])
  const stream = callStream(presentation.key)
  return (
    <div className="cv-screen">
      {stream?.getVideoTracks().length ? (
        <VideoStream stream={stream} version={presentation.streamVersion} contain />
      ) : (
        <span className="cv-screen-wait">{t('view.loadingScreen')}</span>
      )}
      {presentation.self ? (
        <span className="cv-screen-label self">
          <MonitorUp size={14} /> {t('view.youAreSharing')}
          <button onClick={toggleScreenShare}>{t('controls.stopSharing')}</button>
        </span>
      ) : (
        <span className="cv-screen-label">
          <MonitorUp size={14} /> {t('controls.isSharing', { name: presentation.name })}
        </span>
      )}
      {board && (
        <button className="cv-board-switch on-screen" onClick={() => showOnStage('board')}>
          <BoardIcon size={14} /> {t('view.showBoard', { name: board.replace(/\.whiteboard$/i, '') })}
        </button>
      )}
    </div>
  )
}

/** A tile's name as shown, which says which one is you; the avatar takes the initials from the name alone */
function tileLabel(t: TFunction<'calls'>, tile: Tile): string {
  return tile.self && !tile.anonymous ? t('view.selfName', { name: tile.name }) : tile.name
}

function TileView({
  tile,
  accountId,
  stage,
  onContextMenu
}: {
  tile: Tile
  accountId: string
  stage?: boolean
  onContextMenu?: (e: MouseEvent) => void
}) {
  const { t } = useTranslation(['calls', 'common'])
  // Looked up again whenever streamVersion changes
  const stream = callStream(tile.id)
  const hasVideo = tile.videoOn && !!stream?.getVideoTracks().length
  const className = [
    'cv-tile',
    stage ? 'stage' : '',
    tile.speaking ? 'speaking' : '',
    tile.connecting ? 'connecting' : '',
    tile.handRaised ? 'hand' : ''
  ]
  return (
    <div className={className.filter(Boolean).join(' ')} onContextMenu={onContextMenu}>
      {hasVideo ? (
        <VideoStream stream={stream!} version={tile.streamVersion} mirror={tile.self} contain={stage} />
      ) : (
        <Avatar accountId={accountId} name={tile.name} userId={tile.userId} size={stage ? 128 : 96} />
      )}
      {tile.handRaised && (
        <span className="cv-hand" title={t('person.handRaised')}>
          ✋
        </span>
      )}
      <span className="cv-name">
        {tile.muted && <MicOff size={14} />}
        {tileLabel(t, tile)}
      </span>
    </div>
  )
}

function VideoStream(props: { stream: MediaStream; version: number; mirror?: boolean; contain?: boolean }) {
  const { stream, version } = props
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (el.srcObject !== stream) el.srcObject = stream
    void el.play().catch(() => undefined)
  }, [stream, version])
  const className = [props.mirror ? 'mirror' : '', props.contain ? 'contain' : ''].filter(Boolean).join(' ')
  // Sound plays through the call's audio elements, so the video stays muted
  return <video ref={ref} className={className || undefined} autoPlay playsInline muted />
}

function ReactionButton({ reactions }: { reactions: string[] }) {
  const { t } = useTranslation(['calls', 'common'])
  const [open, setOpen] = useState(false)
  return (
    <span className="cv-react">
      <button
        className={`cv-btn${open ? ' active' : ''}`}
        title={t('view.react')}
        onClick={() => setOpen(!open)}
      >
        <SmilePlus size={20} />
      </button>
      {open && (
        <span className="cv-react-menu" onMouseLeave={() => setOpen(false)}>
          {reactions.map((emoji) => (
            <button key={emoji} onClick={() => sendReaction(emoji)}>
              {emoji}
            </button>
          ))}
        </span>
      )}
    </span>
  )
}

/** "● REC" while the call is recorded, for everyone in it */
export function RecordingBadge({ state }: { state: number | undefined }) {
  const { t } = useTranslation(['calls', 'common'])
  if (!state) return null
  if (state === 5) return <span className="cv-rec failed">{t('recording.failed')}</span>
  const starting = state === 3 || state === 4
  return (
    <span
      className={`cv-rec${starting ? ' starting' : ''}`}
      title={state === 2 || state === 4 ? t('recording.audioOnly') : undefined}
    >
      <span className="cv-rec-dot" />
      {starting ? t('recording.starting') : t('recording.badge')}
    </span>
  )
}

function RecordButton({ state }: { state: number }) {
  const { t } = useTranslation(['calls', 'common'])
  const [menu, setMenu] = useState<Anchor | null>(null)
  const recording = state >= 1 && state <= 4
  return (
    <>
      <button
        className={`cv-btn${recording ? ' rec' : ''}`}
        title={recording ? t('recording.stop') : t('recording.start')}
        onClick={(e) => (recording ? void setRecording(null) : setMenu(anchorFrom(e.currentTarget)))}
      >
        <CircleDot size={20} />
      </button>
      {menu && (
        <Menu anchor={menu} onClose={() => setMenu(null)}>
          <MenuItem
            icon={<Video size={18} />}
            label={t('recording.video')}
            onClick={() => {
              setMenu(null)
              void setRecording(1)
            }}
          />
          <MenuItem
            icon={<Mic size={18} />}
            label={t('recording.audio')}
            onClick={() => {
              setMenu(null)
              void setRecording(2)
            }}
          />
        </Menu>
      )}
    </>
  )
}
