import { describe, expect, it } from 'vitest'
import { hubbubLinkIn, isHubbubLink, toHubbubLink } from '@shared/deep-link'
import { dateOf, linkAccount, linkServer, linkTarget, sameEventPath } from './deep-link'

const accounts = [
  { id: 'work', serverUrl: 'https://cloud.example.com' },
  { id: 'sub', serverUrl: 'https://cloud.example.com/nc/' },
  { id: 'test', serverUrl: 'http://127.0.0.1:8090' }
]

describe('Hubbub links', () => {
  it('are recognised only with the scheme, a server and a sensible length', () => {
    expect(isHubbubLink('hubbub://cloud.example.com/call/abc123')).toBe(true)
    expect(isHubbubLink('HUBBUB://cloud.example.com')).toBe(true)
    expect(isHubbubLink('https://cloud.example.com/call/abc123')).toBe(false)
    expect(isHubbubLink('hubbub:///call/abc123')).toBe(false)
    expect(isHubbubLink('hubbub:call/abc123')).toBe(false)
    expect(isHubbubLink(`hubbub://cloud.example.com/${'a'.repeat(3000)}`)).toBe(false)
    expect(isHubbubLink(42)).toBe(false)
  })

  it('are found among command line arguments', () => {
    expect(hubbubLinkIn(['/Applications/Hubbub', '--flag', 'hubbub://x.example/call/abcd'])).toBe(
      'hubbub://x.example/call/abcd'
    )
    expect(hubbubLinkIn(['hubbub', '--flag'])).toBeUndefined()
  })

  it('are made from Nextcloud links', () => {
    expect(toHubbubLink('https://cloud.example.com/call/abc#message_5')).toBe(
      'hubbub://cloud.example.com/call/abc#message_5'
    )
    expect(toHubbubLink('http://127.0.0.1:8090/call/abc')).toBe('hubbub://127.0.0.1:8090/call/abc')
  })
})

describe('linkAccount', () => {
  it('matches the server, by name and folder, keeping http or https', () => {
    expect(linkAccount('hubbub://cloud.example.com/call/abc#message_5', accounts)).toEqual({
      accountId: 'work',
      webUrl: 'https://cloud.example.com/call/abc#message_5'
    })
    expect(linkAccount('hubbub://Cloud.Example.com/nc/call/abc', accounts)?.accountId).toBe('sub')
    expect(linkAccount('hubbub://cloud.example.com/nc', accounts)?.accountId).toBe('sub')
    expect(linkAccount('hubbub://cloud.example.com/ncx/call/abc', accounts)?.accountId).toBe('work')
    expect(linkAccount('hubbub://127.0.0.1:8090/call/abc', accounts)?.webUrl).toBe(
      'http://127.0.0.1:8090/call/abc'
    )
    expect(linkAccount('hubbub://cloud.example.com', accounts)?.webUrl).toBe('https://cloud.example.com/')
  })

  it('finds no account for another server, or another scheme', () => {
    expect(linkAccount('hubbub://other.example.com/call/abc', accounts)).toBeNull()
    expect(linkAccount('hubbub://127.0.0.1:8091/call/abc', accounts)).toBeNull()
    expect(linkAccount('https://cloud.example.com/call/abc', accounts)).toBeNull()
    expect(linkServer('hubbub://other.example.com/call/abc')).toBe('https://other.example.com')
  })
})

describe('linkTarget', () => {
  const server = 'https://cloud.example.com/nc'
  const at = (path: string): ReturnType<typeof linkTarget> =>
    linkTarget(`https://cloud.example.com/nc/${path}`, server)

  it('reads conversations and messages', () => {
    expect(at('')).toEqual({ kind: 'server' })
    expect(at('call/abc123')).toEqual({ kind: 'conversation', token: 'abc123' })
    expect(at('index.php/call/abc123/')).toEqual({ kind: 'conversation', token: 'abc123' })
    expect(at('call/abc123#message_42')).toEqual({ kind: 'conversation', token: 'abc123', messageId: 42 })
    expect(at('call/abc123#message_x')).toEqual({ kind: 'conversation', token: 'abc123' })
    expect(at('call/ab')).toBeNull()
    expect(at('call/abc123/more')).toBeNull()
  })

  it('reads people and files', () => {
    expect(at('u/alice')).toEqual({ kind: 'person', userId: 'alice' })
    expect(at('u/anna%20b%40example.com')).toEqual({ kind: 'person', userId: 'anna b@example.com' })
    expect(at('f/123')).toEqual({ kind: 'file' })
    expect(at('apps/files/files/5?dir=/Docs')).toEqual({ kind: 'file' })
    expect(at('f/abc')).toBeNull()
  })

  it('reads calendar days and events', () => {
    const object = btoa('/remote.php/dav/calendars/alice/personal/Meeting%201.ics')
    expect(at('apps/calendar')).toEqual({ kind: 'calendar' })
    expect(at('apps/calendar/timeGridWeek/now')).toEqual({ kind: 'calendar' })
    expect(at('apps/calendar/timeGridDay/2026-12-01')).toEqual({ kind: 'calendar', date: '2026-12-01' })
    expect(at(`apps/calendar/dayGridMonth/2026-12-01/edit/sidebar/${object}/1764583200`)).toEqual({
      kind: 'calendar',
      date: '2026-12-01',
      href: '/remote.php/dav/calendars/alice/personal/Meeting 1.ics',
      occurrence: 1764583200000
    })
    expect(at(`apps/calendar/dayGridMonth/now/edit/popover/${object}/next`)).toEqual({
      kind: 'calendar',
      href: '/remote.php/dav/calendars/alice/personal/Meeting 1.ics'
    })
    // Something that isn't an event's path is left out
    expect(at(`apps/calendar/dayGridMonth/now/edit/popover/${btoa('/etc/passwd')}/next`)).toEqual({
      kind: 'calendar'
    })
  })

  it('refuses everything else', () => {
    expect(at('apps/settings/user')).toBeNull()
    expect(at('login')).toBeNull()
    expect(linkTarget('https://other.example.com/nc/call/abc123', server)).toBeNull()
    expect(linkTarget('https://cloud.example.com/call/abc123', server)).toBeNull()
  })

  it('compares event paths however they are written', () => {
    const linked = '/remote.php/dav/calendars/alice/personal/Meeting 1.ics'
    expect(sameEventPath('/remote.php/dav/calendars/alice/personal/Meeting%201.ics', linked)).toBe(true)
    expect(sameEventPath('/remote.php/dav/calendars/alice/personal/Other.ics', linked)).toBe(false)
    expect(new Date(dateOf('2026-12-01')).getDate()).toBe(1)
  })
})
