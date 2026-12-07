import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stallWatch, timed, withTimeout } from './fetch-timeout'

/** A server that never answers, until the request is aborted */
const silent = (_input: unknown, init?: RequestInit): Promise<Response> =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
  })

/** A body handed out piece by piece by the test; it fails when the request is aborted */
function slowBody(init?: RequestInit): {
  stream: ReadableStream<Uint8Array>
  push(text: string): void
  end(): void
} {
  let out!: ReadableStreamDefaultController<Uint8Array>
  const stream = new ReadableStream<Uint8Array>({ start: (c) => void (out = c) })
  init?.signal?.addEventListener('abort', () => out.error(new DOMException('Aborted', 'AbortError')))
  return { stream, push: (text) => out.enqueue(new TextEncoder().encode(text)), end: () => out.close() }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('withTimeout', () => {
  it('gives up when the answer doesn’t start in time', async () => {
    const result = withTimeout(silent)('https://cloud.example/x').catch((e: Error) => e)
    await vi.advanceTimersByTimeAsync(29_000)
    await vi.advanceTimersByTimeAsync(1_100)
    const err = (await result) as Error
    expect(err.name).toBe('TimeoutError')
    expect(err.message).toBe('The server took too long to answer')
  })

  it('hands an answer on as it is', async () => {
    const fetch = withTimeout(async () => new Response('{"a":1}', { status: 207, headers: { ETag: '"x"' } }))
    const res = await fetch('https://cloud.example/x')
    expect(res.status).toBe(207)
    expect(res.headers.get('etag')).toBe('"x"')
    expect(await res.json()).toEqual({ a: 1 })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps the address the answer came from', async () => {
    const fetch = withTimeout(async () => {
      const res = new Response('ok')
      Object.defineProperty(res, 'url', { value: 'https://cloud.example/moved' })
      return res
    })
    expect((await fetch('https://cloud.example/x')).url).toBe('https://cloud.example/moved')
  })

  it('hands on answers without a body', async () => {
    const fetch = withTimeout(async () => new Response(null, { status: 304 }))
    expect((await fetch('https://cloud.example/x')).status).toBe(304)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('lets a long download run, as long as it keeps coming', async () => {
    let body!: ReturnType<typeof slowBody>
    const fetch = withTimeout(async (_i, init) => new Response((body = slowBody(init)).stream))
    const res = await fetch('https://cloud.example/big')
    const text = res.text()
    for (let i = 0; i < 10; i++) {
      await vi.advanceTimersByTimeAsync(50_000)
      body.push('x')
    }
    body.end()
    expect(await text).toBe('xxxxxxxxxx')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('gives up on a download that stands still', async () => {
    let body!: ReturnType<typeof slowBody>
    const fetch = withTimeout(async (_i, init) => new Response((body = slowBody(init)).stream))
    const res = await fetch('https://cloud.example/big')
    const text = res.text().catch((e: Error) => e)
    body.push('x')
    await vi.advanceTimersByTimeAsync(61_000)
    const err = (await text) as Error
    expect(err.name).toBe('TimeoutError')
    expect(err.message).toBe('The server stopped answering')
  })

  it('leaves a caller with its own signal alone', async () => {
    const own = new AbortController()
    const result = withTimeout(silent)('https://cloud.example/poll', { signal: own.signal }).catch(
      (e: Error) => e
    )
    await vi.advanceTimersByTimeAsync(300_000)
    own.abort()
    expect(((await result) as Error).name).toBe('AbortError')
  })

  it('takes the caller’s own time, with or without a signal', async () => {
    const own = new AbortController()
    const init = timed({ signal: own.signal }, { timeoutMs: 5000 })
    const result = withTimeout(silent)('https://cloud.example/x', init).catch((e: Error) => e)
    await vi.advanceTimersByTimeAsync(5100)
    expect(((await result) as Error).name).toBe('TimeoutError')

    const never = withTimeout(silent)('https://cloud.example/x', timed({}, { timeoutMs: 0 }))
    let settled = false
    void never.catch(() => (settled = true))
    await vi.advanceTimersByTimeAsync(600_000)
    expect(settled).toBe(false)
  })

  it('still cancels when the caller does, and doesn’t pass its own options on', async () => {
    const own = new AbortController()
    const seen: RequestInit[] = []
    const fetch = withTimeout((input, init) => {
      seen.push(init ?? {})
      return silent(input, init)
    })
    const result = fetch('https://cloud.example/x', timed({ signal: own.signal }, { timeoutMs: 5000 })).catch(
      (e: Error) => e
    )
    own.abort()
    expect(((await result) as Error).name).toBe('AbortError')
    expect(seen[0]).not.toHaveProperty('timeoutMs')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('gives a large body going out more time', async () => {
    const body = new Uint8Array(64 * 1024 * 60)
    const result = withTimeout(silent)('https://cloud.example/x', { method: 'PUT', body }).catch(
      (e: Error) => e
    )
    let settled = false
    void result.then(() => (settled = true))
    await vi.advanceTimersByTimeAsync(80_000)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(11_000)
    expect(settled).toBe(true)
  })
})

describe('stallWatch', () => {
  it('says so when nothing moved for too long', () => {
    let now = 0
    const watch = stallWatch(60_000, () => now)
    watch.progress(10)
    now = 59_000
    expect(watch.stalled()).toBe(false)
    watch.progress(20)
    now = 118_000
    expect(watch.stalled()).toBe(false)
    // The same amount again isn't progress
    watch.progress(20)
    now = 121_000
    expect(watch.stalled()).toBe(true)
  })
})
