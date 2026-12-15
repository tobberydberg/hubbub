import { describe, expect, it } from 'vitest'
import type { MailSummary } from '@shared/mail'
import { notifyChoice, replyToMe, toMeDirectly, worthTelling } from './mail-notify'

const own = new Set(['me@work.example', 'me@home.example'])
const mail = (over: Partial<MailSummary> = {}): MailSummary => ({
  id: '1',
  folder: 'INBOX',
  account: 'a',
  subject: 'Hello',
  from: [{ email: 'anna@other.example' }],
  to: [{ email: 'me@work.example' }],
  cc: [],
  date: 0,
  seen: false,
  flagged: false,
  answered: false,
  forwarded: false,
  draft: false,
  hasAttachments: false,
  labels: [],
  ...over
})
const vip = (email: string): boolean => email === 'boss@work.example'

describe('the choice per mail account', () => {
  it('is all new mail until one is made', () => {
    expect(notifyChoice(undefined, 's', 'a')).toBe('all')
    expect(notifyChoice({ s: { a: 'vip' } }, 's', 'a')).toBe('vip')
    expect(notifyChoice({ s: { a: 'none' } }, 's', 'b')).toBe('all')
    expect(notifyChoice({ s: { a: 'odd' as never } }, 's', 'a')).toBe('all')
  })
})

describe('to you', () => {
  it('is your address in To, not only in Cc', () => {
    expect(toMeDirectly(mail({ to: [{ email: 'Me@Home.example ' }] }), own)).toBe(true)
    expect(
      toMeDirectly(mail({ to: [{ email: 'list@lists.example' }], cc: [{ email: 'me@work.example' }] }), own)
    ).toBe(false)
  })
  it('a reply to you answers a message and is to you', () => {
    expect(replyToMe(mail({ inReplyTo: '<x@y>' }), own)).toBe(true)
    expect(replyToMe(mail({ references: ['<x@y>'] }), own)).toBe(true)
    expect(replyToMe(mail(), own)).toBe(false)
    expect(replyToMe(mail({ inReplyTo: '<x@y>', to: [{ email: 'team@work.example' }] }), own)).toBe(false)
  })
})

describe('what is told', () => {
  const opts = { own, vip }
  it('all, or none', () => {
    expect(worthTelling(mail(), 'all', opts)).toBe(true)
    expect(worthTelling(mail(), 'none', opts)).toBe(false)
  })
  it('only VIPs and replies to you', () => {
    expect(worthTelling(mail(), 'vip', opts)).toBe(false)
    expect(worthTelling(mail({ from: [{ email: 'boss@work.example' }] }), 'vip', opts)).toBe(true)
    expect(worthTelling(mail({ inReplyTo: '<x@y>' }), 'vip', opts)).toBe(true)
    expect(worthTelling(mail({ from: [] }), 'vip', opts)).toBe(false)
  })
})
