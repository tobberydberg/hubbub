import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { draggedSidebarWidth, railWidth, shownSidebarWidth } from '@renderer/lib/sidebar-width'
import { usePrefs } from '@renderer/store/prefs'

// The left sidebar's width, dragged at its right edge like the side panel's: kept in the
// preferences, double-click for the default. A narrow window shows it narrower (lib/sidebar-width.ts),
// keeping the one chosen for when it's wider again. The width shown sets --sidebar-width, which the chat
// sidebar, the calendar's and the side panel's room calculation all use.

export const SIDEBAR_DEFAULT = 240

/** The width chosen */
export function useSidebarWidth(): number {
  return usePrefs((s) => s.sidebarWidth) ?? SIDEBAR_DEFAULT
}

/** The window's width, as it changes */
export function useWindowWidth(): number {
  const [width, setWidth] = useState(window.innerWidth)
  useEffect(() => {
    const on = (): void => setWidth(window.innerWidth)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return width
}

/** The left bar's width beside the sidebar: none in the dock style */
function useRailBeside(): number {
  return usePrefs((s) => (s.railStyle === 'dock' ? 0 : railWidth(s.railLabels, s.railLarge)))
}

/** The width the sidebar shows at: the one chosen, narrower in a narrow window */
export function useShownSidebarWidth(): number {
  return shownSidebarWidth(useSidebarWidth(), useWindowWidth(), useRailBeside())
}

export function SidebarResizer({ onDrag }: { onDrag: (width: number | null) => void }) {
  const { t } = useTranslation()
  // Dragged from where it shows; what it's dragged to is the width chosen
  const width = useShownSidebarWidth()
  const beside = useRailBeside()
  const [dragging, setDragging] = useState(false)
  return (
    <div className="sidebar-resizer">
      <div
        className={`sidebar-resize${dragging ? ' dragging' : ''}`}
        title={t('sidebar.resize')}
        onDoubleClick={() => usePrefs.getState().set({ sidebarWidth: null })}
        onPointerDown={(e) => {
          e.preventDefault()
          const handle = e.currentTarget
          handle.setPointerCapture(e.pointerId)
          const startX = e.clientX
          let next = width
          setDragging(true)
          const move = (ev: PointerEvent): void => {
            next = draggedSidebarWidth(width + ev.clientX - startX, window.innerWidth, beside)
            onDrag(next)
          }
          const up = (): void => {
            handle.removeEventListener('pointermove', move)
            handle.removeEventListener('pointerup', up)
            setDragging(false)
            onDrag(null)
            usePrefs.getState().set({ sidebarWidth: next })
          }
          handle.addEventListener('pointermove', move)
          handle.addEventListener('pointerup', up)
        }}
      />
    </div>
  )
}
