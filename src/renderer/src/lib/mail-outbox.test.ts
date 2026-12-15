import { describe, expect, it } from 'vitest'
import type { OutgoingMail } from '@shared/mail'
import {
  fromBase64,
  outboxLabel,
  outboxOf,
  queueLane,
  newMessageId,
  readSending,
  SEND_KIND,
  saysMaybeSent,
  sendOutcome,
  storeSending,
  toBase64,
  type OutboxData
} from './mail-outbox'
import { isConnectionError } from './connection'
import type { PendingChange } from './offline-queue'

const mail = (extra: Partial<OutgoingMail> = {}): OutgoingMail & { account: string; identity: unknown } => ({
  account: '1',
  identity: { id: 'account', email: 'me@example.test' },
  from: { email: 'me@example.test' },
  to: [{ name: 'Anna', email: 'anna@example.test' }],
  cc: [],
  bcc: [],
  subject: 'Minutes',
  text: 'Hello',
  attachments: [],
  ...extra
})

const sendChange = (id: string, backend: OutboxData['backend']): PendingChange => ({
  id,
  target: `outbox:${id}`,
  kind: SEND_KIND,
  op: 'create',
  at: 0,
  label: '',
  data: { backend, id } as OutboxData
})

describe('the Outbox', () => {
  it('keeps files as text and reads them back as they were', () => {
    const bytes = new Uint8Array(70_000).map((_, i) => (i * 7) % 256)
    expect(fromBase64(toBase64(bytes))).toEqual(bytes)
    const stored = storeSending(
      mail({
        attachments: [
          { kind: 'file', name: 'a.bin', type: 'application/octet-stream', data: bytes },
          { kind: 'nextcloud', name: 'b.pdf', type: 'application/pdf', path: '/b.pdf' }
        ]
      })
    )
    // As JSON it stays small and whole
    const back = readSending<OutgoingMail>(JSON.parse(JSON.stringify(stored)))
    expect(back.attachments[0]).toEqual({
      kind: 'file',
      name: 'a.bin',
      type: 'application/octet-stream',
      data: bytes
    })
    expect(back.attachments[1]).toEqual({
      kind: 'nextcloud',
      name: 'b.pdf',
      type: 'application/pdf',
      path: '/b.pdf'
    })
  })

  it('lists the messages waiting for the kind of mail shown, in order', () => {
    const queue = [
      sendChange('1', 'imap'),
      { ...sendChange('x', 'imap'), kind: 'mail.move' },
      sendChange('2', 'nextcloud'),
      sendChange('3', 'imap')
    ]
    expect(outboxOf(queue, 'imap').map((c) => c.id)).toEqual(['1', '3'])
    expect(outboxOf(queue, 'nextcloud').map((c) => c.id)).toEqual(['2'])
  })

  it('lists an added mail account’s messages waiting in every kind’s Outbox', () => {
    const queue = [sendChange('1', 'nextcloud'), sendChange('2', 'added'), sendChange('3', 'imap')]
    expect(outboxOf(queue, 'nextcloud').map((c) => c.id)).toEqual(['1', '2'])
    expect(outboxOf(queue, 'imap').map((c) => c.id)).toEqual(['2', '3'])
    expect(queueLane('added')).toBe('added-mail')
  })

  it('says what waits, for the changes made offline', () => {
    expect(outboxLabel({ subject: 'Minutes', to: [{ name: 'Anna', email: 'a@x' }], cc: [], bcc: [] })).toBe(
      'Send “Minutes” to Anna'
    )
    expect(
      outboxLabel({ subject: ' ', to: [{ email: 'a@x' }], cc: [{ email: 'b@x' }], bcc: [{ email: 'c@x' }] })
    ).toBe('Send “no subject” to a@x and 2 more')
  })
})

describe('sendOutcome', () => {
  const of = (err: unknown, backend: OutboxData['backend'] = 'nextcloud') =>
    sendOutcome(err, backend, isConnectionError)
  const http = (status: number, message = `HTTP ${status}`) => Object.assign(new Error(message), { status })

  it('lets a message wait only when nothing was handed over', () => {
    expect(of(new Error('net::ERR_INTERNET_DISCONNECTED'))).toBe('not-sent')
    expect(of(new Error('net::ERR_NAME_NOT_RESOLVED'))).toBe('not-sent')
    expect(of(new Error('net::ERR_CONNECTION_REFUSED'))).toBe('not-sent')
    expect(of(new Error('net::ERR_CONNECTION_TIMED_OUT'))).toBe('not-sent')
    expect(of(http(503))).toBe('not-sent')
    expect(of(new Error('The server for sending wasn’t found'), 'imap')).toBe('not-sent')
    expect(of(new Error('The server for sending didn’t answer'), 'imap')).toBe('not-sent')
    // An added account is a mail server too: it says itself when a message may have gone
    expect(of(new Error('net::ERR_TIMED_OUT'), 'added')).toBe('not-sent')
  })
  it('doesn’t know whether it went out when the answer never came', () => {
    expect(of(new Error('net::ERR_TIMED_OUT'))).toBe('maybe-sent')
    expect(of(new Error('aborted'))).toBe('maybe-sent')
    expect(of(new Error('net::ERR_CONNECTION_RESET'))).toBe('maybe-sent')
    expect(of(new Error('net::ERR_EMPTY_RESPONSE'), 'graph')).toBe('maybe-sent')
    expect(of(http(502))).toBe('maybe-sent')
    expect(of(http(504))).toBe('maybe-sent')
    expect(of(new Error('HTTP 504'), 'graph')).toBe('maybe-sent')
    expect(
      of(
        new Error(
          "Error invoking remote method 'mail:send': Error: The server for sending stopped answering just as the message was handed over: it may have been sent already"
        ),
        'imap'
      )
    ).toBe('maybe-sent')
  })
  it('knows a message Nextcloud Mail keeps trying itself, whatever went wrong', () => {
    expect(of(new Error('net::ERR_TIMED_OUT. It waits in Nextcloud Mail’s outbox, which tries again.'))).toBe(
      'with-server'
    )
  })
  it('takes anything else as a refusal', () => {
    expect(of(http(400, 'Recipient address rejected'))).toBe('refused')
    expect(of(new Error('550 No such user'), 'imap')).toBe('refused')
  })
})

describe('newMessageId', () => {
  it('is new each time, in the sender’s domain', () => {
    const a = newMessageId('anna@example.com')
    expect(a).toMatch(/^<[0-9a-f-]{36}@example\.com>$/)
    expect(newMessageId('anna@example.com')).not.toBe(a)
    expect(newMessageId('odd address')).toMatch(/@hubbub\.local>$/)
  })
})

describe('sendOutcome in either language', () => {
  it('knows a message that may have gone out, and one Nextcloud Mail’s outbox keeps, in Swedish too', async () => {
    const main = (await import('@renderer/locales/sv/main.json')).default.polish2.mail
    const notices = (await import('@renderer/locales/sv/notices.json')).default.mailApi
    const maybe = main.lastTryNoAnswer.replace('{{maybeSent}}', main.maybeSent)
    expect(sendOutcome(new Error(maybe), 'imap', isConnectionError)).toBe('maybe-sent')
    expect(saysMaybeSent(maybe)).toBe(true)
    const kept = notices.waitsInOutbox.replace('{{reason}}', 'HTTP 500')
    expect(sendOutcome(new Error(kept), 'nextcloud', isConnectionError)).toBe('with-server')
  })
})
