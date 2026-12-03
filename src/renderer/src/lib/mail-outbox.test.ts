import { describe, expect, it } from 'vitest'
import type { OutgoingMail } from '@shared/mail'
import {
  fromBase64,
  outboxLabel,
  outboxOf,
  readSending,
  SEND_KIND,
  storeSending,
  toBase64,
  type OutboxData
} from './mail-outbox'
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

  it('says what waits, for the changes made offline', () => {
    expect(outboxLabel({ subject: 'Minutes', to: [{ name: 'Anna', email: 'a@x' }], cc: [], bcc: [] })).toBe(
      'Send “Minutes” to Anna'
    )
    expect(
      outboxLabel({ subject: ' ', to: [{ email: 'a@x' }], cc: [{ email: 'b@x' }], bcc: [{ email: 'c@x' }] })
    ).toBe('Send “no subject” to a@x and 2 more')
  })
})
