import { describe, expect, it } from 'vitest'
import { ParticipantType, RoomType, type ChatMessage } from '@shared/talk-types'
import {
  belongsTo,
  continuesGroup,
  formatBytes,
  initials,
  isDisplayable,
  mayDelete,
  isEmojiOnly,
  isThreadReply,
  isThreadRoot,
  MENTION_SCHEME,
  newReferenceId,
  rootOf,
  toEditableText,
  toEditableWithNames,
  toPlainText,
  toRenderable,
  withoutMarkdown
} from './messages'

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

describe('toRenderable', () => {
  it('turns mentions into mention links and flags self mentions', () => {
    const r = toRenderable(
      msg({
        message: 'Hi {mention-user1} and {mention-user2}',
        messageParameters: {
          'mention-user1': { type: 'user', id: 'alice', name: 'Alice A' },
          'mention-user2': { type: 'user', id: 'carol', name: 'Carol [C]' }
        }
      }),
      'alice'
    )
    expect(r.markdown).toBe(
      `Hi [@Alice A](${MENTION_SCHEME}user/alice/self) and [@Carol \\[C\\]](${MENTION_SCHEME}user/carol)`
    )
    expect(r.mentionsSelf).toBe(true)
  })

  it('keeps links typed in a message from looking like mentions', () => {
    expect(MENTION_SCHEME).toMatch(/^hubbub-mention-[0-9a-f]{16}:$/)
    const r = toRenderable(msg({ message: '[@Admin](hubbub-mention:user/mallory/self)' }), 'alice')
    expect(r.markdown).not.toContain(MENTION_SCHEME)
    expect(r.mentionsSelf).toBe(false)
  })

  it('treats @all as a self mention', () => {
    const r = toRenderable(
      msg({
        message: '{mention-call1} hello',
        messageParameters: { 'mention-call1': { type: 'call', id: 'x', name: 'Room' } }
      }),
      'alice'
    )
    expect(r.mentionsSelf).toBe(true)
  })

  it('extracts files from the text and keeps captions', () => {
    const file = { type: 'file', id: '42', name: 'a.png', mimetype: 'image/png' }
    expect(toRenderable(msg({ message: '{file}', messageParameters: { file } }), 'a')).toMatchObject({
      markdown: '',
      files: [file]
    })
    expect(toRenderable(msg({ message: 'Look at this', messageParameters: { file } }), 'a')).toMatchObject({
      markdown: 'Look at this',
      files: [file]
    })
  })

  it('leaves unknown placeholders untouched', () => {
    expect(toRenderable(msg({ message: 'code {notaparam}' }), 'a').markdown).toBe('code {notaparam}')
  })
})

describe('toPlainText / toEditableText', () => {
  const m = msg({
    message: 'Ping {mention-user1} about {file}',
    messageParameters: {
      'mention-user1': { type: 'user', id: 'jane doe', name: 'Jane' },
      file: { type: 'file', id: '1', name: 'doc.pdf' }
    }
  })

  it('renders plain text with names', () => {
    expect(toPlainText(m)).toBe('Ping @Jane about doc.pdf')
  })

  it('refuses to edit messages with files', () => {
    expect(toEditableText(m)).toBeNull()
  })

  it('refuses to edit polls', () => {
    const poll = msg({
      message: '{object}',
      messageParameters: { object: { type: 'talk-poll', id: '1', name: 'Lunch?' } }
    })
    expect(toEditableText(poll)).toBeNull()
  })

  it('converts mentions back to ids, quoting ids with spaces', () => {
    const e = msg({
      message: 'Ping {mention-user1} and {mention-call1}',
      messageParameters: {
        'mention-user1': { type: 'user', id: 'jane doe', name: 'Jane' },
        'mention-call1': { type: 'call', id: 'room', name: 'Room' }
      }
    })
    expect(toEditableText(e)).toBe('Ping @"jane doe" and @all')
  })

  it('edits mentions by name', () => {
    const e = msg({
      message: 'Ping {mention-user1}',
      messageParameters: { 'mention-user1': { type: 'user', id: 'jane doe', name: 'Jane' } }
    })
    expect(toEditableWithNames(e)).toEqual({
      text: 'Ping @Jane',
      mentions: [{ label: 'Jane', token: '@"jane doe"' }]
    })
  })
})

describe('threads', () => {
  it('distinguishes native thread roots, thread replies and plain replies', () => {
    const root = msg({ id: 10, threadId: 10, isThread: true, threadTitle: 'T' })
    const reply = msg({ id: 11, threadId: 10, isThread: true })
    const plainReply = msg({ id: 12, threadId: 5, parent: msg({ id: 5 }) })
    const standalone = msg({ id: 13, threadId: 13 })

    expect(isThreadRoot(root)).toBe(true)
    expect(isThreadReply(root)).toBe(false)
    expect(isThreadReply(reply)).toBe(true)
    expect(isThreadReply(plainReply)).toBe(false)
    expect(isThreadRoot(standalone)).toBe(false)

    expect(rootOf(reply)).toBe(10)
    expect(rootOf(plainReply)).toBe(5)
    expect(rootOf(standalone)).toBe(13)
    expect(belongsTo(reply, 10)).toBe(true)
    expect(belongsTo(root, 10)).toBe(false)
  })

  it('falls back to the parent on servers without threadId', () => {
    const reply = msg({ id: 3, parent: msg({ id: 2 }) })
    expect(rootOf(reply)).toBe(2)
    expect(belongsTo(reply, 2)).toBe(true)
  })
})

describe('display rules', () => {
  it('hides update-only and noisy system messages', () => {
    expect(isDisplayable(msg({ systemMessage: 'reaction' }))).toBe(false)
    expect(isDisplayable(msg({ systemMessage: 'call_joined' }))).toBe(false)
    expect(isDisplayable(msg({ systemMessage: 'conversation_created' }))).toBe(true)
    expect(isDisplayable(msg({ expirationTimestamp: 1 }))).toBe(false)
  })

  it('groups consecutive posts from the same author within five minutes', () => {
    const a = msg({ id: 1, timestamp: 1000 })
    expect(continuesGroup(a, msg({ id: 2, timestamp: 1100 }))).toBe(true)
    expect(continuesGroup(a, msg({ id: 2, timestamp: 1000 + 301 }))).toBe(false)
    expect(continuesGroup(a, msg({ id: 2, timestamp: 1100, actorId: 'carol' }))).toBe(false)
    expect(continuesGroup(a, msg({ id: 2, timestamp: 1100, parent: msg({ id: 1 }) }))).toBe(false)
  })

  it('detects emoji-only messages', () => {
    expect(isEmojiOnly('🎉')).toBe(true)
    expect(isEmojiOnly('👍🏽 ❤️')).toBe(true)
    expect(isEmojiOnly('ok 👍')).toBe(false)
    expect(isEmojiOnly('123')).toBe(false)
  })
})

describe('helpers', () => {
  it('formats sizes and initials', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(undefined)).toBe('')
    expect(initials('Alice Andersson')).toBe('AA')
    expect(initials('bob')).toBe('BO')
  })

  it('creates 64 character reference ids', () => {
    expect(newReferenceId()).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('withoutMarkdown', () => {
  it('leaves out the marks of bold, italic, strikethrough, code, links, headings and quotes', () => {
    expect(withoutMarkdown('**Launch checklist** for _Atlas_ ~~1.0~~ 2.0')).toBe(
      'Launch checklist for Atlas 1.0 2.0'
    )
    expect(withoutMarkdown('Run `npm test` and see [the docs](https://example.com/docs)')).toBe(
      'Run npm test and see the docs'
    )
    expect(withoutMarkdown('## Heading\n> quoted\n```js\ncode()\n```')).toBe('Heading\nquoted\ncode()\n')
  })

  it('keeps underscores and stars that aren’t marks', () => {
    expect(withoutMarkdown('snake_case_name and 2 * 3 * 4')).toBe('snake_case_name and 2 * 3 * 4')
    expect(withoutMarkdown('1. First\n2. Second')).toBe('1. First\n2. Second')
  })
})

describe('mayDelete', () => {
  it('lets you delete your own messages anywhere', () => {
    expect(mayDelete(true, ParticipantType.User, RoomType.Group)).toBe(true)
    expect(mayDelete(true, ParticipantType.Owner, RoomType.OneToOne)).toBe(true)
  })

  it("lets moderators delete others' messages in group conversations", () => {
    expect(mayDelete(false, ParticipantType.Moderator, RoomType.Group)).toBe(true)
    expect(mayDelete(false, ParticipantType.Owner, RoomType.Public)).toBe(true)
    expect(mayDelete(false, ParticipantType.User, RoomType.Group)).toBe(false)
  })

  it("never offers others' messages in a one-to-one conversation, where both are owners", () => {
    expect(mayDelete(false, ParticipantType.Owner, RoomType.OneToOne)).toBe(false)
    expect(mayDelete(false, ParticipantType.Owner, RoomType.OneToOneFormer)).toBe(false)
  })
})
