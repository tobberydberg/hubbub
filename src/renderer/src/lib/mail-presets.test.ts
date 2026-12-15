import { describe, expect, it } from 'vitest'
import {
  discoveredSettings,
  isMailAddress,
  MAIL_PRESETS,
  signInRefused,
  presetForAddress,
  presetSettings,
  serverText
} from './mail-presets'

describe('MAIL_PRESETS', () => {
  it('has the servers the providers publish', () => {
    const servers = Object.fromEntries(
      Object.values(MAIL_PRESETS).map((p) => [p.id, { imap: p.imap, smtp: p.smtp }])
    )
    expect(servers).toEqual({
      google: {
        imap: { host: 'imap.gmail.com', port: 993, security: 'tls' },
        smtp: { host: 'smtp.gmail.com', port: 465, security: 'tls' }
      },
      icloud: {
        imap: { host: 'imap.mail.me.com', port: 993, security: 'tls' },
        smtp: { host: 'smtp.mail.me.com', port: 587, security: 'starttls' }
      },
      yahoo: {
        imap: { host: 'imap.mail.yahoo.com', port: 993, security: 'tls' },
        smtp: { host: 'smtp.mail.yahoo.com', port: 465, security: 'tls' }
      }
    })
  })

  it('links each to its page for app passwords, over https', () => {
    for (const p of Object.values(MAIL_PRESETS)) expect(p.appPasswordUrl).toMatch(/^https:\/\/[^/]+\//)
  })

  it('signs in with the address; iCloud then with the part before the @', () => {
    expect(MAIL_PRESETS.google.usernames('anna@gmail.example')).toEqual(['anna@gmail.example'])
    expect(MAIL_PRESETS.icloud.usernames('anna@icloud.com')).toEqual(['anna@icloud.com', 'anna'])
  })
})

describe('presetSettings', () => {
  it('reads and sends with the address and the same password', () => {
    expect(
      presetSettings(MAIL_PRESETS.google, ' anna@gmail.example ', 'Anna Test', 'anna@gmail.example')
    ).toEqual({
      host: 'imap.gmail.com',
      port: 993,
      security: 'tls',
      username: 'anna@gmail.example',
      folders: ['INBOX'],
      email: 'anna@gmail.example',
      name: 'Anna Test',
      // Gmail keeps its own copy of what's sent
      saveSent: false,
      smtp: { host: 'smtp.gmail.com', port: 465, security: 'tls', username: '', ownPassword: false }
    })
  })

  it('sends with the address when reading signs in without the domain (iCloud)', () => {
    const s = presetSettings(MAIL_PRESETS.icloud, 'anna@icloud.com', '', 'anna')
    expect(s.username).toBe('anna')
    expect(s.name).toBeUndefined()
    expect(s.saveSent).toBeUndefined()
    expect(s.smtp).toEqual({
      host: 'smtp.mail.me.com',
      port: 587,
      security: 'starttls',
      username: 'anna@icloud.com',
      ownPassword: false
    })
  })

  it('uses the local server given for testing instead', () => {
    const local = {
      imap: { host: '127.0.0.1', port: 3143, security: 'none' as const, username: '' },
      smtp: { host: '127.0.0.1', port: 3025, security: 'none' as const, username: '' }
    }
    const s = presetSettings(MAIL_PRESETS.yahoo, 'bob@yahoo.example', '', 'bob@yahoo.example', local)
    expect([s.host, s.port, s.security, s.smtp?.host, s.smtp?.port]).toEqual([
      '127.0.0.1',
      3143,
      'none',
      '127.0.0.1',
      3025
    ])
  })
})

describe('presetForAddress', () => {
  it('knows the providers by their addresses', () => {
    expect(presetForAddress('a@gmail.com')).toBe('google')
    expect(presetForAddress('a@ME.com')).toBe('icloud')
    expect(presetForAddress('a@yahoo.co.uk')).toBe('yahoo')
    expect(presetForAddress('a@example.com')).toBeNull()
    expect(presetForAddress('nobody')).toBeNull()
  })
})

describe('discoveredSettings', () => {
  it('keeps what was found, the user name for sending only when it differs', () => {
    expect(
      discoveredSettings(
        {
          imap: { host: 'mail.club.example', port: 993, security: 'tls', username: 'anna@club.example' },
          smtp: { host: 'mail.club.example', port: 465, security: 'tls', username: 'anna@club.example' }
        },
        'anna@club.example',
        ''
      )
    ).toEqual({
      host: 'mail.club.example',
      port: 993,
      security: 'tls',
      username: 'anna@club.example',
      folders: ['INBOX'],
      email: 'anna@club.example',
      smtp: { host: 'mail.club.example', port: 465, security: 'tls', username: '', ownPassword: false }
    })
  })

  it('is nothing without a server to read from', () => {
    expect(discoveredSettings({}, 'a@b.example', '')).toBeNull()
  })
})

describe('small helpers', () => {
  it('tells addresses', () => {
    expect(isMailAddress('anna@club.example')).toBe(true)
    expect(isMailAddress('anna@club')).toBe(false)
    expect(isMailAddress('anna club@x.example')).toBe(false)
  })

  it('tells a refused sign-in, in either language', () => {
    expect(signInRefused('The user name or password was not accepted.')).toBe(true)
    expect(signInRefused('Användarnamnet eller lösenordet godtogs inte.')).toBe(true)
    expect(signInRefused('The server could not be found.')).toBe(false)
  })

  it('sums a server up', () => {
    expect(serverText({ host: 'imap.example.com', port: 993, security: 'tls' }, 'none')).toBe(
      'imap.example.com:993 (TLS)'
    )
    expect(serverText({ host: 'h', port: 143, security: 'none' }, 'unencrypted')).toBe('h:143 (unencrypted)')
  })
})
