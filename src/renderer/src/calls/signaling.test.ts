import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignalingSettings } from '@shared/talk-types'
import { HpbSignaling, type SignalingHandlers } from './signaling'

interface Sent {
  id?: string
  type: string
  [key: string]: unknown
}

/** A WebSocket the test plays the signaling server for */
class FakeSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSED = 3
  static all: FakeSocket[] = []
  readyState = FakeSocket.CONNECTING
  sent: Sent[] = []
  onopen: (() => void) | null = null
  onerror: (() => void) | null = null
  onclose: (() => void) | null = null
  onmessage: ((e: { data: string }) => void) | null = null

  constructor(readonly url: string) {
    FakeSocket.all.push(this)
  }

  send(raw: string): void {
    this.sent.push(JSON.parse(raw) as Sent)
  }

  close(): void {
    if (this.readyState === FakeSocket.CLOSED) return
    this.readyState = FakeSocket.CLOSED
    queueMicrotask(() => this.onclose?.())
  }

  // --- The server's side ---

  accept(): void {
    if (this.readyState === FakeSocket.CLOSED) return
    this.readyState = FakeSocket.OPEN
    this.onopen?.()
  }

  /** The server can't be reached: an error, then the close */
  refuse(): void {
    this.readyState = FakeSocket.CLOSED
    this.onerror?.()
    this.onclose?.()
  }

  /** The connection is lost */
  drop(): void {
    this.readyState = FakeSocket.CLOSED
    this.onclose?.()
  }

  message(msg: Record<string, unknown>): void {
    this.onmessage?.({ data: JSON.stringify(msg) })
  }

  last(type: string): Sent | undefined {
    return this.sent.findLast((m) => m.type === type)
  }

  /** Answers the last request of this type */
  answer(type: string, body: Record<string, unknown>): void {
    this.message({ id: this.last(type)?.id, ...body })
  }

  welcome(sessionid = 'session-1'): void {
    this.answer('hello', {
      type: 'hello',
      hello: { sessionid, resumeid: `resume-${sessionid}`, server: { features: ['mcu'] } }
    })
  }
}

const settings = {
  signalingMode: 'external',
  server: 'https://hpb.example',
  helloAuthParams: { '2.0': { token: 't' } },
  stunservers: [],
  turnservers: []
} as unknown as SignalingSettings

const latest = (): FakeSocket => FakeSocket.all[FakeSocket.all.length - 1]
const flush = async (): Promise<void> => void (await vi.advanceTimersByTimeAsync(0))

function handlers(): SignalingHandlers & { states: string[]; resets: number } {
  const h = {
    states: [] as string[],
    resets: 0,
    message: (_from: string): void => undefined,
    join: () => undefined,
    leave: () => undefined,
    participants: () => undefined,
    reset: () => void h.resets++,
    connection: (state: string) => void h.states.push(state),
    closed: () => undefined,
    switchTo: () => undefined
  }
  return h
}

/** A signaling connection that is connected and in a room */
async function connected(): Promise<{ signaling: HpbSignaling; on: ReturnType<typeof handlers> }> {
  const on = handlers()
  const signaling = new HpbSignaling('https://cloud.example', settings, async () => settings, on)
  const ready = signaling.connect()
  latest().accept()
  await flush()
  latest().welcome()
  await ready
  const joined = signaling.joinRoom('room1', 'nc-session')
  latest().answer('room', { type: 'room', room: { roomid: 'room1' } })
  await joined
  return { signaling, on }
}

beforeEach(() => {
  vi.useFakeTimers()
  FakeSocket.all = []
  vi.stubGlobal('WebSocket', FakeSocket)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('reconnecting to the signaling server', () => {
  it('tries once per wait while the server can’t be reached', async () => {
    const { on } = await connected()
    latest().drop()
    expect(FakeSocket.all).toHaveLength(1)
    // 1 s, 2 s, 4 s, 8 s: each wait ends in exactly one new socket, which fails too
    let sockets = 1
    for (const wait of [1000, 2000, 4000, 8000]) {
      await vi.advanceTimersByTimeAsync(wait - 1)
      expect(FakeSocket.all).toHaveLength(sockets)
      await vi.advanceTimersByTimeAsync(1)
      expect(FakeSocket.all).toHaveLength(++sockets)
      latest().refuse()
      await flush()
    }
    expect(vi.getTimerCount()).toBe(1)
    expect(on.states.every((s) => s === 'reconnecting')).toBe(true)
  })

  it('resumes the session, without starting the call’s media over', async () => {
    const { signaling, on } = await connected()
    latest().drop()
    await vi.advanceTimersByTimeAsync(1000)
    latest().accept()
    await flush()
    expect(latest().last('hello')?.hello).toEqual({ version: '2.0', resumeid: 'resume-session-1' })
    latest().welcome()
    await flush()
    expect(on.states).toEqual(['reconnecting', 'connected'])
    expect(on.resets).toBe(0)
    expect(signaling.sessionId).toBe('session-1')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('starts a new session and joins the room again when the old one is gone', async () => {
    const { signaling, on } = await connected()
    latest().drop()
    await vi.advanceTimersByTimeAsync(1000)
    const ws = latest()
    ws.accept()
    await flush()
    ws.answer('hello', { type: 'error', error: { code: 'no_such_session', message: 'gone' } })
    await flush()
    expect(ws.last('hello')?.hello).toMatchObject({ version: '2.0', auth: { params: { token: 't' } } })
    ws.welcome('session-2')
    await flush()
    expect(ws.last('room')?.room).toEqual({ roomid: 'room1', sessionid: 'nc-session' })
    ws.answer('room', { type: 'room', room: { roomid: 'room1' } })
    await flush()
    expect(signaling.sessionId).toBe('session-2')
    expect(on.states).toEqual(['reconnecting', 'connected'])
    expect(on.resets).toBe(1)
  })

  it('stops trying after close()', async () => {
    const { signaling } = await connected()
    latest().drop()
    await vi.advanceTimersByTimeAsync(1000)
    latest().refuse()
    await flush()
    await signaling.close()
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(120_000)
    expect(FakeSocket.all).toHaveLength(2)
  })

  it('doesn’t come back into the room when closed while a reconnect is under way', async () => {
    const { signaling, on } = await connected()
    latest().drop()
    await vi.advanceTimersByTimeAsync(1000)
    // The new socket is still opening when the call is hung up
    const ws = latest()
    await signaling.close()
    ws.accept()
    await flush()
    expect(ws.sent).toEqual([])
    expect(ws.readyState).toBe(FakeSocket.CLOSED)
    await vi.advanceTimersByTimeAsync(120_000)
    expect(FakeSocket.all).toHaveLength(2)
    expect(on.states).toEqual(['reconnecting'])
  })

  it('ignores a socket it has let go of', async () => {
    const { on } = await connected()
    const first = latest()
    first.drop()
    await vi.advanceTimersByTimeAsync(1000)
    latest().accept()
    await flush()
    latest().welcome()
    await flush()
    // The old socket closing again, or still talking, changes nothing
    first.onclose?.()
    first.onmessage?.({ data: JSON.stringify({ type: 'bye' }) })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(FakeSocket.all).toHaveLength(2)
    expect(on.states).toEqual(['reconnecting', 'connected'])
  })

  it('can’t be connected again once closed', async () => {
    const { signaling } = await connected()
    void signaling.close()
    latest().answer('bye', { type: 'bye', bye: {} })
    await flush()
    await expect(signaling.connect()).rejects.toThrow()
    expect(FakeSocket.all).toHaveLength(1)
  })
})

describe('a signaling server that stopped answering', () => {
  it('doesn’t hold up hanging up: goodbye waits two seconds at most', async () => {
    const { signaling } = await connected()
    const ws = latest()
    let closed = false
    void signaling.close().then(() => (closed = true))
    expect(ws.last('bye')).toBeDefined()
    await vi.advanceTimersByTimeAsync(1999)
    expect(closed).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(closed).toBe(true)
    expect(ws.readyState).toBe(FakeSocket.CLOSED)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('fails joining instead of connecting forever', async () => {
    const on = handlers()
    const signaling = new HpbSignaling('https://cloud.example', settings, async () => settings, on)
    const ready = signaling.connect()
    const failed = expect(ready).rejects.toMatchObject({ code: 'timeout' })
    latest().accept()
    await vi.advanceTimersByTimeAsync(15_000)
    await failed
  })

  it('tries again when resuming the session gets no answer', async () => {
    const { on } = await connected()
    latest().drop()
    await vi.advanceTimersByTimeAsync(1000)
    const silent = latest()
    silent.accept()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(silent.readyState).toBe(FakeSocket.CLOSED)
    // The next try, after the 2 s wait
    await vi.advanceTimersByTimeAsync(2000)
    expect(FakeSocket.all).toHaveLength(3)
    latest().accept()
    await flush()
    latest().welcome()
    await flush()
    expect(on.states).toEqual(['reconnecting', 'reconnecting', 'connected'])
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('a signaling message that can’t be handled', () => {
  it('is skipped, and the next one still arrives', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { on } = await connected()
    const got: string[] = []
    on.message = (from: string) => {
      if (from === 'bad') throw new Error('handler failed')
      got.push(from)
    }
    const ws = latest()
    expect(() => ws.onmessage?.({ data: 'not json' })).not.toThrow()
    expect(() => ws.message({ type: 'message', message: {} })).not.toThrow()
    expect(() =>
      ws.message({ type: 'message', message: { sender: { sessionid: 'bad' }, data: { type: 'x' } } })
    ).not.toThrow()
    ws.message({ type: 'message', message: { sender: { sessionid: 'bob' }, data: { type: 'x' } } })
    expect(got).toEqual(['bob'])
    expect(warn).toHaveBeenCalledTimes(3)
    warn.mockRestore()
  })
})
