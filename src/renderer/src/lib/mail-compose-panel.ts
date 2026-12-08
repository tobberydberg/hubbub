// Where the composer floats in Mail: in its corner (bottom right) unless dragged elsewhere by its header,
// or moved with the arrow keys. Where it was put is remembered, and it stays inside Mail when the window
// gets smaller.

/** The composer's top left corner, in Mail's area (px) */
export interface PanelPlace {
  x: number
  y: number
}

export interface PanelSize {
  width: number
  height: number
}

/** Room kept between the composer and the edges of Mail */
export const PANEL_MARGIN = 8

/** The place inside the area: all of the composer when it fits, else at least its header at the top left */
export function clampPlace(
  p: PanelPlace,
  panel: PanelSize,
  area: PanelSize,
  margin = PANEL_MARGIN
): PanelPlace {
  const fit = (v: number, size: number, room: number): number =>
    Math.round(Math.max(margin, Math.min(v, room - size - margin)))
  return { x: fit(p.x, panel.width, area.width), y: fit(p.y, panel.height, area.height) }
}

/** Steps for the arrow keys: small, and large with Shift */
export const STEP = 16
export const BIG_STEP = 64

/** Where a key moves the composer: a new place, back to its corner ('dock'), or nothing for other keys */
export function nudge(p: PanelPlace, key: string, big = false): PanelPlace | 'dock' | null {
  const d = big ? BIG_STEP : STEP
  switch (key) {
    case 'ArrowLeft':
      return { x: p.x - d, y: p.y }
    case 'ArrowRight':
      return { x: p.x + d, y: p.y }
    case 'ArrowUp':
      return { x: p.x, y: p.y - d }
    case 'ArrowDown':
      return { x: p.x, y: p.y + d }
    case 'Home':
      return 'dock'
    default:
      return null
  }
}

const KEY = 'hubbub-mail-compose-place'

/** The place as kept (text); nothing when it's in its corner or what's kept isn't a place */
export function readPlace(text: string | null): PanelPlace | null {
  try {
    const p = JSON.parse(text ?? 'null') as Partial<PanelPlace> | null
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: p.x as number, y: p.y as number } : null
  } catch {
    return null
  }
}

/** Where the composer was put last time (nothing: in its corner) */
export function keptPlace(): PanelPlace | null {
  try {
    return readPlace(localStorage.getItem(KEY))
  } catch {
    return null
  }
}

export function keepPlace(p: PanelPlace | null): void {
  try {
    if (p) localStorage.setItem(KEY, JSON.stringify({ x: Math.round(p.x), y: Math.round(p.y) }))
    else localStorage.removeItem(KEY)
  } catch {
    // Not remembered: it floats there until the composer closes
  }
}
