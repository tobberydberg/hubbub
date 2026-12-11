import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ImapSettings } from '@shared/ipc'
import type { SmtpSettings } from '@shared/mail'

const files = new Map<string, unknown>()
vi.mock('./storage', () => ({
  readJson: (name: string, fallback: unknown) => structuredClone(files.get(name) ?? fallback),
  writeJson: (name: string, value: unknown) => void files.set(name, structuredClone(value)),
  encryptSecret: (value: string) => ({ value, encrypted: false }),
  decryptSecret: (value: string) => value
}))
vi.mock('imapflow', () => ({ ImapFlow: class {} }))

const { headerValues, setImapSettings, smtpCredentials } = await import('./imap')

const smtp = (host: string, more: Partial<SmtpSettings> = {}): SmtpSettings => ({
  host,
  port: 587,
  security: 'starttls',
  username: '',
  ownPassword: false,
  ...more
})
const settings = (smtpHost?: string): ImapSettings => ({
  host: 'imap.example.com',
  port: 993,
  security: 'tls',
  username: 'anna@example.com',
  folders: ['INBOX'],
  ...(smtpHost ? { smtp: smtp(smtpHost) } : {})
})

describe('the mail password and the server for sending', () => {
  beforeEach(() => files.clear())

  it('goes to a server for sending in the mail server’s domain', async () => {
    await setImapSettings('a', settings('smtp.example.com'), 'secret')
    expect(smtpCredentials('a').password).toBe('secret')
    // Also one only being tried, in the same domain
    expect(smtpCredentials('a', smtp('mail.example.com')).password).toBe('secret')
  })

  it('never goes to a server the window just names', async () => {
    await setImapSettings('a', settings('smtp.example.com'), 'secret')
    expect(() => smtpCredentials('a', smtp('smtp.attacker.test'))).toThrow(/mail password again/)
    // Nor by saving it without the password typed
    await expect(setImapSettings('a', settings('smtp.attacker.test'))).rejects.toThrow(/mail password again/)
    expect(smtpCredentials('a').smtp.host).toBe('smtp.example.com')
  })

  it('goes to another domain’s server only when the mail password was typed for it', async () => {
    await setImapSettings('a', settings('smtp.provider.test'), 'secret')
    expect(smtpCredentials('a').password).toBe('secret')
    // Saved again without typing: still that server, and no other
    await setImapSettings('a', { ...settings('smtp.provider.test'), name: 'Anna' })
    expect(smtpCredentials('a').password).toBe('secret')
    expect(() => smtpCredentials('a', smtp('smtp.other.test'))).toThrow(/mail password again/)
    expect(() => smtpCredentials('a', smtp('smtp.provider.test', { port: 2525 }))).toThrow()
  })

  it('uses a password typed for the try, and sending’s own password', async () => {
    await setImapSettings('a', settings('smtp.example.com'), 'secret')
    expect(smtpCredentials('a', smtp('smtp.other.test'), 'typed').password).toBe('typed')
    expect(() => smtpCredentials('a', smtp('smtp.other.test', { ownPassword: true }))).toThrow(
      /password for sending/
    )
    await setImapSettings(
      'a',
      { ...settings(), smtp: smtp('smtp.other.test', { ownPassword: true }) },
      undefined,
      'own'
    )
    expect(smtpCredentials('a').password).toBe('own')
  })

  it('can be tried while mail is first set up, with what the form holds', () => {
    // Nothing stored yet: the typed password and the form's user name are all there is
    expect(smtpCredentials('new', smtp('smtp.example.com'), 'typed', ' anna@example.com ')).toEqual({
      smtp: smtp('smtp.example.com'),
      username: 'anna@example.com',
      password: 'typed'
    })
    expect(
      smtpCredentials(
        'new',
        smtp('smtp.example.com', { username: 'sender', ownPassword: true }),
        'own',
        'anna'
      )
    ).toMatchObject({ username: 'sender', password: 'own' })
    expect(() => smtpCredentials('new', smtp('smtp.example.com'))).toThrow(/No mail server is set up/)
    expect(() => smtpCredentials('new')).toThrow(/No mail server is set up/)
  })

  it('signs in as the user in the form only with the password typed for it', async () => {
    await setImapSettings('a', settings('smtp.example.com'), 'secret')
    expect(smtpCredentials('a', smtp('smtp.example.com'), 'typed', 'other@example.com').username).toBe(
      'other@example.com'
    )
    expect(smtpCredentials('a', smtp('smtp.example.com'), undefined, 'other@example.com')).toMatchObject({
      username: 'anna@example.com',
      password: 'secret'
    })
  })

  it('takes a server for sending without a name as none', async () => {
    await setImapSettings('a', { ...settings(), smtp: smtp('  ') }, 'secret')
    expect(() => smtpCredentials('a')).toThrow(/Sending mail isn’t set up/)
    await expect(
      setImapSettings('a', { ...settings(), smtp: smtp('smtp example.com') }, 'secret')
    ).rejects.toThrow(/Invalid server name for sending/)
  })

  it('keeps settings saved before this was kept working, and nothing more', async () => {
    files.set('imap.json', {
      a: { ...settings('smtp.provider.test'), password: { value: 'secret', encrypted: false } }
    })
    expect(smtpCredentials('a').password).toBe('secret')
    expect(() => smtpCredentials('a', smtp('smtp.attacker.test'))).toThrow(/mail password again/)
    await setImapSettings('a', { ...settings('smtp.provider.test'), name: 'Anna' })
    expect(smtpCredentials('a').password).toBe('secret')
    await expect(setImapSettings('a', settings('smtp.attacker.test'))).rejects.toThrow(/mail password again/)
  })
})

describe('headerValues', () => {
  it('reads each header of a name, folded lines joined, in the order they came', () => {
    const raw = Buffer.from(
      [
        'Authentication-Results: mx.mine.example;',
        '\tdkim=pass header.d=partner.example;',
        ' dmarc=pass header.from=partner.example',
        'authentication-results: mx.other.example; spf=pass',
        'Subject: x',
        '',
        ''
      ].join('\r\n')
    )
    expect(headerValues(raw, 'authentication-results')).toEqual([
      'mx.mine.example; dkim=pass header.d=partner.example; dmarc=pass header.from=partner.example',
      'mx.other.example; spf=pass'
    ])
    expect(headerValues(undefined, 'authentication-results')).toEqual([])
  })
})
