// The floating self view: your own video in a small tile over the call, in a corner you choose by dragging.

export type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

export type SelfViewMode = 'off' | 'sharing' | 'always'

/** Whether the self view floats: a choice made in the call wins over Settings */
export function selfViewWanted(mode: SelfViewMode, sharing: boolean, inCall: boolean | null): boolean {
  if (inCall !== null) return inCall
  return mode === 'always' || (mode === 'sharing' && sharing)
}

/**
 * Whether the self view floats now: over a stage (a shared screen, a whiteboard, the speaker) whenever it's
 * wanted; over the grid, where it covers someone's tile, only when asked for (Always, or its button in the
 * call); and never with nobody else in the grid, which it would leave empty.
 */
export function selfViewFloats(
  mode: SelfViewMode,
  sharing: boolean,
  inCall: boolean | null,
  staged: boolean,
  people: number
): boolean {
  if (!selfViewWanted(mode, sharing, inCall)) return false
  if (staged) return true
  return (inCall === true || (inCall === null && mode === 'always')) && people > 1
}

/** The corner nearest to where a tile of `w`×`h` was dropped at `x`, `y` (its top left) in an area of `width`×`height` */
export function nearestCorner(
  x: number,
  y: number,
  w: number,
  h: number,
  width: number,
  height: number
): Corner {
  const right = x + w / 2 > width / 2
  const bottom = y + h / 2 > height / 2
  return `${bottom ? 'bottom' : 'top'}-${right ? 'right' : 'left'}`
}

/** The corner a key moves the tile to: arrows go to the neighbouring corner in that direction */
export function cornerAfterKey(corner: Corner, key: string): Corner {
  const [v, h] = corner.split('-') as ['top' | 'bottom', 'left' | 'right']
  if (key === 'ArrowUp') return `top-${h}`
  if (key === 'ArrowDown') return `bottom-${h}`
  if (key === 'ArrowLeft') return `${v}-left`
  if (key === 'ArrowRight') return `${v}-right`
  return corner
}

/** Keeps a dragged tile's top left inside the area */
export function clampInto(
  x: number,
  y: number,
  w: number,
  h: number,
  width: number,
  height: number
): { x: number; y: number } {
  return {
    x: Math.min(Math.max(0, x), Math.max(0, width - w)),
    y: Math.min(Math.max(0, y), Math.max(0, height - h))
  }
}
