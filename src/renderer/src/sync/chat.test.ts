import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  const kept = new Map<string, string>()
  globalThis.localStorage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k)
  } as Storage
  return { messages: vi.fn<(token: string, query: { lookIntoFuture: boolean }) => Promise<unknown>>() }
})

vi.mock('@renderer/api/talk', () => ({
  talk: () => ({ messages: (token: string, query: { lookIntoFuture: boolean }) => h.messages(token, query) }),
  TalkError: class TalkError extends Error {
    constructor(
      message: string,
      readonly status: number
    ) {
      super(message)
    }
  }
}))

import { chatKey, useApp } from '@renderer/store/app'
import { catchUp, ChatPoller, loadForPolling, loadInitial } from './chat'

const key = chatKey('acc', 'room1')
const chat = (): ReturnType<typeof useApp.getState>['chats'][string] => useApp.getState().chats[key]
const message = (id: number): Record<string, unknown> => ({
  id,
  token: 'room1',
  actorType: 'users',
  actorId: 'bob',
  message: `m${id}`,
  messageType: 'comment',
  systemMessage: '',
  timestamp: id
})
const page = (ids: number[]): Record<string, unknown> => ({
  messages: ids.map(message),
  lastGiven: ids.length ? Math.min(...ids) : null,
  notModified: false,
  lastCommonRead: null
})

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('window', { hubbub: { abortRequest: async () => undefined } })
  h.messages.mockReset()
  useApp.setState((s) => {
    s.chats = {}
    s.accounts.acc = { rooms: { room1: { token: 'room1', unreadMessages: 0 } } } as never
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('a conversation whose first load fails', () => {
  it('stays not loaded, with the error, until a load works', async () => {
    h.messages.mockRejectedValueOnce(new Error('Request timed out'))
    await loadInitial('acc', 'room1')
    expect(chat().loaded).toBe(false)
    expect(chat().error).toBe('Request timed out')
    expect(chat().newestId).toBe(0)
    h.messages.mockResolvedValueOnce(page([960, 959, 958]))
    await loadInitial('acc', 'room1')
    expect(chat().loaded).toBe(true)
    expect(chat().error).toBeUndefined()
    expect(chat().newestId).toBe(960)
  })

  it('is tried again, ever more slowly, and then followed from its newest message', async () => {
    h.messages
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(page([960, 959]))
    let done: boolean | null = null
    void loadForPolling('acc', 'room1', () => true).then((ok) => (done = ok))
    await vi.advanceTimersByTimeAsync(0)
    expect(h.messages).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1999)
    expect(h.messages).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(h.messages).toHaveBeenCalledTimes(2)
    // The error stays on screen during the further tries
    expect(chat().error).toBe('offline')
    await vi.advanceTimersByTimeAsync(4000)
    expect(h.messages).toHaveBeenCalledTimes(3)
    expect(done).toBe(true)
    // Every try asked for the newest messages; none looked into the future without a cursor
    for (const [, query] of h.messages.mock.calls) expect(query.lookIntoFuture).toBe(false)

    h.messages.mockReturnValue(new Promise(() => undefined))
    const poller = new ChatPoller('acc', 'room1', undefined, () => undefined).start()
    await vi.advanceTimersByTimeAsync(0)
    expect(h.messages).toHaveBeenLastCalledWith(
      'room1',
      expect.objectContaining({ lookIntoFuture: true, lastKnownMessageId: 960 })
    )
    poller.stop()
  })

  it('is given up when the conversation is no longer the one open', async () => {
    h.messages.mockRejectedValue(new Error('offline'))
    let open = true
    let done: boolean | null = null
    void loadForPolling('acc', 'room1', () => open).then((ok) => (done = ok))
    await vi.advanceTimersByTimeAsync(2000)
    expect(h.messages).toHaveBeenCalledTimes(2)
    open = false
    await vi.advanceTimersByTimeAsync(60_000)
    expect(done).toBe(false)
    expect(h.messages).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('is never polled from message 0', async () => {
    h.messages.mockRejectedValueOnce(new Error('offline'))
    await loadInitial('acc', 'room1')
    h.messages.mockClear()
    const poller = new ChatPoller('acc', 'room1', undefined, () => undefined).start()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(h.messages).not.toHaveBeenCalled()
    poller.stop()
  })

  it('is loaded, not walked through from its start, when asked to catch up', async () => {
    h.messages.mockRejectedValueOnce(new Error('offline'))
    await loadInitial('acc', 'room1')
    h.messages.mockClear()
    h.messages.mockResolvedValueOnce(page([960, 959]))
    await catchUp('acc', 'room1')
    expect(h.messages).toHaveBeenCalledTimes(1)
    expect(h.messages.mock.calls[0][1].lookIntoFuture).toBe(false)
    expect(chat().loaded).toBe(true)
  })
})
