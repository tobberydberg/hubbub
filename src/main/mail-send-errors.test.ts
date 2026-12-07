import { describe, expect, it } from 'vitest'
import { MAYBE_SENT, retryDelay, SendError, sendFailure, smtpFailure } from './mail-send-errors'

describe('smtpFailure', () => {
  it('waits and tries again when the server couldn’t be reached', () => {
    for (const code of ['ENOTFOUND', 'EDNS', 'ECONNECTION', 'ECONNREFUSED', 'ETIMEDOUT', 'ESOCKET'])
      expect(smtpFailure({ code }, false), code).toBe('not-sent')
    expect(smtpFailure({ message: 'Greeting never received' }, false)).toBe('not-sent')
  })
  it('takes the server’s word: later for 4xx, refused for 5xx', () => {
    expect(smtpFailure({ code: 'EENVELOPE', responseCode: 450 }, false)).toBe('not-sent')
    expect(smtpFailure({ code: 'EMESSAGE', responseCode: 451 }, true)).toBe('not-sent')
    expect(smtpFailure({ code: 'EAUTH', responseCode: 454 }, false)).toBe('not-sent')
    expect(smtpFailure({ code: 'EAUTH', responseCode: 535 }, false)).toBe('refused')
    expect(smtpFailure({ code: 'EENVELOPE', responseCode: 550 }, false)).toBe('refused')
    expect(smtpFailure({ code: 'EMESSAGE', responseCode: 552 }, true)).toBe('refused')
  })
  it('needs the user for a certificate or a sign-in that fails', () => {
    expect(smtpFailure({ code: 'DEPTH_ZERO_SELF_SIGNED_CERT' }, false)).toBe('refused')
    expect(smtpFailure({ code: 'EAUTH' }, false)).toBe('refused')
  })
  it('doesn’t know whether it went out when the answer to a whole message is missing', () => {
    expect(smtpFailure({ code: 'ETIMEDOUT' }, true)).toBe('maybe-sent')
    expect(smtpFailure({ code: 'ECONNECTION', message: 'Connection closed unexpectedly' }, true)).toBe(
      'maybe-sent'
    )
    expect(smtpFailure(new Error('something else'), true)).toBe('maybe-sent')
    expect(smtpFailure(new Error('something else'), false)).toBe('refused')
  })
})

describe('sendFailure', () => {
  it('reads a failure that says what it is, and words from the other parts of sending', () => {
    expect(sendFailure(new SendError('x', 'maybe-sent'))).toBe('maybe-sent')
    expect(sendFailure(new Error(`Lost the connection: ${MAYBE_SENT}.`))).toBe('maybe-sent')
    expect(sendFailure(new Error('The server for sending wasn’t found'))).toBe('not-sent')
    expect(sendFailure(new Error('getaddrinfo ENOTFOUND smtp.example.com'))).toBe('not-sent')
    expect(sendFailure(new Error('fetch failed'))).toBe('not-sent')
    expect(sendFailure(new Error('The attachments are too big together (more than 50 MB)'))).toBe('refused')
    expect(sendFailure('Add someone to send it to')).toBe('refused')
  })
})

describe('retryDelay', () => {
  it('tries again soon, then every quarter of an hour', () => {
    expect([1, 2, 3, 4, 5, 6, 50].map((n) => retryDelay(n) / 60_000)).toEqual([1, 2, 5, 10, 15, 15, 15])
  })
})
