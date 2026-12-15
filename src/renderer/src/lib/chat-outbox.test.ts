import { describe, expect, it } from 'vitest'
import {
  CHAT_SEND,
  chatOutboxOf,
  chatTarget,
  copiesIn,
  copiesSize,
  fileMeta,
  groupLabel,
  LARGE_COPIES,
  outboxGroups,
  outboxStates,
  refusalText,
  uploadError,
  waitsForConnection,
  type ChatOutboxChange,
  type ChatOutboxData,
  type OutboxFile
} from './chat-outbox'
import type { PendingChange } from './offline-queue'
import { RetryLater } from './replay-status'

const MB = 1024 * 1024

const message = (
  id: string,
  token: string,
  more: Partial<ChatOutboxData> = {},
  error?: string
): ChatOutboxChange => ({
  id,
  target: chatTarget(token),
  kind: CHAT_SEND,
  op: 'create',
  at: 1,
  label: `Message to ${token}`,
  ...(error ? { error } : {}),
  data: {
    token,
    room: token,
    text: id,
    referenceId: `ref-${id}`,
    files: [],
    referenceIds: [],
    at: 1,
    ...more
  }
})

const task: PendingChange = {
  id: 't1',
  target: 'task:/a',
  kind: 'task.put',
  op: 'update',
  at: 1,
  label: 'Task',
  data: {}
}

const copied = (id: string, size: number, more: Partial<OutboxFile> = {}): OutboxFile => ({
  id,
  name: `${id}.png`,
  size,
  copy: { id: `c-${id}`, name: `${id}.png` },
  ...more
})

describe('the chat outbox in the changes waiting', () => {
  it('picks the chat messages, per conversation, in order', () => {
    const queue = [message('a', 'room1'), task, message('b', 'room2'), message('c', 'room1')]
    expect(chatOutboxOf(queue).map((c) => c.id)).toEqual(['a', 'b', 'c'])
    expect(chatOutboxOf(queue, 'room1').map((c) => c.id)).toEqual(['a', 'c'])
    // Something else of the same kind's name, without a conversation, isn't one
    expect(chatOutboxOf([{ ...task, kind: CHAT_SEND }])).toEqual([])
  })

  it('says how each stands: held, behind a held one, being sent, or waiting', () => {
    const entries = [message('a', 'room1'), message('b', 'room1', {}, 'Too large'), message('c', 'room1')]
    expect(outboxStates(entries, null).map((e) => e.state)).toEqual(['waiting', 'held', 'behind'])
    expect(outboxStates(entries, 'a').map((e) => e.state)).toEqual(['sending', 'held', 'behind'])
  })

  it('groups them by conversation for the list, with those held', () => {
    const held = message('b', 'room1', {}, 'Too large')
    const groups = outboxGroups([message('a', 'room1'), task, message('x', 'room2'), held])
    expect(groups).toEqual([
      { token: 'room1', room: 'room1', count: 2, held: [held] },
      { token: 'room2', room: 'room2', count: 1, held: [] }
    ])
    expect(groupLabel({ room: 'Design team', count: 2 })).toBe('2 messages to Design team')
    expect(groupLabel({ room: 'Design team', count: 1 })).toBe('1 message to Design team')
  })
})

describe('the copies kept on this computer', () => {
  it('adds up the copies not uploaded yet, in the outbox and in message boxes', () => {
    const queue = [
      message('a', 'room1', {
        files: [
          copied('f1', 300 * MB),
          copied('f2', 100 * MB, { uploaded: { path: '/Talk/f2.png', draft: true } }),
          copied('f3', 50 * MB, { sent: true }),
          { id: 'f4', name: 'n.pdf', size: 80 * MB, path: '/Documents/n.pdf' }
        ]
      })
    ]
    const boxes = { 'acc/room2': [{ size: 250 * MB, copy: { id: 'c-b', name: 'b.mov' } }, { size: 5 * MB }] }
    const bytes = copiesSize({ acc: [...queue, task] }, boxes)
    expect(bytes).toBe(550 * MB)
    expect(bytes > LARGE_COPIES).toBe(true)
    expect(copiesSize({ acc: queue }, {}) > LARGE_COPIES).toBe(false)
  })

  it('knows which copies a server still refers to', () => {
    const queue = [
      message('a', 'room1', { files: [copied('f1', 1), { id: 'f2', name: 'x', size: 1, path: '/x' }] })
    ]
    const boxes = {
      'acc/room2': [{ copy: { id: 'c-box', name: 'b.png' } }],
      'acc/room2#14': [{ copy: { id: 'c-thread', name: 't.png' } }],
      'other/room1': [{ copy: { id: 'c-other', name: 'o.png' } }]
    }
    expect(copiesIn(queue, boxes, 'acc')).toEqual(['c-f1', 'c-box', 'c-thread'])
  })
})

describe('telling a missing connection from a refusal', () => {
  it('waits for the connection, a server away or busy, or a sign-in for a moment', () => {
    expect(waitsForConnection(new Error('net::ERR_INTERNET_DISCONNECTED'))).toBe(true)
    expect(waitsForConnection(new RetryLater('later'))).toBe(true)
    expect(waitsForConnection(uploadError({ status: 0, error: 'The server stopped answering' }))).toBe(true)
    for (const status of [401, 429, 502, 503, 504])
      expect(waitsForConnection(uploadError({ status }))).toBe(true)
  })

  it('holds what the server refused, which trying by itself won’t change', () => {
    for (const status of [400, 403, 404, 413, 500, 507])
      expect(waitsForConnection(uploadError({ status }))).toBe(false)
    expect(waitsForConnection(new Error('Not found'))).toBe(false)
  })

  it('says why in plain words', () => {
    expect(refusalText(uploadError({ status: 507 }), 'movie.mov')).toBe(
      'There’s no room left in your Nextcloud for movie.mov.'
    )
    expect(refusalText(uploadError({ status: 413 }), 'movie.mov')).toBe(
      'movie.mov is larger than the server takes.'
    )
    expect(refusalText(uploadError({ status: 400, error: 'Bad name' }), 'a.txt')).toBe(
      'a.txt couldn’t be uploaded: Bad name'
    )
    expect(refusalText(uploadError({ status: 404 }))).toBe(
      'The conversation is gone, or you’re no longer in it.'
    )
    expect(refusalText(uploadError({ status: 403 }))).toBe('You can’t write in this conversation now.')
    expect(refusalText(uploadError({ status: 413 }))).toBe('The message is longer than the server takes.')
    expect(refusalText(new Error('Something else'))).toBe('Something else')
  })
})

describe('what goes with each file', () => {
  const opts = { caption: 'Both', threadTitle: 'Plan', threadId: 7, replyTo: 9, silent: true, voice: true }

  it('puts the text and a new thread’s title on the last file', () => {
    expect(fileMeta(opts, 0, 2, true)).toEqual({
      threadId: 7,
      replyTo: 9,
      silent: true,
      messageType: 'voice-message'
    })
    expect(fileMeta(opts, 1, 2, true)).toEqual({
      caption: 'Both',
      threadTitle: 'Plan',
      threadId: 7,
      replyTo: 9,
      silent: true,
      messageType: 'voice-message'
    })
  })

  it('leaves the text off on servers without captions (it goes on its own)', () => {
    expect(fileMeta({ caption: 'Both' }, 0, 1, false)).toEqual({})
  })
})
