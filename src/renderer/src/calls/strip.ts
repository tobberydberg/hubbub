// The row of people under a shared screen or the speaker: how many tiles lie outside the visible part on
// each side, and how a mouse wheel scrolls it sideways.

export interface Span {
  start: number
  end: number
}

/** Half-hidden by less than this many pixels still counts as visible */
const SLACK = 8

/**
 * The tiles (as their spans along the row, in the row's scroll coordinates) not fully visible on each side
 * of the part of the row from `viewStart` to `viewEnd`.
 */
export function offscreen(
  tiles: Span[],
  viewStart: number,
  viewEnd: number
): { before: number; after: number } {
  let before = 0
  let after = 0
  for (const t of tiles) {
    if (t.start < viewStart - SLACK) before++
    else if (t.end > viewEnd + SLACK) after++
  }
  return { before, after }
}

/** Pixels per line, for wheels that count in lines (deltaMode 1) */
const LINE = 40

/**
 * How far a wheel turn scrolls the row sideways: a sideways turn (trackpad, tilt wheel) as it is, an
 * up-and-down one (most mice) sideways too, as the row doesn't scroll the other way.
 */
export function wheelToSideways(deltaX: number, deltaY: number, deltaMode = 0): number {
  const delta = Math.abs(deltaX) >= Math.abs(deltaY) ? deltaX : deltaY
  return deltaMode === 1 ? delta * LINE : delta
}

/** How far the arrows at the row's ends scroll it: most of what is visible, so one tile stays in view */
export function pageWidth(viewWidth: number): number {
  return Math.max(1, Math.round(viewWidth * 0.8))
}
