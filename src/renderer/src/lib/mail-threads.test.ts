import { describe, expect, it } from 'vitest'
import type { MailSummary } from '@shared/mail'
import { baseSubject, conversations } from './mail-threads'

const msg = (id: string, date: number, extra: Partial<MailSummary> = {}): MailSummary => ({
  id,
  folder: 'INBOX',
  account: 'a',
  subject: 'Hello',
  from: [],
  to: [],
  cc: [],
  date,
  seen: true,
  flagged: false,
  answered: false,
  forwarded: false,
  draft: false,
  hasAttachments: false,
  labels: [],
  messageId: `<${id}@x>`,
  ...extra
})

describe('baseSubject', () => {
  it('leaves out reply and forward prefixes in several languages', () => {
    expect(baseSubject('Re: AW: SV:  Fwd: Budget  2027')).toBe('Budget 2027')
    expect(baseSubject('Re[2]: Plan')).toBe('Plan')
    expect(baseSubject('Rebooking: train')).toBe('Rebooking: train')
  })
})

describe('conversations', () => {
  it('groups replies with what they answer, newest first, in the list’s order', () => {
    const list = [
      msg('c', 30, { inReplyTo: '<a@x>', references: ['<a@x>'], seen: false }),
      msg('d', 25),
      msg('b', 20, { references: ['<a@x>'] }),
      msg('a', 10)
    ]
    const result = conversations(list)
    expect(result.map((c) => c.messages.map((m) => m.id))).toEqual([['c', 'b', 'a'], ['d']])
    expect(result[0].unread).toBe(1)
  })

  it('joins messages through a message it doesn’t have', () => {
    const result = conversations([
      msg('b', 2, { references: ['<gone@x>'] }),
      msg('c', 1, { inReplyTo: '<gone@x>' })
    ])
    expect(result).toHaveLength(1)
  })

  it('uses Nextcloud Mail’s conversations', () => {
    const result = conversations([msg('b', 2, { threadRoot: '<r@x>' }), msg('c', 1, { threadRoot: '<r@x>' })])
    expect(result).toHaveLength(1)
  })

  it('keeps each account’s conversations apart: the same mail to two accounts shows once in each', () => {
    const result = conversations([
      msg('b', 3, { account: 'work', inReplyTo: '<a@x>' }),
      msg('a', 2, { account: 'home' }),
      msg('a', 1, { account: 'work' })
    ])
    expect(result.map((c) => c.messages.map((m) => `${m.account}/${m.id}`))).toEqual([
      ['work/b', 'work/a'],
      ['home/a']
    ])
  })
})
