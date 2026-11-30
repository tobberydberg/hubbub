import { describe, expect, it } from 'vitest'
import type { ChatMessage, Room } from '@shared/talk-types'
import { unreadInThreads, withoutThreadReplies } from './unread'

function msg(partial: Partial<ChatMessage>): ChatMessage {
  return {
    id: 1,
    token: 'abc',
    actorType: 'users',
    actorId: 'bob',
    actorDisplayName: 'Bob',
    timestamp: 1_700_000_000,
    message: '',
    messageParameters: [],
    messageType: 'comment',
    systemMessage: '',
    ...partial
  }
}

function chatOf(list: ChatMessage[]) {
  return { ids: list.map((m) => m.id), byId: Object.fromEntries(list.map((m) => [m.id, m])) }
}

const native = { collapseReplies: false, nativeThreads: true }
const collapsed = { collapseReplies: true, nativeThreads: false }

describe('unreadInThreads', () => {
  const root = msg({ id: 10, actorId: 'alice' })
  const threadRoot = msg({ id: 11, actorId: 'alice', isThread: true, threadId: 11 })

  it('counts the unread replies shown only in their thread', () => {
    const chat = chatOf([
      root,
      threadRoot,
      msg({ id: 12, isThread: true, threadId: 11, parent: threadRoot }),
      msg({ id: 13 }),
      msg({ id: 14, isThread: true, threadId: 11, parent: threadRoot })
    ])
    expect(unreadInThreads({ unreadMessages: 3, lastReadMessage: 11 }, chat, native, 'alice')).toBe(2)
    // Read up to 12: only the newer reply is unread
    expect(unreadInThreads({ unreadMessages: 2, lastReadMessage: 12 }, chat, native, 'alice')).toBe(1)
    expect(unreadInThreads({ unreadMessages: 0, lastReadMessage: 11 }, chat, native, 'alice')).toBe(0)
  })

  it('counts reply chains when replies are collapsed, and only with their first message loaded', () => {
    const reply = msg({ id: 12, parent: root })
    const orphan = msg({ id: 13, parent: msg({ id: 5 }) })
    const chat = chatOf([root, reply, orphan])
    expect(unreadInThreads({ unreadMessages: 2, lastReadMessage: 10 }, chat, collapsed, 'alice')).toBe(1)
    expect(unreadInThreads({ unreadMessages: 2, lastReadMessage: 10 }, chat, native, 'alice')).toBe(0)
  })

  it('leaves out your own and system messages, and never counts more than Talk does', () => {
    const chat = chatOf([
      threadRoot,
      msg({ id: 12, actorId: 'alice', isThread: true, threadId: 11, parent: threadRoot }),
      msg({ id: 13, systemMessage: 'reaction', isThread: true, threadId: 11, parent: threadRoot }),
      msg({ id: 14, isThread: true, threadId: 11, parent: threadRoot }),
      msg({ id: 15, isThread: true, threadId: 11, parent: threadRoot })
    ])
    expect(unreadInThreads({ unreadMessages: 2, lastReadMessage: 11 }, chat, native, 'alice')).toBe(2)
    expect(unreadInThreads({ unreadMessages: 1, lastReadMessage: 11 }, chat, native, 'alice')).toBe(1)
    expect(unreadInThreads({ unreadMessages: 1, lastReadMessage: 11 }, undefined, native, 'alice')).toBe(0)
  })
})

describe('withoutThreadReplies', () => {
  const room = { token: 'abc', unreadMessages: 3, unreadMention: true, unreadMentionDirect: true } as Room

  it('takes the thread replies off the conversation, and its mention when nothing is left', () => {
    expect(withoutThreadReplies(room, 0)).toBe(room)
    expect(withoutThreadReplies(room, 1)).toMatchObject({ unreadMessages: 2, unreadMention: true })
    expect(withoutThreadReplies(room, 3)).toMatchObject({
      unreadMessages: 0,
      unreadMention: false,
      unreadMentionDirect: false
    })
  })
})
