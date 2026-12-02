import { describe, expect, it } from 'vitest'
import type { MailHeaders } from '@shared/mail'
import {
  deceptiveLink,
  failedChecks,
  imagesTrusted,
  parseUnsubscribe,
  receiptAddress,
  senderVerified,
  senderWarnings
} from './mail-trust'

const headers = (h: Partial<MailHeaders> = {}): MailHeaders => ({
  authenticationResults: [],
  deliveredTo: [],
  ...h
})

describe('failedChecks', () => {
  it('reads the failed verdicts, not a soft SPF fail', () => {
    expect(failedChecks(['mx.x; spf=softfail smtp.mailfrom=a; dkim=fail header.d=x; dmarc=pass'])).toEqual([
      'DKIM'
    ])
    expect(failedChecks(['mx.x; spf=fail; dmarc=fail (p=reject)'])).toEqual(['SPF', 'DMARC'])
  })
})

describe('senderVerified', () => {
  it('trusts DMARC, or DKIM for the sender’s domain', () => {
    expect(senderVerified(['mx; dmarc=pass header.from=x.se'], 'x.se')).toBe(true)
    expect(senderVerified(['mx; dkim=pass header.d=x.se'], 'x.se')).toBe(true)
    expect(senderVerified(['mx; dkim=pass header.d=other.se'], 'x.se')).toBe(false)
  })
})

describe('senderWarnings', () => {
  it('warns about a name with another address in it, and replies going elsewhere', () => {
    const w = senderWarnings(
      { name: 'ceo@bank.com', email: 'x@evil.example' },
      [{ email: 'y@other.example' }],
      headers(),
      new Set()
    )
    expect(w.map((x) => x.kind)).toEqual(['name', 'reply-to'])
  })
  it('stays quiet for people you know', () => {
    expect(
      senderWarnings({ name: 'Anna', email: 'a@x.se' }, [{ email: 'a@y.se' }], headers(), new Set(['a@x.se']))
    ).toEqual([])
  })
})

describe('deceptiveLink', () => {
  it('flags text naming another site than the link goes to', () => {
    expect(deceptiveLink('www.mybank.com', 'https://evil.example/login')).toBe(true)
    expect(deceptiveLink('https://mybank.com/a', 'https://login.mybank.com/a')).toBe(false)
    expect(deceptiveLink('Click here', 'https://evil.example')).toBe(false)
  })
})

describe('parseUnsubscribe', () => {
  it('reads one-click, mail and web ways out', () => {
    expect(
      parseUnsubscribe(
        '<mailto:leave@list.x?subject=stop>, <https://list.x/u/1>',
        'List-Unsubscribe=One-Click'
      )
    ).toEqual({
      mail: { to: 'leave@list.x', subject: 'stop', body: 'unsubscribe' },
      web: 'https://list.x/u/1',
      oneClick: 'https://list.x/u/1'
    })
    expect(parseUnsubscribe('<https://list.x/u/1>', undefined)).toEqual({ web: 'https://list.x/u/1' })
    expect(parseUnsubscribe('garbage', undefined)).toBeNull()
  })
})

describe('receiptAddress', () => {
  it('offers a receipt only to the sender’s own domain', () => {
    expect(receiptAddress(headers({ dispositionNotificationTo: '<a@x.se>' }), { email: 'a@x.se' })).toBe(
      'a@x.se'
    )
    expect(
      receiptAddress(headers({ dispositionNotificationTo: 'a@spy.example', returnPath: '<b@x.se>' }), {
        email: 'b@x.se'
      })
    ).toBeNull()
  })
})

describe('imagesTrusted', () => {
  it('trusts an address or a domain', () => {
    expect(imagesTrusted(['@x.se'], 'Anna@X.se')).toBe(true)
    expect(imagesTrusted(['bo@y.se'], 'bo@y.se')).toBe(true)
    expect(imagesTrusted(['bo@y.se'], 'al@y.se')).toBe(false)
  })
})
