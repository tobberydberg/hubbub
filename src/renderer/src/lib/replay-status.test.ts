import { describe, expect, it } from 'vitest'
import { replayChanges, type PendingChange, type ReplayOutcome } from './offline-queue'
import {
  RetryBook,
  RetryLater,
  TRIES_BEFORE_HELD,
  errorRetryAfter,
  errorStatus,
  isServerFault,
  keepingRetries,
  refusedOrRetry,
  retryAfterMs,
  retryWait,
  shouldRetry,
  statusVerdict
} from './replay-status'

describe('statusVerdict', () => {
  it('takes 2xx as made', () => {
    for (const s of [200, 201, 204, 207]) expect(statusVerdict(s)).toBe('ok')
  })

  it('keeps a change the server didn’t take for now', () => {
    for (const s of [0, undefined, null, 401, 408, 423, 425, 429, 500, 502, 503, 504, 507])
      expect(statusVerdict(s)).toBe('retry')
  })

  it('drops only what the server refused for good', () => {
    for (const s of [400, 403, 404, 405, 409, 412, 413, 415, 422]) expect(statusVerdict(s)).toBe('drop')
  })
})

describe('shouldRetry', () => {
  it('keeps a change that didn’t reach the server', () => {
    expect(shouldRetry(new Error('net::ERR_INTERNET_DISCONNECTED'))).toBe(true)
    expect(shouldRetry(new Error('aborted'))).toBe(true)
  })

  it('keeps one that got no answer at all (status 0), whatever its words', () => {
    // An OCS request that never got an answer says so with status 0; its words are the network layer's
    for (const message of [
      'fetch failed',
      'net::ERR_HTTP2_PROTOCOL_ERROR',
      'The server stopped answering',
      ''
    ])
      expect(shouldRetry(Object.assign(new Error(message), { status: 0 })), message).toBe(true)
    expect(shouldRetry({ message: 'net::ERR_SSL_PROTOCOL_ERROR', status: 0 })).toBe(true)
    // Without a status, unknown words still aren't taken for a lost connection
    expect(shouldRetry(new Error('fetch failed'))).toBe(false)
  })

  it('keeps one answered with a passing status, in the error or in its text', () => {
    expect(shouldRetry({ message: 'Too many requests', status: 429 })).toBe(true)
    expect(shouldRetry(new Error('HTTP 500'))).toBe(true)
    expect(shouldRetry(new Error('The event could not be read (HTTP 503)'))).toBe(true)
    expect(shouldRetry(new Error('The event could not be saved (HTTP 423)'))).toBe(true)
    expect(shouldRetry(new RetryLater('later'))).toBe(true)
  })

  it('doesn’t keep one the server refused, or one that failed for another reason', () => {
    expect(shouldRetry({ message: 'Not found', status: 404 })).toBe(false)
    expect(shouldRetry(new Error('HTTP 403'))).toBe(false)
    expect(shouldRetry(new Error('You may not change events in this calendar'))).toBe(false)
    expect(shouldRetry(new Error('The task couldn’t be read'))).toBe(false)
  })
})

describe('refusedOrRetry', () => {
  it('says nothing for a change that was made', () => {
    expect(refusedOrRetry(204)).toBeUndefined()
  })

  it('throws to keep the change, with how long the server asked to wait', () => {
    try {
      refusedOrRetry(503, undefined, '120')
      expect.unreachable()
    } catch (err) {
      expect(err).toBeInstanceOf(RetryLater)
      expect(errorStatus(err)).toBe(503)
      expect(errorRetryAfter(err)).toBe(120_000)
      expect(shouldRetry(err)).toBe(true)
    }
  })

  it('gives the outcome that drops a refused change', () => {
    expect(refusedOrRetry(403)).toEqual({ failed: 'HTTP 403' })
    expect(refusedOrRetry(400, 'The task isn’t valid')).toEqual({ failed: 'The task isn’t valid' })
  })
})

describe('retryAfterMs', () => {
  it('reads seconds and dates', () => {
    expect(retryAfterMs('30')).toBe(30_000)
    const now = Date.parse('2026-01-05T10:00:00Z')
    expect(retryAfterMs('Mon, 05 Jan 2026 10:01:00 GMT', now)).toBe(60_000)
    expect(retryAfterMs('Mon, 05 Jan 2026 09:00:00 GMT', now)).toBe(0)
  })

  it('is undefined without one that can be read', () => {
    expect(retryAfterMs(undefined)).toBeUndefined()
    expect(retryAfterMs('')).toBeUndefined()
    expect(retryAfterMs('soon')).toBeUndefined()
  })
})

describe('retryWait', () => {
  it('waits longer each time, up to a quarter of an hour', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 50].map((n) => retryWait(n))).toEqual([
      30_000, 60_000, 120_000, 240_000, 480_000, 900_000, 900_000, 900_000
    ])
  })

  it('waits as long as the server asked, within an hour', () => {
    expect(retryWait(1, 120_000)).toBe(120_000)
    expect(retryWait(1, 5_000)).toBe(30_000)
    expect(retryWait(1, 86_400_000)).toBe(3_600_000)
  })
})

describe('isServerFault', () => {
  it('tells a server failing on the change from one that’s away', () => {
    expect(isServerFault(new Error('HTTP 500'))).toBe(true)
    expect(isServerFault({ message: 'Insufficient storage', status: 507 })).toBe(true)
    expect(isServerFault(new Error('HTTP 503'))).toBe(false)
    expect(isServerFault(new Error('HTTP 429'))).toBe(false)
    expect(isServerFault(new Error('net::ERR_CONNECTION_REFUSED'))).toBe(false)
  })
})

let n = 0
const change = (target: string): PendingChange => ({
  id: `c${++n}`,
  target,
  kind: 'task.put',
  op: 'update',
  at: n,
  label: `Changed ${target}`,
  data: {}
})

/** Sends a queue once, as sync/offline.ts does */
const send = (
  queue: PendingChange[],
  run: (c: PendingChange) => Promise<ReplayOutcome>,
  book: RetryBook,
  now = 0
): ReturnType<typeof replayChanges> =>
  replayChanges(
    queue,
    keepingRetries(run, book, 'lane', () => now),
    { isConnectionError: shouldRetry }
  )

describe('changes made offline, sent to a server that’s having a moment', () => {
  it('keeps a change answered 503, 429, 423 or 401, in whichever way the part says it', async () => {
    const answers: ((c: PendingChange) => Promise<ReplayOutcome>)[] = [
      async () => ({ failed: 'HTTP 503' }),
      async () => {
        throw new Error('HTTP 429')
      },
      async () => {
        throw new Error('The event could not be saved (HTTP 423)')
      },
      async () => {
        throw Object.assign(new Error('Unauthorized'), { status: 401 })
      },
      async () => {
        throw Object.assign(new Error('net::ERR_HTTP2_PROTOCOL_ERROR'), { status: 0 })
      },
      async () => refusedOrRetry(500) ?? 'done'
    ]
    for (const run of answers) {
      const a = change('task:1')
      const b = change('task:2')
      const r = await send([a, b], run, new RetryBook())
      expect(r.remaining).toEqual([a, b])
      expect(r.problems).toEqual([])
      expect(r.sent).toBe(0)
    }
  })

  it('sends it once the server is back', async () => {
    const a = change('task:1')
    const book = new RetryBook()
    let up = false
    const run = async (): Promise<ReplayOutcome> => (up ? 'done' : { failed: 'HTTP 503' })
    const first = await send([a], run, book)
    up = true
    const second = await send(first.remaining, run, book)
    expect(second.remaining).toEqual([])
    expect(second.sent).toBe(1)
    expect(book.due('lane', 0)).toBe(true)
  })

  it('drops only a change the server refused for good, and goes on with the rest', async () => {
    const a = change('task:1')
    const b = change('task:2')
    const r = await send([a, b], async (c) => (c === a ? { failed: 'HTTP 403' } : 'done'), new RetryBook())
    expect(r.problems).toEqual([{ change: a, kind: 'failed', text: 'HTTP 403' }])
    expect(r.remaining).toEqual([])
    expect(r.sent).toBe(1)
  })

  it('waits longer after each try, as long as the server asks, and not at all once it took a change', async () => {
    const book = new RetryBook()
    const a = change('task:1')
    let answer: ReplayOutcome | Error = new RetryLater('HTTP 503', 503)
    const run = async (): Promise<ReplayOutcome> => {
      if (answer instanceof Error) throw answer
      return answer
    }
    expect(book.due('lane', 0)).toBe(true)
    await send([a], run, book, 0)
    expect(book.due('lane', 29_999)).toBe(false)
    expect(book.due('lane', 30_000)).toBe(true)
    await send([a], run, book, 30_000)
    expect(book.due('lane', 89_999)).toBe(false)
    expect(book.due('lane', 90_000)).toBe(true)
    // Another server's changes don't wait for this one
    expect(book.due('other', 30_000)).toBe(true)
    answer = new RetryLater('HTTP 429', 429, 600_000)
    await send([a], run, book, 90_000)
    expect(book.due('lane', 689_999)).toBe(false)
    expect(book.due('lane', 690_000)).toBe(true)
    answer = 'done'
    await send([a], run, book, 690_000)
    expect(book.due('lane', 690_000)).toBe(true)
  })

  it('holds a change the server itself keeps failing on, so those behind it get through', async () => {
    const book = new RetryBook()
    const bad = change('task:1')
    const good = change('task:2')
    const run = async (c: PendingChange): Promise<ReplayOutcome> => {
      if (c.id === bad.id) throw new Error('HTTP 500')
      return 'done'
    }
    let queue = [bad, good]
    for (let i = 1; i < TRIES_BEFORE_HELD; i++) {
      const r = await send(queue, run, book)
      expect(r.remaining).toEqual([bad, good])
      queue = r.remaining
    }
    const r = await send(queue, run, book)
    expect(r.sent).toBe(1)
    expect(r.remaining).toHaveLength(1)
    expect(r.remaining[0]).toMatchObject({ id: bad.id, error: expect.stringContaining('HTTP 500') })
    expect(r.problems).toMatchObject([{ kind: 'held' }])
  })

  it('never holds a change for a server that’s away, however long', async () => {
    const book = new RetryBook()
    const a = change('task:1')
    for (let i = 0; i < TRIES_BEFORE_HELD * 3; i++) {
      const r = await send(
        [a],
        async () => {
          throw new Error('HTTP 503')
        },
        book
      )
      expect(r.remaining).toEqual([a])
    }
  })
})
