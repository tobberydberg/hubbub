// Every request the main process makes gives up when the server stops answering, instead of hanging for
// good (a sleeping laptop, a dead VPN, a proxy that holds the connection open). One wrapper does it, put
// around each session's fetch (see installRequestTimeouts in http.ts), so no caller can forget:
//
// - 30 seconds for the answer to start (longer for a large body going out);
// - after that no limit on the whole, only on silence: a download may take an hour, but not stand still
//   for a minute.
//
// A caller that brings its own signal has its own idea of how long to wait (a long poll, a slow send) and
// is left alone, unless it also says `timeoutMs`.

/** How long to wait for the answer to start */
export const ANSWER_TIMEOUT = 30_000
/** How long an answer under way may stand still */
export const IDLE_TIMEOUT = 60_000
/** A body going out gets a second more for every this many bytes (a slow 512 kbit/s line) */
const BYTES_PER_SECOND = 64 * 1024

export interface Timing {
  /** Milliseconds to wait for the answer to start; 0 for no limit */
  timeoutMs?: number
  /** Milliseconds the answer's body may stand still; 0 for no limit */
  idleMs?: number
}

type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

/** Request options with their own timing, for a session's fetch (which the wrapper is around) */
export function timed(init: RequestInit, timing: Timing): RequestInit {
  return { ...init, ...timing } as RequestInit
}

function timeoutError(what: string): Error {
  const err = new Error(what)
  err.name = 'TimeoutError'
  return err
}

function bodySize(body: unknown): number {
  if (typeof body === 'string') return body.length
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) return body.byteLength
  if (typeof Blob !== 'undefined' && body instanceof Blob) return body.size
  return 0
}

/** Statuses that never have a body (a Response can't be made with one) */
const NO_BODY = new Set([101, 103, 204, 205, 304])

/** A fetch that gives up on a server that doesn't answer, or stops halfway */
export function withTimeout(fetch: Fetch, defaults: Required<Timing> = defaultTiming): Fetch {
  return async (input, init) => {
    const own = (init ?? {}) as RequestInit & Timing
    const { timeoutMs, idleMs, ...rest } = own
    const callers = rest.signal ?? (input instanceof Request ? input.signal : undefined)
    // The caller's own signal is its own timing
    const leaveAlone = !!rest.signal && timeoutMs === undefined && idleMs === undefined
    if (leaveAlone) return fetch(input, rest)

    const answerMs =
      timeoutMs ?? defaults.timeoutMs + Math.ceil(bodySize(rest.body) / BYTES_PER_SECOND) * 1000
    const stillMs = idleMs ?? defaults.idleMs
    const controller = new AbortController()
    let timedOut: Error | null = null
    const giveUp = (what: string) => (): void => {
      timedOut = timeoutError(what)
      controller.abort(timedOut)
    }
    const cancelled = (): void => controller.abort(callers?.reason)
    if (callers?.aborted) cancelled()
    else callers?.addEventListener('abort', cancelled, { once: true })
    const done = (): void => callers?.removeEventListener('abort', cancelled)

    let timer = answerMs > 0 ? setTimeout(giveUp('The server took too long to answer'), answerMs) : undefined
    let res: Response
    try {
      res = await fetch(input, { ...rest, signal: controller.signal })
    } catch (err) {
      done()
      throw timedOut ?? err
    } finally {
      clearTimeout(timer)
    }
    if (!res.body || NO_BODY.has(res.status) || res.status < 200 || res.status > 599) {
      done()
      return res
    }

    // The body, handed on as it comes, each piece pushing the limit on silence further out
    const reader = res.body.getReader()
    const still = giveUp('The server stopped answering')
    const wait = (): void => {
      clearTimeout(timer)
      if (stillMs > 0) timer = setTimeout(still, stillMs)
    }
    const end = (): void => {
      clearTimeout(timer)
      done()
    }
    wait()
    const body = new ReadableStream<Uint8Array>({
      async pull(out) {
        try {
          const { done: over, value } = await reader.read()
          if (over) {
            end()
            out.close()
          } else {
            wait()
            out.enqueue(value)
          }
        } catch (err) {
          end()
          out.error(timedOut ?? err)
        }
      },
      cancel(reason) {
        end()
        return reader.cancel(reason)
      }
    })
    const wrapped = new Response(body, {
      status: res.status,
      statusText: res.statusText,
      headers: res.headers
    })
    for (const key of ['url', 'redirected', 'type'] as const) {
      Object.defineProperty(wrapped, key, { value: res[key], enumerable: true })
    }
    return wrapped
  }
}

const defaultTiming: Required<Timing> = { timeoutMs: ANSWER_TIMEOUT, idleMs: IDLE_TIMEOUT }

/**
 * Whether something going out with no way to watch the answer (an upload by net.request) has stood still
 * too long: `moved` is told each time progress is seen, and `stalled` asked now and then.
 */
export function stallWatch(idleMs = IDLE_TIMEOUT, now: () => number = Date.now) {
  let last = now()
  let seen = -1
  return {
    progress(amount: number): void {
      if (amount !== seen) {
        seen = amount
        last = now()
      }
    },
    stalled: (): boolean => now() - last > idleMs
  }
}
