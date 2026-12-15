// The left sidebar's width: the one chosen (dragged at its edge) is kept, and a narrow window shows it
// narrower, so what's beside it keeps room enough; it comes back as the window grows.

/** The least the sidebar is (the call widget's buttons need this much), and the most it's dragged to */
export const SIDEBAR_MIN = 232
export const SIDEBAR_MAX = 480
/** What the sidebar leaves the content beside it, at least */
export const CONTENT_MIN = 480

/** The left bar's width in the bar style (as in app.css: .server-rail, .wide, .wide.large) */
export const railWidth = (labels: boolean, large: boolean): number => (labels ? (large ? 84 : 76) : 65)

/**
 * The width the sidebar shows at: the one chosen, or less in a narrow window so the content keeps
 * CONTENT_MIN, never under SIDEBAR_MIN (`beside`: the left bar's width, 0 in the dock style)
 */
export function shownSidebarWidth(chosen: number, windowWidth: number, beside: number): number {
  return Math.round(Math.max(SIDEBAR_MIN, Math.min(chosen, windowWidth - beside - CONTENT_MIN)))
}

/** A width dragged to: between the least and the most, and leaving the content its room */
export function draggedSidebarWidth(width: number, windowWidth: number, beside: number): number {
  return shownSidebarWidth(Math.min(SIDEBAR_MAX, width), windowWidth, beside)
}
