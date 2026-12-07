import { describe, expect, it } from 'vitest'
import { blockedUrl, domainOf, isPrivateAddress, sameMailDomain } from './mail-hosts'

describe('sameMailDomain', () => {
  const mail = { host: 'imap.example.com', username: 'anna@example.org', email: 'anna@example.net' }
  it('takes the mail server itself and servers in the account’s domains', () => {
    expect(sameMailDomain(mail, 'imap.example.com')).toBe(true)
    expect(sameMailDomain(mail, 'SMTP.Example.com')).toBe(true)
    expect(sameMailDomain(mail, 'mail.example.org')).toBe(true)
    expect(sameMailDomain(mail, 'example.net')).toBe(true)
  })
  it('refuses a server somewhere else', () => {
    expect(sameMailDomain(mail, 'smtp.attacker.test')).toBe(false)
    expect(sameMailDomain(mail, 'example.com.attacker.test')).toBe(false)
    expect(sameMailDomain(mail, 'notexample.com')).toBe(false)
    expect(sameMailDomain(mail, '203.0.113.5')).toBe(false)
    expect(sameMailDomain(mail, '')).toBe(false)
  })
  it('takes an address only when it is the mail server’s own', () => {
    const local = { host: '127.0.0.1', username: 'alice' }
    expect(sameMailDomain(local, '127.0.0.1')).toBe(true)
    expect(sameMailDomain(local, '127.0.0.2')).toBe(false)
    expect(sameMailDomain(local, 'smtp.example.com')).toBe(false)
  })
  it('doesn’t take a bare top-level name as a domain', () => {
    expect(sameMailDomain({ host: 'mailhost', username: 'a@com' }, 'evil.com')).toBe(false)
  })
})

describe('domainOf', () => {
  it('is the last two labels, or the address itself', () => {
    expect(domainOf('imap.mail.example.com')).toBe('example.com')
    expect(domainOf('10.0.0.1')).toBe('10.0.0.1')
    expect(domainOf('imap.example.co.uk')).toBe('example.co.uk')
    expect(sameMailDomain({ host: 'imap.example.co.uk', username: 'a' }, 'smtp.other.co.uk')).toBe(false)
  })
})

describe('isPrivateAddress', () => {
  it('knows this computer and private networks', () => {
    for (const ip of [
      '127.0.0.1',
      '127.8.9.1',
      '10.1.2.3',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '224.0.0.1',
      '::1',
      '::',
      'fe80::1',
      'fd00::1',
      'fc00::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:a00:1',
      '64:ff9b::a00:1',
      '[::1]',
      'fe80::1%en0',
      'not-an-address'
    ])
      expect(isPrivateAddress(ip), ip).toBe(true)
  })
  it('lets public addresses through', () => {
    for (const ip of ['93.184.216.34', '172.32.0.1', '8.8.8.8', '2001:4860:4860::8888', '::ffff:8.8.8.8'])
      expect(isPrivateAddress(ip), ip).toBe(false)
  })
})

describe('blockedUrl', () => {
  const dns =
    (map: Record<string, string[]>) =>
    (host: string): Promise<string[]> =>
      map[host] ? Promise.resolve(map[host]) : Promise.reject(new Error('ENOTFOUND'))
  const resolve = dns({
    'pics.example.com': ['93.184.216.34'],
    'rebind.example.com': ['93.184.216.34', '127.0.0.1'],
    'inside.example.com': ['192.168.1.10'],
    'six.example.com': ['fd12::1']
  })
  it('lets a public server through', async () => {
    expect(await blockedUrl('https://pics.example.com/a.png', resolve)).toBeNull()
    expect(await blockedUrl('http://pics.example.com/a.png', resolve)).toBeNull()
    expect(await blockedUrl('https://93.184.216.34/a.png', resolve)).toBeNull()
  })
  it('blocks this computer and private networks, by address or by name', async () => {
    for (const url of [
      'http://127.0.0.1:8090/status.php',
      'http://localhost/x',
      'http://[::1]/x',
      'http://192.168.1.1/x',
      'http://169.254.169.254/latest/meta-data',
      'http://2130706433/x',
      'http://0x7f.1/x',
      'http://printer/x',
      'http://nas.local/x',
      'https://inside.example.com/x',
      'https://rebind.example.com/x',
      'https://six.example.com/x',
      'https://unknown.example.com/x',
      'https://user:pw@pics.example.com/x'
    ])
      expect(await blockedUrl(url, resolve), url).not.toBeNull()
  })
  it('takes only web addresses, and only https when asked', async () => {
    expect(await blockedUrl('file:///etc/passwd', resolve)).not.toBeNull()
    expect(await blockedUrl('ftp://pics.example.com/a', resolve)).not.toBeNull()
    expect(await blockedUrl('http://pics.example.com/a', resolve, true)).not.toBeNull()
    expect(await blockedUrl('https://pics.example.com/a', resolve, true)).toBeNull()
  })
})
