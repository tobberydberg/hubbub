import { describe, expect, it } from 'vitest'
import {
  muteDecision,
  MUTED_MAX,
  mutedThreadOf,
  noted,
  threadIdOf,
  withMuted,
  withoutMuted
} from './mail-mute'

const own = new Set(['me@work.example'])

describe('the conversation’s id', () => {
  it('is the server’s own conversation, else the first Message-ID answered, else its own', () => {
    expect(threadIdOf({ threadRoot: 'conv-1', references: ['<a@x>'], messageId: '<c@x>' })).toBe('conv-1')
    expect(threadIdOf({ references: ['<a@x>', '<b@x>'], inReplyTo: '<b@x>', messageId: '<c@x>' })).toBe(
      '<a@x>'
    )
    expect(threadIdOf({ inReplyTo: '<b@x>', messageId: '<c@x>' })).toBe('<b@x>')
    expect(threadIdOf({ messageId: '<c@x>' })).toBe('<c@x>')
  })
})

describe('muting', () => {
  // A mail server's conversation: a first message and a reply
  const first = { messageId: '<a@x>' }
  const second = { messageId: '<b@x>', inReplyTo: '<a@x>', references: ['<a@x>'] }

  it('finds a later reply by its References, or by its parent only', () => {
    const list = withMuted([], [first, second], 1)
    expect(list).toEqual([{ id: '<a@x>', refs: ['<a@x>', '<b@x>'], at: 1 }])
    expect(mutedThreadOf(list, { messageId: '<c@x>', references: ['<a@x>', '<b@x>'] })).toBe(list[0])
    expect(mutedThreadOf(list, { messageId: '<c@x>', inReplyTo: '<b@x>' })).toBe(list[0])
    expect(mutedThreadOf(list, { messageId: '<z@x>' })).toBeUndefined()
    expect(mutedThreadOf(undefined, second)).toBeUndefined()
  })

  it('finds Nextcloud Mail’s and Outlook’s by their conversation', () => {
    const list = withMuted([], [{ threadRoot: 'conv-9', messageId: '<n@x>' }], 1)
    expect(list[0].id).toBe('conv-9')
    expect(mutedThreadOf(list, { threadRoot: 'conv-9', messageId: '<new@x>' })).toBe(list[0])
  })

  it('keeps one entry per conversation, the newest first, and no more than the cap', () => {
    let list = withMuted([], [first], 1)
    list = withMuted(list, [first, second], 2)
    expect(list).toHaveLength(1)
    for (let i = 0; i < MUTED_MAX + 5; i++) list = withMuted(list, [{ messageId: `<m${i}@x>` }], 10 + i)
    expect(list).toHaveLength(MUTED_MAX)
    expect(list[0].id).toBe(`<m${MUTED_MAX + 4}@x>`)
    expect(withMuted(list, [{}], 0)).toBe(list)
  })

  it('remembers new messages in it, and unmutes', () => {
    const list = withMuted([], [first], 1)
    const more = noted(list, list[0], { messageId: '<c@x>', inReplyTo: '<a@x>' })
    expect(mutedThreadOf(more, { messageId: '<d@x>', inReplyTo: '<c@x>' })).toBe(more[0])
    expect(withoutMuted(more, { messageId: '<d@x>', inReplyTo: '<c@x>' })).toEqual([])
    expect(withoutMuted(undefined, first)).toEqual([])
  })
})

describe('a new message in a muted conversation', () => {
  const list = withMuted([], [{ messageId: '<a@x>' }], 1)
  const reply = { messageId: '<b@x>', inReplyTo: '<a@x>' }
  it('is kept quiet, unless it’s to you directly', () => {
    expect(muteDecision(list, { ...reply, to: [{ email: 'team@lists.example' }] }, own)).toBe('quiet')
    expect(muteDecision(list, { ...reply, to: [{ email: 'Me@work.example' }] }, own)).toBe('unmute')
    expect(muteDecision(list, { messageId: '<q@x>', to: [{ email: 'me@work.example' }] }, own)).toBe(
      'not-muted'
    )
  })
})
