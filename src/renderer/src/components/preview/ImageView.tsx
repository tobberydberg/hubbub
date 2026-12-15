import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ZoomIn, ZoomOut } from 'lucide-react'
import { media } from '@shared/ipc'
import { endingOf } from '@renderer/lib/preview-kind'
import { READ_LIMIT } from '@renderer/lib/preview-kind'
import { NotShown, Spinner, useBytes, type ViewHandle, type ViewProps } from './parts'

// Pictures in the file viewer, fitted to the window. Zoom with pinch, Cmd/Ctrl + scroll, + and −, the
// buttons or a double-click; a picture larger than the window scrolls, or drags with the mouse. An SVG is
// shown as a picture (an <img> of a data: address), so nothing in it can run.

/** How far a picture zooms out and in */
const ZOOM_MIN = 0.05
const ZOOM_MAX = 8
const ZOOM_STEP = 1.25

/** Pictures the server's preview shows as they are (not animations, not drawings) */
const SERVER_PREVIEWS = /^(png|jpe?g|jpe|webp|bmp|heic|heif|tiff?|avif)$/

export function PictureView({ item, kind, register, onBackdrop }: ViewProps & { onBackdrop: () => void }) {
  const s = item.source
  const direct =
    s.kind === 'url'
      ? s.src
      : s.kind === 'files' &&
          s.fileId &&
          item.hasPreview &&
          kind === 'image' &&
          SERVER_PREVIEWS.test(endingOf(item.name))
        ? media.preview(s.accountId, s.fileId, 2048)
        : null
  if (direct) return <ZoomImage src={direct} name={item.name} register={register} onBackdrop={onBackdrop} />
  return <FromBytes item={item} kind={kind} register={register} onBackdrop={onBackdrop} />
}

/** A picture read whole: a GIF that moves, a picture the server has no preview of, a mail's, an SVG */
function FromBytes({ item, kind, register, onBackdrop }: ViewProps & { onBackdrop: () => void }) {
  const bytes = useBytes(item, READ_LIMIT[kind])
  const src = useMemo(() => {
    if (bytes.state !== 'ready') return null
    if (kind === 'svg') {
      // As data, which no script can come with: an <img> never runs an SVG's scripts, and a data: address
      // can't be opened as a page of the app's
      let binary = ''
      for (let i = 0; i < bytes.data.length; i += 0x8000)
        binary += String.fromCharCode(...bytes.data.subarray(i, i + 0x8000))
      return `data:image/svg+xml;base64,${btoa(binary)}`
    }
    const type = /^image\//.test(item.mime ?? '') ? item.mime! : 'image/png'
    return URL.createObjectURL(new Blob([bytes.data as BlobPart], { type }))
  }, [bytes, kind, item.mime])
  useEffect(() => () => void (src?.startsWith('blob:') && URL.revokeObjectURL(src)), [src])
  if (bytes.state === 'loading') return <Spinner />
  if (!src) return <NotShown item={item} kind={kind} bytes={bytes} />
  return <ZoomImage src={src} name={item.name} register={register} onBackdrop={onBackdrop} />
}

export function ZoomImage({
  src,
  name,
  register,
  onBackdrop
}: {
  src: string
  name: string
  register: (h: ViewHandle) => void
  /** A click beside the picture (closes the viewer, as before) */
  onBackdrop: () => void
}) {
  const { t } = useTranslation(['modals', 'files'])
  const body = useRef<HTMLDivElement>(null)
  const img = useRef<HTMLImageElement>(null)
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null)
  const [failed, setFailed] = useState(false)
  const [view, setView] = useState({ w: 0, h: 0 })
  /** null: fitted to the window */
  const [zoom, setZoom] = useState<number | null>(null)
  /** The point of the picture to keep under the pointer while zooming, in the picture's own pixels */
  const anchor = useRef<{ px: number; py: number; x: number; y: number } | null>(null)
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null)
  const [dragging, setDragging] = useState(false)

  const fit = natural && view.w ? Math.min(1, (view.w - 48) / natural.w, (view.h - 24) / natural.h) : 1
  const scale = zoom ?? fit
  const overflows = !!natural && (natural.w * scale > view.w - 48 || natural.h * scale > view.h - 24)

  const zoomTo = (next: number | null, at?: { x: number; y: number }): void => {
    const el = body.current
    const pic = img.current
    if (!el || !pic || !natural) return
    const r = el.getBoundingClientRect()
    const x = at?.x ?? r.left + r.width / 2
    const y = at?.y ?? r.top + r.height / 2
    const p = pic.getBoundingClientRect()
    anchor.current = { px: (x - p.left) / scale, py: (y - p.top) / scale, x, y }
    setZoom(next === null ? null : Math.min(ZOOM_MAX, Math.max(Math.min(ZOOM_MIN, fit), next)))
  }
  // For the listeners added once
  const zoomRef = useRef(zoomTo)
  zoomRef.current = zoomTo
  const scaleRef = useRef(scale)
  scaleRef.current = scale

  useEffect(
    () =>
      register({
        zoom: (how) =>
          how === 'fit'
            ? zoomRef.current(null)
            : how === 'actual'
              ? zoomRef.current(1)
              : zoomRef.current(scaleRef.current * (how === 'in' ? ZOOM_STEP : 1 / ZOOM_STEP)),
        scroller: () => body.current
      }),
    [register]
  )

  // Keep the point under the pointer (or the middle) where it was
  useLayoutEffect(() => {
    const a = anchor.current
    const el = body.current
    const pic = img.current
    if (!a || !el || !pic) return
    anchor.current = null
    const p = pic.getBoundingClientRect()
    el.scrollLeft += p.left + a.px * scale - a.x
    el.scrollTop += p.top + a.py * scale - a.y
  }, [scale])

  useEffect(() => {
    const el = body.current
    if (!el) return
    const measure = (): void => setView({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    // Pinch on a trackpad, or Cmd/Ctrl + scroll, zooms; plain scrolling moves around
    const onWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const delta = Math.max(-50, Math.min(50, e.deltaY))
      zoomRef.current(scaleRef.current * Math.exp(-delta * 0.01), { x: e.clientX, y: e.clientY })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      observer.disconnect()
      el.removeEventListener('wheel', onWheel)
    }
  }, [])

  /** Fitted, a double-click shows the picture at its own size (or twice a small one); zoomed, it fits again */
  const toggle = (at?: { x: number; y: number }): void => zoomTo(zoom === null ? (fit < 1 ? 1 : 2) : null, at)

  return (
    <div className="fv-image">
      <div
        ref={body}
        className={`iv-body${overflows ? ' pannable' : ''}${dragging ? ' dragging' : ''}`}
        onClick={() => {
          if (!drag.current?.moved) onBackdrop()
        }}
        onPointerDown={(e) => {
          const el = body.current
          drag.current = null
          if (!el || !overflows || e.button !== 0) return
          drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop, moved: false }
          // Keeps the drag going outside the window; dragging works without it
          try {
            el.setPointerCapture(e.pointerId)
          } catch {
            /* not an active pointer */
          }
        }}
        onPointerMove={(e) => {
          const d = drag.current
          const el = body.current
          if (!d || !el || !(e.buttons & 1)) return
          if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return
          d.moved = true
          setDragging(true)
          el.scrollLeft = d.left - (e.clientX - d.x)
          el.scrollTop = d.top - (e.clientY - d.y)
        }}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
      >
        <div className="iv-canvas">
          {failed ? (
            <div className="fv-card-note">{t('files:preview.pictureFailed')}</div>
          ) : (
            <img
              ref={img}
              src={src}
              alt={name}
              draggable={false}
              style={
                natural
                  ? { width: natural.w * scale, height: natural.h * scale }
                  : { visibility: 'hidden', maxWidth: '100%' }
              }
              className={!overflows && fit < 1 && zoom === null ? 'zoomable' : undefined}
              onLoad={(e) =>
                setNatural({
                  // An SVG without a size of its own is drawn at a size that fits
                  w: e.currentTarget.naturalWidth || 800,
                  h: e.currentTarget.naturalHeight || 600
                })
              }
              onError={() => setFailed(true)}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => toggle({ x: e.clientX, y: e.clientY })}
            />
          )}
        </div>
      </div>
      {natural && (
        <div className="fv-zoom" onClick={(e) => e.stopPropagation()}>
          <button
            className="icon-btn"
            title={t('imageViewer.zoomOut')}
            onClick={() => zoomTo(scale / ZOOM_STEP)}
          >
            <ZoomOut size={18} />
          </button>
          <button
            className="iv-zoom"
            title={zoom === null ? t('imageViewer.actualSize') : t('imageViewer.fit')}
            onClick={() => toggle()}
          >
            {Math.round(scale * 100)}%
          </button>
          <button
            className="icon-btn"
            title={t('imageViewer.zoomIn')}
            onClick={() => zoomTo(scale * ZOOM_STEP)}
          >
            <ZoomIn size={18} />
          </button>
        </div>
      )}
    </div>
  )
}
