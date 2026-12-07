import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The conversation's messages as they come from the server: merged, followed by long polling, older
// pages, catching up, threads. Talk is a stand-in; the store is the real one.

const h = vi.hoisted(() => {
  const kept = new Map<string, string>()
  globalThis.localStorage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k)
  } as Storage
  return {
    messages: vi.fn<(token: string, query: Record<string, unknown>) => Promise<unknown>>(),
    context: vi.fn<(token: string, id: number, limit: number) => Promise<unknown>>(),
    abort: vi.fn<(requestId: string) => Promise<void>>()
  }
})

vi.mock('@renderer/api/talk', () => ({
  talk: () => ({
    messages: (token: string, query: Record<string, unknown>) => h.messages(token, query),
    context: (token: string, id: number, limit: number) => h.context(token, id, limit)
  }),
  TalkError: class TalkError extends Error {
    constructor(
      message: string,
      readonly status: number
    ) {
      super(message)
    }
  }
}))

import type { ChatMessage } from '@shared/talk-types'
import { TalkError } from '@renderer/api/talk'
import { chatKey, emptyChat, useApp } from '@renderer/store/app'
import { applyMessages, catchUp, ChatPoller, loadInitial, loadOlder, loadThread } from './chat'

const key = chatKey('acc', 'room1')
const chat = (): ReturnType<typeof useApp.getState>['chats'][string] => useApp.getState().chats[key]
const message = (id: number, extra: Partial<ChatMessage> = {}): ChatMessage =>
  ({
    id,
    token: 'room1',
    actorType: 'users',
    actorId: 'bob',
    actorDisplayName: 'Bob',
    message: `m${id}`,
    messageParameters: [],
    messageType: 'comment',
    systemMessage: '',
    timestamp: id,
    ...extra
  }) as ChatMessage
const page = (
  msgs: (number | ChatMessage)[],
  extra: Record<string, unknown> = {}
): Record<string, unknown> => {
  const list = msgs.map((m) => (typeof m === 'number' ? message(m) : m))
  return {
    messages: list,
    lastGiven: list.length ? Math.max(...list.map((m) => m.id)) : null,
    notModified: false,
    lastCommonRead: null,
    ...extra
  }
}
const notModified = { messages: [], lastGiven: null, notModified: true, lastCommonRead: null }
const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i)
/** A long poll that is still waiting */
const waiting = (): Promise<unknown> => new Promise(() => undefined)
const lastKnown = (call: number): unknown => h.messages.mock.calls[call]?.[1].lastKnownMessageId

/** A conversation loaded up to `newest` */
function loaded(ids: number[]): void {
  useApp.setState((s) => {
    const c = emptyChat()
    for (const id of ids) c.byId[id] = message(id)
    c.ids = [...ids]
    c.newestId = Math.max(0, ...ids)
    c.oldestCursor = ids[0] ?? null
    c.loaded = true
    s.chats[key] = c
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  h.abort.mockReset().mockResolvedValue(undefined)
  vi.stubGlobal('window', { hubbub: { abortRequest: h.abort } })
  h.messages.mockReset()
  h.context.mockReset()
  useApp.setState((s) => {
    s.chats = {}
    s.accounts.acc = {
      rooms: { room1: { token: 'room1', unreadMessages: 0, lastReadMessage: 0, lastCommonReadMessage: 0 } }
    } as never
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('merging messages from the server', () => {
  it('lists each message once, in id order, however often and in whatever order they arrive', () => {
    expect(applyMessages(key, [message(3), message(1)])).toEqual([3, 1])
    expect(applyMessages(key, [message(2), message(3)])).toEqual([2])
    expect(applyMessages(key, [message(1)])).toEqual([])
    expect(chat().ids).toEqual([1, 2, 3])
    expect(chat().newestId).toBe(3)
  })

  it('keeps the newest copy of a message that comes again', () => {
    applyMessages(key, [message(1)])
    applyMessages(key, [message(1, { message: 'changed' })])
    expect(chat().byId[1].message).toBe('changed')
    expect(chat().ids).toEqual([1])
  })

  it('counts hidden system messages as seen, so they are not asked for again', () => {
    applyMessages(key, [message(1)])
    applyMessages(key, [message(5, { systemMessage: 'call_joined', messageType: 'system' })])
    expect(chat().ids).toEqual([1])
    expect(chat().newestId).toBe(5)
  })

  it('never lowers the newest id when older messages arrive', () => {
    applyMessages(key, [message(50)])
    applyMessages(key, [message(10), message(20)])
    expect(chat().newestId).toBe(50)
  })

  it('applies an edit to the message it changed, which keeps the message it replies to', () => {
    const original = message(1)
    applyMessages(key, [original, message(2, { parent: original })])
    applyMessages(key, [
      message(3, {
        systemMessage: 'message_edited',
        messageType: 'system',
        parent: message(2, { message: 'm2, edited', lastEditTimestamp: 3 })
      })
    ])
    expect(chat().byId[2].message).toBe('m2, edited')
    expect(chat().byId[2].parent).toEqual(original)
    expect(chat().ids).toEqual([1, 2])
    expect(chat().newestId).toBe(3)
  })

  it('shows a deleted message as deleted, without adding the deletion as a message', () => {
    applyMessages(key, [message(1)])
    applyMessages(key, [
      message(2, {
        systemMessage: 'message_deleted',
        messageType: 'system',
        parent: message(1, { message: 'Message deleted by you', messageType: 'comment_deleted' })
      })
    ])
    expect(chat().byId[1].messageType).toBe('comment_deleted')
    expect(chat().ids).toEqual([1])
  })

  it('ignores an edit to a message that is not loaded', () => {
    applyMessages(key, [
      message(9, { systemMessage: 'message_edited', messageType: 'system', parent: message(4) })
    ])
    expect(chat().byId[4]).toBeUndefined()
    expect(chat().ids).toEqual([])
  })

  it('leaves out messages that have expired', () => {
    const past = Date.now() / 1000 - 60
    expect(applyMessages(key, [message(1, { expirationTimestamp: past }), message(2)])).toEqual([2])
    expect(chat().ids).toEqual([2])
  })

  it('takes the waiting copy of a sent message off the list when the server’s copy arrives', () => {
    useApp.setState((s) => {
      s.chats[key] = emptyChat()
      s.chats[key].pending = [
        { referenceId: 'mine', message: 'Hello', timestamp: 1 },
        { referenceId: 'other', message: 'Still sending', timestamp: 1 }
      ]
    })
    applyMessages(key, [message(7, { referenceId: 'mine', actorId: 'alice' })])
    expect(chat().pending.map((p) => p.referenceId)).toEqual(['other'])
    expect(chat().ids).toEqual([7])
  })

  it('counts a new reply in a native thread on its root, once', () => {
    applyMessages(key, [message(10, { isThread: true, threadId: 10, threadReplies: 1 })])
    const reply = message(12, { isThread: true, threadId: 10 })
    applyMessages(key, [reply], true)
    applyMessages(key, [reply], true)
    expect(chat().byId[10].threadReplies).toBe(2)
  })

  // The root's threadReplies comes from the server and already counts the replies there are
  it('counts a thread’s replies once when the thread is opened', async () => {
    h.context.mockResolvedValueOnce([message(10, { isThread: true, threadId: 10, threadReplies: 2 })])
    h.messages.mockResolvedValueOnce(
      page([message(11, { isThread: true, threadId: 10 }), message(12, { isThread: true, threadId: 10 })])
    )
    await loadThread('acc', 'room1', 10)
    expect(chat().byId[10].threadReplies).toBe(2)
  })

  it('doesn’t count replies on a root that came with them', () => {
    applyMessages(
      key,
      [
        message(10, { isThread: true, threadId: 10, threadReplies: 1 }),
        message(11, { isThread: true, threadId: 10 })
      ],
      true
    )
    expect(chat().byId[10].threadReplies).toBe(1)
  })

  it('doesn’t count replies read from the history (the root and the newest reply, from the Threads view)', () => {
    applyMessages(key, [
      message(10, { isThread: true, threadId: 10, threadReplies: 3 }),
      message(14, { isThread: true, threadId: 10 })
    ])
    applyMessages(key, [message(12, { isThread: true, threadId: 10 })])
    expect(chat().byId[10].threadReplies).toBe(3)
  })
})

describe('following a conversation (long polling)', () => {
  it('asks for what is new after the newest loaded message, and goes on from the newest it got', async () => {
    loaded([8, 9, 10])
    const seen: number[][] = []
    h.messages
      .mockResolvedValueOnce(page([11, 12]))
      .mockResolvedValueOnce(page([13]))
      .mockReturnValue(waiting())
    const poller = new ChatPoller('acc', 'room1', undefined, (ids) => seen.push(ids)).start()
    await vi.advanceTimersByTimeAsync(0)
    expect(h.messages).toHaveBeenCalledTimes(3)
    expect(h.messages.mock.calls[0][1]).toMatchObject({ lookIntoFuture: true, timeout: 30 })
    expect([lastKnown(0), lastKnown(1), lastKnown(2)]).toEqual([10, 12, 13])
    expect(seen).toEqual([[11, 12], [13]])
    expect(chat().ids).toEqual([8, 9, 10, 11, 12, 13])
    poller.stop()
  })

  it('reports only messages it didn’t have yet (one sent from here arrives twice)', async () => {
    loaded([10, 11])
    const seen: number[][] = []
    h.messages.mockResolvedValueOnce(page([11, 12])).mockReturnValue(waiting())
    const poller = new ChatPoller('acc', 'room1', undefined, (ids) => seen.push(ids)).start()
    await vi.advanceTimersByTimeAsync(0)
    expect(seen).toEqual([[12]])
    poller.stop()
  })

  it('doesn’t report a page of edits and reactions as new messages, but follows on after it', async () => {
    loaded([10])
    const onNew = vi.fn()
    h.messages
      .mockResolvedValueOnce(
        page([message(11, { systemMessage: 'reaction', messageType: 'system', parent: message(10) })])
      )
      .mockReturnValue(waiting())
    const poller = new ChatPoller('acc', 'room1', undefined, onNew).start()
    await vi.advanceTimersByTimeAsync(0)
    expect(onNew).not.toHaveBeenCalled()
    expect(lastKnown(1)).toBe(11)
    poller.stop()
  })

  it('asks again from the same place when there was nothing new', async () => {
    loaded([10])
    const onNew = vi.fn()
    h.messages.mockResolvedValueOnce(notModified).mockReturnValue(waiting())
    const poller = new ChatPoller('acc', 'room1', undefined, onNew).start()
    await vi.advanceTimersByTimeAsync(0)
    expect(h.messages).toHaveBeenCalledTimes(2)
    expect(lastKnown(1)).toBe(10)
    expect(onNew).not.toHaveBeenCalled()
    poller.stop()
  })

  it('waits longer after each failure, up to 30 s, and starts over after one that worked', async () => {
    loaded([10])
    h.messages.mockRejectedValue(new Error('offline'))
    const poller = new ChatPoller('acc', 'room1', undefined, () => undefined).start()
    const calls = (): number => h.messages.mock.calls.length
    await vi.advanceTimersByTimeAsync(0)
    expect(calls()).toBe(1)
    // 1 s, 2 s, 4 s, … 16 s, then 30 s at the most
    for (const wait of [1000, 2000, 4000, 8000, 16_000, 30_000, 30_000]) {
      await vi.advanceTimersByTimeAsync(wait - 1)
      const before = calls()
      await vi.advanceTimersByTimeAsync(1)
      expect(calls()).toBe(before + 1)
    }
    // Back: one that works, then a failure is tried again after a second
    h.messages.mockResolvedValueOnce(notModified).mockRejectedValueOnce(new Error('offline'))
    await vi.advanceTimersByTimeAsync(30_000)
    const before = calls()
    await vi.advanceTimersByTimeAsync(1000)
    expect(calls()).toBe(before + 1)
    poller.stop()
  })

  it.each([404, 403])(
    'stops for good when the server answers %i (gone, or no longer yours)',
    async (status) => {
      loaded([10])
      vi.spyOn(console, 'warn').mockImplementation(() => undefined)
      h.messages.mockRejectedValue(new TalkError('No', status))
      const poller = new ChatPoller('acc', 'room1', undefined, () => undefined).start()
      await vi.advanceTimersByTimeAsync(5 * 60_000)
      expect(h.messages).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(0)
      poller.stop()
    }
  )

  it('when stopped, aborts the request under way and drops its late answer', async () => {
    loaded([10])
    let answer: (v: unknown) => void = () => undefined
    h.messages.mockReturnValueOnce(new Promise((r) => (answer = r)))
    const onNew = vi.fn()
    const poller = new ChatPoller('acc', 'room1', undefined, onNew).start()
    await vi.advanceTimersByTimeAsync(0)
    const requestId = h.messages.mock.calls[0][1].requestId
    poller.stop()
    expect(h.abort).toHaveBeenCalledWith(requestId)
    answer(page([11]))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(onNew).not.toHaveBeenCalled()
    expect(chat().ids).toEqual([10])
    expect(h.messages).toHaveBeenCalledTimes(1)
  })

  it('stopped while waiting after a failure, it doesn’t ask again', async () => {
    loaded([10])
    h.messages.mockRejectedValue(new Error('offline'))
    const poller = new ChatPoller('acc', 'room1', undefined, () => undefined).start()
    await vi.advanceTimersByTimeAsync(500)
    poller.stop()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(h.messages).toHaveBeenCalledTimes(1)
  })

  it('aborts only its own request: the poller of the next conversation goes on', async () => {
    loaded([10])
    useApp.setState(
      (s) => void (s.chats[chatKey('acc', 'room2')] = { ...emptyChat(), loaded: true, newestId: 5 })
    )
    h.messages.mockReturnValue(waiting())
    const first = new ChatPoller('acc', 'room1', undefined, () => undefined).start()
    const second = new ChatPoller('acc', 'room2', undefined, () => undefined).start()
    await vi.advanceTimersByTimeAsync(0)
    const [firstId, secondId] = h.messages.mock.calls.map((c) => c[1].requestId)
    expect(firstId).not.toBe(secondId)
    first.stop()
    expect(h.abort).toHaveBeenCalledTimes(1)
    expect(h.abort).toHaveBeenCalledWith(firstId)
    second.stop()
  })

  it('moves the "read by everyone" marker forward, never back', async () => {
    loaded([10])
    useApp.setState((s) => void (s.accounts.acc.rooms.room1.lastCommonReadMessage = 9))
    h.messages
      .mockResolvedValueOnce({ ...notModified, lastCommonRead: 8 })
      .mockResolvedValueOnce({ ...notModified, lastCommonRead: 10 })
      .mockReturnValue(waiting())
    const poller = new ChatPoller('acc', 'room1', undefined, () => undefined).start()
    await vi.advanceTimersByTimeAsync(0)
    expect(useApp.getState().accounts.acc.rooms.room1.lastCommonReadMessage).toBe(10)
    poller.stop()
  })

  it('follows a thread by its id, also when its conversation isn’t loaded', async () => {
    useApp.setState((s) => void (s.chats[key] = { ...emptyChat(), newestId: 40 }))
    h.messages.mockReturnValue(waiting())
    const poller = new ChatPoller('acc', 'room1', 40, () => undefined).start()
    await vi.advanceTimersByTimeAsync(0)
    expect(h.messages.mock.calls[0][1]).toMatchObject({
      lookIntoFuture: true,
      lastKnownMessageId: 40,
      threadId: 40
    })
    poller.stop()
  })
})

describe('the first page of a conversation', () => {
  it('marks where the unread messages start, and that there are older ones', async () => {
    useApp.setState((s) => {
      s.accounts.acc.rooms.room1.unreadMessages = 2
      s.accounts.acc.rooms.room1.lastReadMessage = 198
    })
    h.messages.mockResolvedValueOnce({ ...page(range(101, 200)), lastGiven: 101 })
    await loadInitial('acc', 'room1')
    expect(h.messages.mock.calls[0][1]).toMatchObject({ lookIntoFuture: false, limit: 100 })
    expect(chat()).toMatchObject({ loaded: true, unreadFromId: 198, oldestCursor: 101, hasMoreOlder: true })
  })

  it('knows the start is reached when the page isn’t full', async () => {
    h.messages.mockResolvedValueOnce(page([1, 2, 3]))
    await loadInitial('acc', 'room1')
    expect(chat()).toMatchObject({ unreadFromId: null, hasMoreOlder: false })
  })
})

describe('loading older messages', () => {
  beforeEach(async () => {
    h.messages.mockResolvedValueOnce({ ...page(range(101, 200)), lastGiven: 101 })
    await loadInitial('acc', 'room1')
    h.messages.mockClear()
  })

  it('adds the page before the oldest one loaded, and knows when the start is reached', async () => {
    h.messages.mockResolvedValueOnce({ ...page(range(61, 100)), lastGiven: 61 })
    await loadOlder('acc', 'room1')
    expect(h.messages.mock.calls[0][1]).toMatchObject({ lookIntoFuture: false, lastKnownMessageId: 101 })
    expect(chat().ids).toEqual(range(61, 200))
    expect(chat()).toMatchObject({ oldestCursor: 61, hasMoreOlder: false, loadingOlder: false })
    // Nothing more is asked for
    await loadOlder('acc', 'room1')
    expect(h.messages).toHaveBeenCalledTimes(1)
  })

  it('asks once while a page is on its way', async () => {
    h.messages.mockResolvedValueOnce({ ...page(range(1, 100)), lastGiven: 1 })
    await Promise.all([loadOlder('acc', 'room1'), loadOlder('acc', 'room1')])
    expect(h.messages).toHaveBeenCalledTimes(1)
  })

  it('can be tried again by scrolling up after it failed', async () => {
    h.messages.mockRejectedValueOnce(new Error('offline'))
    await loadOlder('acc', 'room1')
    expect(chat()).toMatchObject({ hasMoreOlder: true, loadingOlder: false, oldestCursor: 101 })
    h.messages.mockResolvedValueOnce({ ...page(range(1, 100)), lastGiven: 1 })
    await loadOlder('acc', 'room1')
    expect(chat().ids).toHaveLength(200)
  })
})

describe('catching up', () => {
  it('fetches page after page until it has everything new, without waiting for more', async () => {
    loaded([10])
    h.messages.mockResolvedValueOnce(page(range(11, 110))).mockResolvedValueOnce(page(range(111, 130)))
    await catchUp('acc', 'room1')
    expect(h.messages).toHaveBeenCalledTimes(2)
    expect(h.messages.mock.calls[0][1]).toMatchObject({ lookIntoFuture: true, timeout: 0 })
    expect([lastKnown(0), lastKnown(1)]).toEqual([10, 110])
    expect(chat().newestId).toBe(130)
  })

  it('stops when there is nothing new', async () => {
    loaded([10])
    h.messages.mockResolvedValueOnce(notModified)
    await catchUp('acc', 'room1')
    expect(h.messages).toHaveBeenCalledTimes(1)
  })

  it('never asks more than ten pages in one go', async () => {
    loaded([0])
    let next = 1
    h.messages.mockImplementation(async () => {
      const ids = range(next, next + 99)
      next += 100
      return page(ids)
    })
    await catchUp('acc', 'room1')
    expect(h.messages).toHaveBeenCalledTimes(10)
  })

  it('leaves the conversation as it was when offline', async () => {
    loaded([10])
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    h.messages.mockRejectedValueOnce(new Error('offline'))
    await expect(catchUp('acc', 'room1')).resolves.toBeUndefined()
    expect(chat().ids).toEqual([10])
  })
})

describe('opening a thread', () => {
  it('fetches its first message when it isn’t loaded, then its replies', async () => {
    h.context.mockResolvedValueOnce([message(39), message(40, { isThread: true, threadId: 40 }), message(41)])
    h.messages.mockResolvedValueOnce(page([message(42, { isThread: true, threadId: 40 })]))
    await loadThread('acc', 'room1', 40)
    expect(h.context).toHaveBeenCalledWith('room1', 40, 1)
    expect(h.messages.mock.calls[0][1]).toMatchObject({ lookIntoFuture: false, threadId: 40 })
    // Only the root of what came around it
    expect(chat().ids).toEqual([40, 42])
    expect(chat().loadedThreads[40]).toBe(true)
  })

  it('doesn’t fetch the first message again when it is there', async () => {
    loaded([40])
    h.messages.mockResolvedValueOnce(page([]))
    await loadThread('acc', 'room1', 40)
    expect(h.context).not.toHaveBeenCalled()
    expect(chat().loadedThreads[40]).toBe(true)
  })

  it('isn’t marked loaded when its replies couldn’t be fetched', async () => {
    loaded([40])
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    h.messages.mockRejectedValueOnce(new Error('offline'))
    await loadThread('acc', 'room1', 40)
    expect(chat().loadedThreads[40]).toBeUndefined()
  })
})
