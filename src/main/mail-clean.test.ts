import MailComposer from 'nodemailer/lib/mail-composer'
import { describe, expect, it } from 'vitest'
import type { OutgoingMail } from '@shared/mail'
import { cleanOutgoing } from './mail-clean'

const mail = (more: Record<string, unknown> = {}): OutgoingMail =>
  ({
    from: { email: 'anna@example.com', name: 'Anna' },
    to: [{ email: 'ben@example.com' }],
    cc: [],
    bcc: [],
    subject: 'Hello',
    text: 'Hi Ben',
    attachments: [],
    ...more
  }) as unknown as OutgoingMail

describe('cleanOutgoing', () => {
  it('keeps a message as written', () => {
    const m = mail({
      html: '<p>Hi Ben</p>',
      replyTo: 'office@example.com',
      inReplyTo: '<a@example.com>',
      references: ['<a@example.com>'],
      receipt: true,
      security: { protocol: 'smime', sign: true, encrypt: false },
      attachments: [
        { kind: 'file', name: 'a.txt', type: 'text/plain', data: new Uint8Array([104, 105]) },
        { kind: 'nextcloud', name: 'b.pdf', type: 'application/pdf', path: '/b.pdf', size: 3 },
        { kind: 'cached', name: 'c.png', type: 'image/png', key: 'k', id: '1' },
        { kind: 'message', name: 'd.eml', source: { kind: 'imap', folder: 'INBOX', uid: 4 } }
      ]
    })
    expect(cleanOutgoing(m)).toEqual(m)
  })

  it('takes no file or address where a text belongs', () => {
    const m = cleanOutgoing(
      mail({
        html: { path: '/etc/passwd' },
        text: { href: 'http://127.0.0.1:8090/status.php' },
        subject: ['x'],
        replyTo: { path: '/etc/passwd' },
        inReplyTo: 5,
        references: ['<a@example.com>', { path: '/etc/hosts' }],
        to: [{ email: { path: '/etc/passwd' } }, { email: 'ben@example.com', name: { x: 1 } }],
        cc: 'carl@example.com',
        attachments: [
          { kind: 'file', name: 'a', type: 't', data: { path: '/etc/passwd' } },
          { path: '/etc/passwd' },
          { kind: 'message', name: 'd.eml', source: { kind: 'file', path: '/etc/passwd' } },
          { kind: 'cached', name: 'c', type: 't', key: 'k', id: '1', path: '/etc/passwd', href: 'http://x' }
        ]
      })
    )
    expect(m.html).toBeUndefined()
    expect(m.text).toBe('')
    expect(m.subject).toBe('')
    expect(m.replyTo).toBeUndefined()
    expect(m.inReplyTo).toBeUndefined()
    expect(m.references).toEqual(['<a@example.com>'])
    expect(m.to).toEqual([{ email: 'ben@example.com' }])
    expect(m.cc).toEqual([])
    expect(m.attachments).toEqual([{ kind: 'cached', name: 'c', type: 't', key: 'k', id: '1' }])
  })
})

describe('putting a message together', () => {
  const build = (opts: Record<string, unknown>): Promise<string> =>
    new MailComposer({ disableFileAccess: true, disableUrlAccess: true, ...opts })
      .compile()
      .build()
      .then((b) => b.toString('utf8'))

  it('reads no file and fetches no address, though the text asks for it', async () => {
    await expect(build({ text: 'x', html: { path: '/etc/hosts' } })).rejects.toThrow()
    await expect(build({ text: { href: 'http://127.0.0.1:9/x' } })).rejects.toThrow()
    await expect(build({ text: 'x', attachments: [{ filename: 'h', path: '/etc/hosts' }] })).rejects.toThrow()
  })

  it('still builds a message with a picture pasted into the text and a file attached', async () => {
    const raw = await build({
      text: 'x',
      html: '<p>x<img src="data:image/png;base64,iVBORw0KGgo="></p>',
      attachments: [{ filename: 'a.txt', contentType: 'text/plain', content: Buffer.from('hi') }]
    })
    expect(raw).toContain('data:image/png;base64,iVBORw0KGgo=')
    expect(raw).toMatch(/filename=a.txt/)
  })
})
