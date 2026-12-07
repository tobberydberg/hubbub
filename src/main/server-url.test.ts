import { describe, expect, it } from 'vitest'
import { isUnencryptedAddress } from '@shared/ipc'
import {
  flowUrl,
  isLogout,
  isServerPage,
  loginServerUrl,
  normalizeServerUrl,
  NOT_ENCRYPTED,
  requireEncrypted
} from './server-url'

describe('server addresses', () => {
  it('normalizes what the user types', () => {
    expect(normalizeServerUrl('cloud.example.com/')).toBe('https://cloud.example.com')
    expect(normalizeServerUrl('https://example.com/nextcloud/index.php/apps/spreed')).toBe(
      'https://example.com/nextcloud'
    )
    expect(normalizeServerUrl('http://127.0.0.1:8090')).toBe('http://127.0.0.1:8090')
  })

  it('opens only web pages on the server being added to sign in', () => {
    const server = 'https://cloud.example.com'
    const hosts = ['cloud.example.com']
    const login = 'https://cloud.example.com/index.php/login/v2/flow/abc'
    expect(flowUrl(login, server, hosts)).toBe(login)
    expect(() => flowUrl('file:///Applications/Calculator.app', server, hosts)).toThrow(/file:/)
    expect(() => flowUrl('smb://evil.example/share', server, hosts)).toThrow(/smb:/)
    expect(() => flowUrl('https://evil.example/login', server, hosts)).toThrow(/another site/)
    // Not down to http from an https server
    expect(() => flowUrl('http://cloud.example.com/login', server, hosts)).toThrow(/http:/)
    expect(() => flowUrl(undefined, server, hosts)).toThrow(/isn’t valid/)
    // A server added with http may use http (a test server on this computer)
    expect(flowUrl('http://127.0.0.1:8090/login', 'http://127.0.0.1:8090', ['127.0.0.1:8090'])).toBe(
      'http://127.0.0.1:8090/login'
    )
  })

  it('keeps https when the login flow reports http', () => {
    expect(loginServerUrl('http://cloud.example.com/', 'https://cloud.example.com')).toBe(
      'https://cloud.example.com'
    )
    expect(loginServerUrl(undefined, 'https://cloud.example.com')).toBe('https://cloud.example.com')
    expect(loginServerUrl('http://127.0.0.1:8090', 'http://127.0.0.1:8090')).toBe('http://127.0.0.1:8090')
  })

  it('knows the pages of a server', () => {
    const server = 'https://example.com/nextcloud'
    expect(isServerPage(server, 'https://example.com/nextcloud/index.php/f/12')).toBe(true)
    expect(isServerPage(server, 'https://example.com/nextcloud')).toBe(true)
    expect(isServerPage(server, 'https://example.com/other/f/12')).toBe(false)
    expect(isServerPage(server, 'https://example.com/nextcloudx/f/12')).toBe(false)
    expect(isServerPage(server, 'http://example.com/nextcloud/f/12')).toBe(false)
    expect(isServerPage(server, 'https://evil.example/nextcloud/f/12')).toBe(false)
    expect(isServerPage('http://127.0.0.1:8090', 'http://127.0.0.1:8090/apps/files/')).toBe(true)
    expect(isServerPage(server, 'not a link')).toBe(false)
    expect(isLogout('https://example.com/nextcloud/index.php/logout?requesttoken=x')).toBe(true)
    expect(isLogout('https://example.com/nextcloud/apps/files/logout-notes.md')).toBe(false)
  })

  it('refuses an address that isn’t encrypted unless the user said to go on', () => {
    expect(() => requireEncrypted('http://calendar.example.com/feed.ics', undefined)).toThrow(NOT_ENCRYPTED)
    expect(() => requireEncrypted(new URL('http://192.168.1.10/dav/'), false)).toThrow(/isn’t encrypted/)
    expect(() => requireEncrypted('HTTP://calendar.example.com/', undefined)).toThrow(NOT_ENCRYPTED)
    // Only a plain yes counts
    expect(() => requireEncrypted('http://calendar.example.com/', 'yes' as unknown as boolean)).toThrow()
    expect(() => requireEncrypted('http://calendar.example.com/feed.ics', true)).not.toThrow()
    expect(() => requireEncrypted('https://calendar.example.com/feed.ics', undefined)).not.toThrow()
  })

  it('knows an address typed without encryption', () => {
    expect(isUnencryptedAddress('http://caldav.example.com')).toBe(true)
    expect(isUnencryptedAddress('  HTTP://caldav.example.com')).toBe(true)
    expect(isUnencryptedAddress('https://caldav.example.com')).toBe(false)
    // These become https
    expect(isUnencryptedAddress('webcal://calendar.example.com/feed.ics')).toBe(false)
    expect(isUnencryptedAddress('caldav.example.com')).toBe(false)
    expect(isUnencryptedAddress(undefined)).toBe(false)
  })
})
