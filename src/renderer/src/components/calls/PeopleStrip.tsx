import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { offscreen, pageWidth, wheelToSideways } from '@renderer/calls/strip'

// The row of people under a shared screen, a whiteboard or the speaker, or the column of them beside it.
// With more people than fit, the row scrolls sideways (with a trackpad, any mouse wheel, the arrow keys once
// it has the focus) and the column up and down; the arrows at their ends say how many people are out of
// sight that way.

export function PeopleStrip({
  children,
  count,
  column = false
}: {
  children: ReactNode
  count: number
  /** Beside the stage, from top to bottom */
  column?: boolean
}) {
  const { t } = useTranslation('calls')
  const ref = useRef<HTMLDivElement>(null)
  const [hidden, setHidden] = useState({ before: 0, after: 0 })

  const measure = useCallback(() => {
    const el = ref.current
    if (!el) return
    const tiles = [...el.children].map((c) => {
      const tile = c as HTMLElement
      return column
        ? { start: tile.offsetTop, end: tile.offsetTop + tile.offsetHeight }
        : { start: tile.offsetLeft, end: tile.offsetLeft + tile.offsetWidth }
    })
    const next = column
      ? offscreen(tiles, el.scrollTop, el.scrollTop + el.clientHeight)
      : offscreen(tiles, el.scrollLeft, el.scrollLeft + el.clientWidth)
    setHidden((prev) => (prev.before === next.before && prev.after === next.after ? prev : next))
  }, [column])

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    measure()
    // The observer of the row's own window, which may be the popped-out one
    const Observer = el.ownerDocument.defaultView?.ResizeObserver ?? ResizeObserver
    const observer = new Observer(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [measure, count])

  const scroll = (direction: -1 | 1): void => {
    const el = ref.current
    if (!el) return
    if (column) el.scrollBy({ top: direction * pageWidth(el.clientHeight), behavior: 'smooth' })
    else el.scrollBy({ left: direction * pageWidth(el.clientWidth), behavior: 'smooth' })
  }

  return (
    <div className={`cv-strip-wrap${column ? ' column' : ''}`}>
      <div
        ref={ref}
        className="cv-strip"
        role="group"
        aria-label={t('callsUx.strip')}
        tabIndex={hidden.before || hidden.after ? 0 : undefined}
        onScroll={measure}
        onWheel={(e) => {
          const el = ref.current
          // The column scrolls up and down by itself
          if (column || !el || el.scrollWidth <= el.clientWidth) return
          el.scrollLeft += wheelToSideways(e.deltaX, e.deltaY, e.deltaMode)
        }}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return
          if (e.key === 'Home' || e.key === 'End') {
            e.preventDefault()
            const end = e.key === 'End'
            e.currentTarget.scrollTo(
              column
                ? { top: end ? e.currentTarget.scrollHeight : 0 }
                : { left: end ? e.currentTarget.scrollWidth : 0 }
            )
          } else if (e.key === 'PageUp' || e.key === 'PageDown') {
            e.preventDefault()
            scroll(e.key === 'PageUp' ? -1 : 1)
          }
        }}
      >
        {children}
      </div>
      {hidden.before > 0 && (
        <button
          className="cv-strip-arrow before"
          title={t('callsUx.stripBefore', { count: hidden.before })}
          tabIndex={-1}
          onClick={() => scroll(-1)}
        >
          {column ? <ChevronUp size={18} /> : <ChevronLeft size={18} />}
          <span>{hidden.before}</span>
        </button>
      )}
      {hidden.after > 0 && (
        <button
          className="cv-strip-arrow after"
          title={t('callsUx.stripAfter', { count: hidden.after })}
          tabIndex={-1}
          onClick={() => scroll(1)}
        >
          <span>{hidden.after}</span>
          {column ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
        </button>
      )}
    </div>
  )
}
