import { describe, expect, it } from 'vitest'
import type { OutgoingMail } from '@shared/mail'
import {
  formatAddress,
  forwardSubject,
  identityFor,
  listPostAddress,
  mentionsAttachment,
  parseAddresses,
  quoteText,
  replyRecipients,
  replySubject,
  takenBackExtras
} from './mail-compose'

describe('parseAddresses', () => {
  it('reads addresses as typed or pasted', () => {
    expect(parseAddresses('Anna <anna@example.com>, bo@example.com; "Lee, Ann" <ann@x.se>')).toEqual([
      { name: 'Anna', email: 'anna@example.com' },
      { email: 'bo@example.com' },
      { name: 'Lee, Ann', email: 'ann@x.se' }
    ])
    expect(parseAddresses('nothing here, ')).toEqual([])
  })
})

describe('formatAddress', () => {
  it('quotes names that need it', () => {
    expect(formatAddress({ name: 'Lee, Ann', email: 'a@x.se' })).toBe('"Lee, Ann" <a@x.se>')
    expect(formatAddress({ name: 'Anna', email: 'a@x.se' })).toBe('Anna <a@x.se>')
    expect(formatAddress({ email: 'a@x.se' })).toBe('a@x.se')
  })
})

describe('replyRecipients', () => {
  const msg = {
    from: [{ email: 'anna@x.se' }],
    to: [{ email: 'me@x.se' }, { email: 'bo@x.se' }],
    cc: [{ email: 'cy@x.se' }, { email: 'ME@x.se' }],
    replyTo: []
  }
  it('answers the sender, or everyone but you', () => {
    expect(replyRecipients(msg, 'reply', ['me@x.se'])).toEqual({ to: [{ email: 'anna@x.se' }], cc: [] })
    expect(replyRecipients(msg, 'all', ['me@x.se'])).toEqual({
      to: [{ email: 'anna@x.se' }, { email: 'bo@x.se' }],
      cc: [{ email: 'cy@x.se' }]
    })
  })
  it('follows Reply-To, and answers your own sent mail to its recipients', () => {
    expect(replyRecipients({ ...msg, replyTo: [{ email: 'list@x.se' }] }, 'reply', ['me@x.se']).to).toEqual([
      { email: 'list@x.se' }
    ])
    const sent = { from: [{ email: 'me@x.se' }], to: [{ email: 'bo@x.se' }], cc: [], replyTo: [] }
    expect(replyRecipients(sent, 'reply', ['me@x.se']).to).toEqual([{ email: 'bo@x.se' }])
  })
  it('writes to the list', () => {
    expect(replyRecipients(msg, 'list', ['me@x.se'], 'dev@lists.x.se')).toEqual({
      to: [{ email: 'dev@lists.x.se' }],
      cc: []
    })
  })
})

describe('identityFor', () => {
  const ids = [
    { id: 'account', name: 'Me', email: 'me@x.se' },
    { id: '2', name: 'Me', email: 'support@x.se' }
  ]
  it('answers from the address the message reached', () => {
    expect(identityFor(ids, { to: [{ email: 'Support@x.se' }], cc: [], from: [] })?.id).toBe('2')
    expect(identityFor(ids, { to: [{ email: 'list@y.se' }], cc: [], from: [] }, ['<support@x.se>'])?.id).toBe(
      '2'
    )
    expect(identityFor(ids, { to: [], cc: [], from: [] })?.id).toBe('account')
  })
})

describe('subjects', () => {
  it('adds Re: and Fwd: once', () => {
    expect(replySubject('Plan')).toBe('Re: Plan')
    expect(replySubject('RE: Plan')).toBe('RE: Plan')
    expect(replySubject('AW: Plan')).toBe('Re: Plan')
    expect(forwardSubject('Plan')).toBe('Fwd: Plan')
    expect(forwardSubject('Fwd: Plan')).toBe('Fwd: Plan')
  })
})

describe('quoteText', () => {
  it('quotes each line', () => {
    expect(quoteText('a\n\nb\n', 'On x, A wrote:')).toBe('\n\nOn x, A wrote:\n> a\n>\n> b')
  })
})

describe('mentionsAttachment', () => {
  it('sees the word in what you wrote, in several languages', () => {
    expect(mentionsAttachment('Here is the report, attached.')).toBe(true)
    expect(mentionsAttachment('Se bifogad fil')).toBe(true)
    expect(mentionsAttachment('Voir la pièce jointe')).toBe(true)
  })
  it('doesn’t look in quotes, forwarded text or the signature', () => {
    expect(mentionsAttachment('Thanks!\n\nOn Monday, Anna wrote:\n> see attached')).toBe(false)
    expect(mentionsAttachment('Hi\n-- \nAttachments are scanned')).toBe(false)
    expect(mentionsAttachment('The attacker left')).toBe(false)
  })
})

describe('listPostAddress', () => {
  it('reads the list’s address', () => {
    expect(listPostAddress('<mailto:dev@lists.example.org>')).toBe('dev@lists.example.org')
    expect(listPostAddress('NO')).toBeUndefined()
  })
})

describe('takenBackExtras', () => {
  const mail = (more: Partial<OutgoingMail> = {}): OutgoingMail => ({
    from: { email: 'anna@example.com' },
    to: [{ email: 'ben@example.com' }],
    cc: [],
    bcc: [],
    subject: 'Re: Plan',
    text: 'Yes',
    attachments: [],
    ...more
  })
  it('keeps what the message answers, and how it’s signed and encrypted', () => {
    expect(
      takenBackExtras(
        mail({
          inReplyTo: '<b@example.com>',
          references: ['<a@example.com>', '<b@example.com>'],
          security: { protocol: 'pgp', sign: true, encrypt: true },
          receipt: true
        })
      )
    ).toEqual({
      inReplyTo: '<b@example.com>',
      references: ['<a@example.com>', '<b@example.com>'],
      security: { protocol: 'pgp', sign: true, encrypt: true },
      securityAuto: false,
      receipt: true
    })
  })
  it('makes do with what it answers when the references weren’t kept (Nextcloud Mail)', () => {
    expect(takenBackExtras(mail({ inReplyTo: '<b@example.com>' }))).toEqual({
      inReplyTo: '<b@example.com>',
      references: ['<b@example.com>']
    })
  })
  it('adds nothing to a plain new message', () => {
    expect(takenBackExtras(mail())).toEqual({})
    expect(takenBackExtras(mail({ security: { protocol: 'pgp', sign: false, encrypt: false } }))).toEqual({})
  })
})
