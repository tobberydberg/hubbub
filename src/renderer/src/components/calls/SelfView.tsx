import { useRef, useState, type PointerEvent } from 'react'
import { EyeOff, MicOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { callStream } from '@renderer/calls/call'
import { clampInto, cornerAfterKey, nearestCorner } from '@renderer/calls/selfview'
import { usePrefs } from '@renderer/store/prefs'
import { Avatar } from '../common/Avatar'
import type { Tile } from './CallView'
import { VideoStream } from './VideoStream'

// Your own video in a small tile floating over the call (while you share your screen, or always: Settings
// → Chat and calls). Drag it anywhere in the call; let go and it settles in the nearest corner, which is
// remembered. It stays inside the call's area, so it never covers the buttons below it.

export function SelfView({
  tile,
  accountId,
  mirror,
  strip,
  onHide
}: {
  tile: Tile
  accountId: string
  mirror: boolean
  /** The row of people is shown at the bottom: the tile keeps above it */
  strip: boolean
  onHide: () => void
}) {
  const { t } = useTranslation('calls')
  const corner = usePrefs((s) => s.callSelfViewCorner)
  const ref = useRef<HTMLDivElement>(null)
  // While dragged: where it is, in the area's coordinates
  const [drag, setDrag] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null)
  const stream = callStream('self')
  const hasVideo = tile.videoOn && !!stream?.getVideoTracks().length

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
      const next = nearestCorner(drag.x, drag.y, el.offsetWidth, el.offsetHeight, box.width, box.height)
      usePrefs.getState().set({ callSelfViewCorner: next })
    }
    setDrag(null)
  }

  const className = [
    'cv-self',
    corner,
    strip ? 'over-strip' : '',
    drag ? 'dragging' : '',
    tile.speaking ? 'speaking' : ''
  ]
  return (
    <div
      ref={ref}
      className={className.filter(Boolean).join(' ')}
      style={drag ? { left: drag.x, top: drag.y, right: 'auto', bottom: 'auto' } : undefined}
      role="group"
      tabIndex={0}
      aria-label={t('callsUx.selfView.label')}
      title={t('callsUx.selfView.moveHint')}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => setDrag(null)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        const next = cornerAfterKey(corner, e.key)
        if (next !== corner) {
          e.preventDefault()
          usePrefs.getState().set({ callSelfViewCorner: next })
        }
      }}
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
    </div>
  )
}
