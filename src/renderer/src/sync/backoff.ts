// How long to wait before asking a server again that didn't answer, or answered "not now"; and
// noticing that the computer was asleep.

/** Waits never grow beyond this */
export const BACKOFF_MAX = 5 * 60_000
/** A server can ask for more patience than that, but not for more than this */
const RETRY_AFTER_MAX = 15 * 60_000

/** A Retry-After header (seconds, or a date) in ms from `now`; undefined when there is none to read */
export function retryAfterMs(value: string | undefined | null, now = Date.now()): number | undefined {
  if (!value) return undefined
  const text = value.trim()
  const ms = /^\d+$/.test(text) ? Number(text) * 1000 : Date.parse(text) - now
  if (!Number.isFinite(ms)) return undefined
  return Math.min(Math.max(ms, 0), RETRY_AFTER_MAX)
}

/**
 * The wait before the next try, after `failures` tries in a row failed: the usual interval doubled
 * for each further failure, up to BACKOFF_MAX, spread by a fifth either way so many clients don't all
 * come back in the same second. A wait the server asked for (Retry-After) is always kept.
 */
export function retryDelay(
  interval: number,
  failures: number,
  opts: { retryAfterMs?: number; random?: () => number } = {}
): number {
  if (failures <= 0) return Math.max(interval, opts.retryAfterMs ?? 0)
  const doubled = Math.min(interval * 2 ** Math.min(failures - 1, 16), BACKOFF_MAX)
  const jitter = 0.8 + 0.4 * (opts.random ?? Math.random)()
  return Math.max(Math.round(doubled * jitter), opts.retryAfterMs ?? 0)
}

const WAKE_TICK = 15_000
/** Timers of a hidden window can run a minute late; later than this, the computer was asleep */
const WAKE_DRIFT = 90_000

/**
 * Calls `onWake` when the computer was asleep: a timer tick that comes much later than it was due.
 * Returns how to stop watching.
 */
export function watchWake(
  onWake: (sleptMs: number) => void,
  tick = WAKE_TICK,
  drift = WAKE_DRIFT
): () => void {
  let last = Date.now()
  const timer = setInterval(() => {
    const now = Date.now()
    const late = now - last - tick
    last = now
    if (late > drift) onWake(late)
  }, tick)
  return () => clearInterval(timer)
}
