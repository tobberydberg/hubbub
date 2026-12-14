import { useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { EyeOff, MicOff, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { callStream } from '@renderer/calls/call'
import { clampInto, cornerAfterKey, nearestCorner, type Corner } from '@renderer/calls/selfview'
import { usePrefs } from '@renderer/store/prefs'
import { Avatar } from '../common/Avatar'
import type { Tile } from './CallView'
import { VideoStream } from './VideoStream'

// Small tiles floating over the call: your own video (while you share your screen, or always: Settings →
// Chat and calls), and whoever is speaking when the people are shown that way (the speaker box). Drag one
// anywhere in the call; let go and it settles in the nearest corner, which is remembered. They stay inside
// the call's area, so they never cover the buttons below it.

/** Where the people are while a floating tile shows: it keeps clear of them */
export type Around = 'none' | 'below' | 'side'

function FloatingTile({
  corner,
  onCorner,
  around,
  nextToSelf = false,
  speaking,
  className,
  label,
  onContextMenu,
  children
}: {
  corner: Corner
  onCorner: (corner: Corner) => void
  around: Around
  /** The speaker box in the corner your own video is in: beside it */
  nextToSelf?: boolean
  speaking: boolean
  className: string
  label: string
  onContextMenu?: (e: MouseEvent) => void
  children: ReactNode
}) {
  const { t } = useTranslation('calls')
  const ref = useRef<HTMLDivElement>(null)
  // While dragged: where it is, in the area's coordinates
  const [drag, setDrag] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null)

  const area = (): DOMRect | undefined => ref.current?.parentElement?.getBoundingClientRect()

  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return
    const el = ref.current
    const box = area()
    if (!el || !box) return
    const r = el.getBoundingClientRect()
    el.setPointerCapture(e.pointerId)
    setDrag({ x: r.left - box.left, y: r.top - box.top, dx: e.clientX - r.left, dy: e.clientY - r.top })
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    const el = ref.current
    const box = area()
    if (!drag || !el || !box) return
    const at = clampInto(
      e.clientX - box.left - drag.dx,
      e.clientY - box.top - drag.dy,
      el.offsetWidth,
      el.offsetHeight,
      box.width,
      box.height
    )
    setDrag({ ...drag, ...at })
  }
  const onPointerUp = (): void => {
    const el = ref.current
    const box = area()
    if (drag && el && box) {
      onCorner(nearestCorner(drag.x, drag.y, el.offsetWidth, el.offsetHeight, box.width, box.height))
    }
    setDrag(null)
  }

  const classes = [
    'cv-self',
    className,
    corner,
    around === 'below' ? 'over-strip' : around === 'side' ? 'beside-column' : '',
    nextToSelf ? 'next-to-self' : '',
    drag ? 'dragging' : '',
    speaking ? 'speaking' : ''
  ]
  return (
    <div
      ref={ref}
      className={classes.filter(Boolean).join(' ')}
      style={drag ? { left: drag.x, top: drag.y, right: 'auto', bottom: 'auto' } : undefined}
      role="group"
      tabIndex={0}
      aria-label={label}
      title={t('callsUx.selfView.moveHint')}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => setDrag(null)}
      onContextMenu={onContextMenu}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        const next = cornerAfterKey(corner, e.key)
        if (next !== corner) {
          e.preventDefault()
          onCorner(next)
        }
      }}
    >
      {children}
    </div>
  )
}

export function SelfView({
  tile,
  accountId,
  mirror,
  around,
  onHide
}: {
  tile: Tile
  accountId: string
  mirror: boolean
  around: Around
  onHide: () => void
}) {
  const { t } = useTranslation('calls')
  const corner = usePrefs((s) => s.callSelfViewCorner)
  const stream = callStream('self')
  const hasVideo = tile.videoOn && !!stream?.getVideoTracks().length
  return (
    <FloatingTile
      corner={corner}
      onCorner={(next) => usePrefs.getState().set({ callSelfViewCorner: next })}
      around={around}
      speaking={tile.speaking}
      className="cv-self-view"
      label={t('callsUx.selfView.label')}
    >
      {hasVideo ? (
        <VideoStream stream={stream!} version={tile.streamVersion} mirror={mirror} />
      ) : (
        <Avatar accountId={accountId} name={tile.name} userId={tile.userId} size={48} />
      )}
      <span className="cv-self-name">
        {tile.muted && <MicOff size={12} />}
        {t('view.you')}
      </span>
      <button className="cv-self-hide" title={t('callsUx.selfView.hide')} onClick={onHide}>
        <EyeOff size={14} />
      </button>
    </FloatingTile>
  )
}

/** Whoever is speaking, in a small box over a shared screen or a whiteboard, while the people are hidden */
export function SpeakerBox({
  tile,
  accountId,
  around,
  selfCorner,
  onHide,
  onContextMenu
}: {
  tile: Tile
  accountId: string
  around: Around
  /** The corner your own video floats in, if it does */
  selfCorner: Corner | null
  onHide: () => void
  onContextMenu?: (e: MouseEvent) => void
}) {
  const { t } = useTranslation('calls')
  const corner = usePrefs((s) => s.callSpeakerCorner)
  // Looked up again whenever streamVersion changes
  const stream = callStream(tile.id)
  const hasVideo = tile.videoOn && !!stream?.getVideoTracks().length
  return (
    <FloatingTile
      corner={corner}
      onCorner={(next) => usePrefs.getState().set({ callSpeakerCorner: next })}
      around={around}
      nextToSelf={selfCorner === corner}
      speaking={tile.speaking}
      className="cv-speaker-box"
      label={t('callsUx.speakerBox.label', { name: tile.name })}
      onContextMenu={onContextMenu}
    >
      {hasVideo ? (
        <VideoStream stream={stream!} version={tile.streamVersion} mirror={false} />
      ) : (
        <Avatar accountId={accountId} name={tile.name} userId={tile.userId} size={48} />
      )}
      <span className="cv-self-name">
        {tile.muted && <MicOff size={12} />}
        {tile.name}
      </span>
      <button className="cv-self-hide" title={t('callsUx.speakerBox.hide')} onClick={onHide}>
        <X size={14} />
      </button>
    </FloatingTile>
  )
}
