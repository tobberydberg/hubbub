// Pull to refresh in Mail's list, with a wheel or a trackpad: at the top of the list, keep scrolling up and a
// ring fills; when it's full and the scrolling stops, Mail looks for new mail. A gesture is a run of wheel
// events with no long pause between them (momentum included). Only one that starts with the list already
// at the top can pull: scrolling up to the top and on never does.

export interface PullState {
  /** The gesture going on: pulling at the top, or an ordinary scroll (none between gestures) */
  gesture: 'none' | 'pulling' | 'scrolling'
  /** How far it has been pulled (in wheel pixels, made heavier) */
  pull: number
  /** When the last wheel event came, ms */
  last: number
}

export const PULL_IDLE: PullState = { gesture: 'none', pull: 0, last: 0 }

/** Pulled this far, the ring is full */
export const PULL_FULL = 140
/** A pause this long (ms) without wheel events ends the gesture */
export const PULL_GAP = 200
/** Pulling is heavier than scrolling */
const RESISTANCE = 0.5

/** A wheel event: `deltaY` in pixels (negative is up), and where the list was scrolled to */
export function pullWheel(s: PullState, e: { deltaY: number; scrollTop: number; at: number }): PullState {
  const fresh = s.gesture === 'none' || e.at - s.last > PULL_GAP
  if (fresh) {
    if (e.scrollTop <= 0 && e.deltaY < 0)
      return { gesture: 'pulling', pull: -e.deltaY * RESISTANCE, last: e.at }
    return { gesture: 'scrolling', pull: 0, last: e.at }
  }
  if (s.gesture !== 'pulling') return { ...s, last: e.at }
  const pull = Math.max(0, s.pull - e.deltaY * RESISTANCE)
  // Scrolled back down past where it started: an ordinary scroll from here
  if (!pull && e.deltaY > 0) return { gesture: 'scrolling', pull: 0, last: e.at }
  return { gesture: 'pulling', pull, last: e.at }
}

/** How full the ring is, 0 to 1 */
export const pullProgress = (s: PullState): number =>
  s.gesture === 'pulling' ? Math.min(1, s.pull / PULL_FULL) : 0

/** The gesture stopped: whether to look for new mail */
export const pullDone = (s: PullState): boolean => s.gesture === 'pulling' && s.pull >= PULL_FULL

/** A wheel event's delta in pixels (some come in lines or pages) */
export const wheelPixels = (deltaY: number, mode: number, page = 800): number =>
  mode === 1 ? deltaY * 16 : mode === 2 ? deltaY * page : deltaY
