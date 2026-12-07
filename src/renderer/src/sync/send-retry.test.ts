import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  const kept = new Map<string, string>()
  globalThis.localStorage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k)
  } as Storage
  return {
    send: vi.fn<(token: string, o: Record<string, unknown>) => Promise<unknown>>(),
    messages: vi.fn<(token: string, query: Record<string, unknown>) => Promise<unknown>>()
  }
})

vi.mock('@renderer/api/talk', () => ({
  talk: () => ({
    send: (token: string, o: Record<string, unknown>) => h.send(token, o),
    messages: (token: string, query: Record<string, unknown>) => h.messages(token, query)
  }),
  TalkError: class TalkError extends Error {}
}))
vi.mock('./engine', () => ({
  addAccountState: () => undefined,
  removeAccountState: () => undefined,
  getSync: () => undefined,
  keepUnreadWhileOpen: () => undefined,
  scheduleMarkRead: () => undefined
}))
vi.mock('./threads', () => ({ followAfterReply: () => undefined }))
vi.mock('@renderer/calls/call', () => ({
  requestCall: async () => undefined,
  startCall: async () => undefined
}))

import { chatKey, useApp } from '@renderer/store/app'
import { retryPending, sendMessage } from './actions'

const key = chatKey('acc', 'room1')
const chat = (): ReturnType<typeof useApp.getState>['chats'][string] => useApp.getState().chats[key]
const posted = (o: Record<string, unknown>, id: number): Record<string, unknown> => ({
  id,
  token: 'room1',
  actorType: 'users',
  actorId: 'alice',
  message: o.message,
  messageType: 'comment',
  systemMessage: '',
  timestamp: id,
  referenceId: o.referenceId
})
const nothingNew = { messages: [], lastGiven: null, notModified: true, lastCommonRead: null }

beforeEach(() => {
  h.send.mockReset()
  h.messages.mockReset()
  useApp.setState((s) => {
    s.accounts.acc = { rooms: { room1: { token: 'room1', unreadMessages: 0 } } } as never
    s.chats = {
      [key]: {
        byId: { 10: posted({ message: 'earlier', referenceId: 'r0' }, 10) as never },
        ids: [10],
        newestId: 10,
        oldestCursor: 10,
        hasMoreOlder: false,
        loadingOlder: false,
        loaded: true,
        unreadFromId: null,
        pending: [],
        loadedThreads: {}
      }
    }
  })
})

describe('sending a failed message again', () => {
  it('sends the same message: reference id, thread title and "notify nobody" included', async () => {
    h.send.mockRejectedValueOnce(new Error('Request timed out'))
    await sendMessage('acc', 'room1', 'Kick-off notes', { threadTitle: 'Kick-off', silent: true })
    expect(chat().pending).toHaveLength(1)
    expect(chat().pending[0].error).toBe('Request timed out')
    const first = h.send.mock.calls[0][1]
    expect(first).toMatchObject({ message: 'Kick-off notes', threadTitle: 'Kick-off', silent: true })

    h.messages.mockResolvedValueOnce(nothingNew)
    h.send.mockImplementationOnce(async (_token, o) => posted(o, 11))
    await retryPending('acc', 'room1', chat().pending[0].referenceId)
    expect(h.send).toHaveBeenCalledTimes(2)
    expect(h.send.mock.calls[1][1]).toEqual(first)
    expect(chat().pending).toHaveLength(0)
    expect(chat().ids).toEqual([10, 11])
  })

  it('doesn’t send it twice when the first try had reached the server after all', async () => {
    let sentTo: Record<string, unknown> = {}
    h.send.mockImplementationOnce(async (_token, o) => {
      sentTo = o
      throw new Error('Request timed out')
    })
    await sendMessage('acc', 'room1', 'Lunch?')
    expect(chat().pending[0].error).toBeDefined()
    // The server has it: it comes with what's new
    h.messages.mockResolvedValueOnce({
      messages: [posted(sentTo, 11)],
      lastGiven: 11,
      notModified: false,
      lastCommonRead: null
    })
    await retryPending('acc', 'room1', String(sentTo.referenceId))
    expect(h.messages).toHaveBeenCalledWith(
      'room1',
      expect.objectContaining({ lookIntoFuture: true, lastKnownMessageId: 10 })
    )
    expect(h.send).toHaveBeenCalledTimes(1)
    expect(chat().pending).toHaveLength(0)
    expect(chat().ids).toEqual([10, 11])
  })

  it('keeps the message, failed again, when the retry fails too', async () => {
    h.send.mockRejectedValue(new Error('offline'))
    h.messages.mockRejectedValue(new Error('offline'))
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await sendMessage('acc', 'room1', 'Hello', { replyTo: 10 })
    const ref = chat().pending[0].referenceId
    await retryPending('acc', 'room1', ref)
    expect(chat().pending).toHaveLength(1)
    expect(chat().pending[0]).toMatchObject({ referenceId: ref, replyTo: 10, error: 'offline' })
    expect(h.send.mock.calls[1][1]).toEqual(h.send.mock.calls[0][1])
  })

  it('ignores a second click while the retry is under way', async () => {
    h.send.mockRejectedValueOnce(new Error('offline'))
    await sendMessage('acc', 'room1', 'Hello')
    const ref = chat().pending[0].referenceId
    h.messages.mockResolvedValue(nothingNew)
    h.send.mockImplementation(async (_token, o) => posted(o, 11))
    await Promise.all([retryPending('acc', 'room1', ref), retryPending('acc', 'room1', ref)])
    expect(h.send).toHaveBeenCalledTimes(2)
  })
})
