import { t } from '@renderer/i18n'
import { isConnectionError } from './connection'
import type { PendingChange, ReplayOutcome } from './offline-queue'

// Sending the changes made offline: what a server's answer means for the change. A server that's busy,
// down for maintenance or asking to sign in again hasn't refused the change, so it's kept and tried
// again later; only an answer that will be the same next time (not allowed, not found, not valid) drops
// it. One place for every part that sends changes (calendar, tasks, notes, mail).

/** What to do with a change the server answered with this HTTP status */
export type StatusVerdict = 'ok' | 'retry' | 'drop'

/**
 * - 2xx: made;
 * - no answer (0), 401 (signed out for now), 408, 423 (locked), 425, 429 and every 5xx: kept, tried again;
 * - any other: the server refused it for good.
 */
export function statusVerdict(status: number | undefined | null): StatusVerdict {
  if (!status || !Number.isFinite(status)) return 'retry'
  if (status >= 200 && status < 300) return 'ok'
  if (status === 401 || status === 408 || status === 423 || status === 425 || status === 429) return 'retry'
  if (status >= 500) return 'retry'
  return 'drop'
}

/** Thrown by a part sending a change the server didn't take for now: the change is kept and tried again */
export class RetryLater extends Error {
  constructor(
    message: string,
    readonly status?: number,
    /** How long the server asked to wait (its Retry-After), ms */
    readonly retryAfterMs?: number
  ) {
    super(message)
    this.name = 'RetryLater'
  }
}

/** The HTTP status an error carries: its own `status`, or the "HTTP 503" in its text */
export function errorStatus(err: unknown): number | undefined {
  const e = err as { message?: unknown; status?: unknown } | null
  if (typeof e?.status === 'number' && e.status > 0) return e.status
  const message = typeof e?.message === 'string' ? e.message : typeof err === 'string' ? err : ''
  const m = /\bHTTP (\d{3})\b/.exec(message)
  return m ? Number(m[1]) : undefined
}

/** An error that says it got no answer at all: status 0 (an OCS request whose fetch failed, in whatever words) */
const noAnswer = (err: unknown): boolean => (err as { status?: unknown } | null)?.status === 0

/**
 * Whether a change that failed like this is kept to try again: there was no connection (in words known as
 * such, or with status 0), or the server answered with something that passes (see statusVerdict)
 */
export function shouldRetry(err: unknown): boolean {
  if (err instanceof RetryLater || isConnectionError(err) || noAnswer(err)) return true
  const status = errorStatus(err)
  return status !== undefined && statusVerdict(status) === 'retry'
}

/**
 * For a part that reads the status itself: nothing for 2xx, throws RetryLater for an answer that passes,
 * and gives the outcome that drops the change for one that won't
 */
export function refusedOrRetry(
  status: number,
  text?: string,
  retryAfter?: string | null
): { failed: string } | undefined {
  const verdict = statusVerdict(status)
  if (verdict === 'ok') return undefined
  const message = text ?? `HTTP ${status}`
  if (verdict === 'retry') throw new RetryLater(message, status, retryAfterMs(retryAfter))
  return { failed: message }
}

/** A Retry-After header (seconds, or a date) as ms from now; undefined when there's none to read */
export function retryAfterMs(value: string | null | undefined, now = Date.now()): number | undefined {
  const v = value?.trim()
  if (!v) return undefined
  if (/^\d+$/.test(v)) return Number(v) * 1000
  const at = Date.parse(v)
  return Number.isNaN(at) ? undefined : Math.max(0, at - now)
}

/** How long the server asked to wait, when the error says */
export function errorRetryAfter(err: unknown): number | undefined {
  const ms = (err as { retryAfterMs?: unknown } | null)?.retryAfterMs
  return typeof ms === 'number' && Number.isFinite(ms) && ms >= 0 ? ms : undefined
}

const FIRST_WAIT = 30_000
const LONGEST_WAIT = 15 * 60_000
/** A server's own wish is followed up to this */
const LONGEST_ASKED = 60 * 60_000

/**
 * How long to wait before trying again after `failures` tries in a row (1 for the first): 30 s, 1 min,
 * 2 min, … up to 15 min, or as long as the server asked when that's longer
 */
export function retryWait(failures: number, askedMs?: number): number {
  const own = Math.min(LONGEST_WAIT, FIRST_WAIT * 2 ** Math.max(0, Math.min(failures, 16) - 1))
  return askedMs === undefined ? own : Math.max(own, Math.min(askedMs, LONGEST_ASKED))
}

/**
 * Whether the server answered with an error of its own (500, 507, …) rather than being away (502, 503,
 * 504) or asking to wait: one that may never pass for this change, however often it's tried
 */
export function isServerFault(err: unknown): boolean {
  if (isConnectionError(err)) return false
  const status = errorStatus(err)
  return status !== undefined && status >= 500
}

/** After this many tries a change the server keeps failing on is held, so the changes behind it get through */
export const TRIES_BEFORE_HELD = 8

/** The tries that didn't pass: how long each lane (a server's changes) waits, and how often a change failed */
export class RetryBook {
  private lanes = new Map<string, { failures: number; until: number }>()
  private tries = new Map<string, number>()

  /** Whether a lane may be tried now (its wait is over, or it never failed) */
  due(lane: string, now = Date.now()): boolean {
    return (this.lanes.get(lane)?.until ?? 0) <= now
  }

  /** A try that didn't pass: the lane waits, longer each time; gives the wait, ms */
  failed(lane: string, err: unknown, now = Date.now()): number {
    const failures = (this.lanes.get(lane)?.failures ?? 0) + 1
    const wait = retryWait(failures, errorRetryAfter(err))
    this.lanes.set(lane, { failures, until: now + wait })
    return wait
  }

  /** The server took a change: no more waiting */
  passed(lane: string): void {
    this.lanes.delete(lane)
  }

  /** Counts a try of a change the server failed on; gives how many there were */
  tried(changeId: string): number {
    const n = (this.tries.get(changeId) ?? 0) + 1
    this.tries.set(changeId, n)
    return n
  }

  forget(changeId: string): void {
    this.tries.delete(changeId)
  }
}

/**
 * A part's way of sending a change, made safe: a change the server didn't take for now is thrown back
 * to be kept (also when the part only said "HTTP 503"), and the lane waits before its next try. A change
 * the server itself keeps failing on (500) is held after a number of tries, with the reason, so those
 * behind it aren't kept waiting for ever; it's tried again by hand.
 */
export function keepingRetries(
  run: (change: PendingChange) => Promise<ReplayOutcome>,
  book: RetryBook,
  lane: string,
  now: () => number = Date.now
): (change: PendingChange) => Promise<ReplayOutcome> {
  return async (change) => {
    try {
      const outcome = await run(change)
      if (typeof outcome === 'object' && 'failed' in outcome) {
        const status = errorStatus(outcome.failed)
        if (status !== undefined && statusVerdict(status) === 'retry')
          throw new RetryLater(outcome.failed, status)
      }
      book.passed(lane)
      book.forget(change.id)
      return outcome
    } catch (err) {
      if (!shouldRetry(err)) {
        book.forget(change.id)
        throw err
      }
      if (isServerFault(err) && book.tried(change.id) >= TRIES_BEFORE_HELD) {
        book.forget(change.id)
        const detail = err instanceof Error ? err.message : String(err)
        return { held: t('chat:replay.held', { detail }) }
      }
      book.failed(lane, err, now())
      throw err
    }
  }
}
