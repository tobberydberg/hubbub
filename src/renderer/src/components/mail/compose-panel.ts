import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent
} from 'react'
import {
  clampPlace,
  keepPlace,
  keptPlace,
  nudge,
  type PanelPlace,
  type PanelSize
} from '@renderer/lib/mail-compose-panel'

// The composer floats over Mail: in its corner, or where it was dragged by its header (or moved with the
// arrow keys on its move button). It's kept inside Mail as the window changes size, and the place is
// remembered for the next message.

export function useComposePanel(large: boolean) {
  const [layer, setLayer] = useState<HTMLDivElement | null>(null)
  const [panel, setPanel] = useState<HTMLDivElement | null>(null)
  const [place, setPlace] = useState<PanelPlace | null>(keptPlace)
  const [area, setArea] = useState<PanelSize | null>(null)
  const [size, setSize] = useState<PanelSize | null>(null)
  const drag = useRef<{ dx: number; dy: number; id: number } | null>(null)

  useEffect(() => {
    if (!layer || !panel) return
    const measure = (): void => {
      // Made smaller (out of sight): nothing to measure, nothing to move
      if (!layer.clientWidth) return
      setArea({ width: layer.clientWidth, height: layer.clientHeight })
      setSize({ width: panel.offsetWidth, height: panel.offsetHeight })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(layer)
    ro.observe(panel)
    return () => ro.disconnect()
  }, [layer, panel])

  const shown = place && area && size && !large ? clampPlace(place, size, area) : null

  /** Where it is now, as a place (also in its corner) */
  const current = (): PanelPlace | null => {
    if (shown) return shown
    if (!layer || !panel) return null
    const a = layer.getBoundingClientRect()
    const p = panel.getBoundingClientRect()
    return { x: p.left - a.left, y: p.top - a.top }
  }

  const put = (p: PanelPlace | null, keep = true): void => {
    const next = p && area && size ? clampPlace(p, size, area) : p
    setPlace(next)
    if (keep) keepPlace(next)
  }

  const onPointerDown = (e: PointerEvent<HTMLElement>): void => {
    // The header's buttons are clicked, not dragged; a maximized composer doesn't move
    if (large || e.button !== 0 || (e.target as Element).closest('button, input, select, a')) return
    const at = current()
    if (!at || !layer) return
    const a = layer.getBoundingClientRect()
    drag.current = { dx: e.clientX - a.left - at.x, dy: e.clientY - a.top - at.y, id: e.pointerId }
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // A pointer that isn't down any more: dragged as far as the header follows it
    }
    e.preventDefault()
  }
  const onPointerMove = (e: PointerEvent<HTMLElement>): void => {
    const d = drag.current
    if (!d || d.id !== e.pointerId || !layer) return
    const a = layer.getBoundingClientRect()
    put({ x: e.clientX - a.left - d.dx, y: e.clientY - a.top - d.dy }, false)
  }
  const onPointerUp = (e: PointerEvent<HTMLElement>): void => {
    if (!drag.current || drag.current.id !== e.pointerId) return
    drag.current = null
    keepPlace(place)
  }

  /** The move button's keys: arrows move it (Shift: further), Home puts it back in its corner */
  const onMoveKey = (e: KeyboardEvent<HTMLElement>): void => {
    const at = current()
    if (!at || large) return
    const next = nudge(at, e.key, e.shiftKey)
    if (!next) return
    e.preventDefault()
    e.stopPropagation()
    put(next === 'dock' ? null : next)
  }

  const dock = useCallback(() => {
    setPlace(null)
    keepPlace(null)
  }, [])

  const style: CSSProperties | undefined = shown ? { left: shown.x, top: shown.y } : undefined
  return {
    layerRef: setLayer,
    panelRef: setPanel,
    style,
    floating: !!shown,
    head: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
    onMoveKey,
    dock
  }
}
