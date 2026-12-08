import { describe, expect, it } from 'vitest'
import type { CalendarInfo } from './caldav'
import { calendarsSharedBy, parsePendingShares, publicPageOf, subscriptionLinkOf } from './caldav-shares'

const cal = (over: Partial<CalendarInfo>): CalendarInfo => ({
  href: '/remote.php/dav/calendars/anna/x/',
  name: 'X',
  color: '#0082c9',
  order: 0,
  writable: true,
  ctag: '1',
  ...over
})

describe('parsePendingShares', () => {
  it('reads the calendars waiting to be accepted, as Nextcloud 35 lists them', () => {
    expect(
      parsePendingShares([
        {
          id: 7,
          displayName: 'Team rota',
          color: '#D9822B',
          sharedBy: 'ben@other.example',
          sharedByDisplayName: 'Ben',
          remoteUrl: 'https://other.example/remote.php/dav/remote-calendars/abc',
          permissions: 1,
          components: 'VEVENT'
        },
        {
          id: '8',
          displayName: '',
          color: null,
          sharedBy: 'cleo@far.example',
          sharedByDisplayName: '',
          remoteUrl: 'not a url',
          permissions: 31,
          components: 'VTODO'
        }
      ])
    ).toEqual([
      {
        id: 7,
        name: 'Team rota',
        color: '#D9822B',
        ownerName: 'Ben',
        owner: 'ben@other.example',
        server: 'other.example',
        writable: false,
        events: true
      },
      {
        id: 8,
        name: 'cleo@far.example',
        ownerName: 'cleo@far.example',
        owner: 'cleo@far.example',
        server: 'far.example',
        writable: true,
        events: false
      }
    ])
  })

  it('leaves out what isn’t a share, and takes no list as none', () => {
    expect(parsePendingShares(null)).toEqual([])
    expect(parsePendingShares({ id: 1 })).toEqual([])
    expect(parsePendingShares([null, 'x', { id: -1 }, { id: 'abc' }, { id: 1.5 }])).toEqual([])
    // Without components it may hold anything
    expect(parsePendingShares([{ id: 2 }])[0]).toMatchObject({
      id: 2,
      events: true,
      writable: false,
      server: ''
    })
  })
})

describe('calendarsSharedBy', () => {
  it('finds the calendars a person shares with you, whatever the case of their id', () => {
    const list = [
      cal({ href: 'a', sharedBy: 'Bob', sharedById: 'Bob' }),
      cal({ href: 'b' }),
      cal({ href: 'c', sharedBy: 'Cleo', sharedById: 'cleo' })
    ]
    expect(calendarsSharedBy(list, 'bob').map((c) => c.href)).toEqual(['a'])
    expect(calendarsSharedBy(list, 'dan')).toEqual([])
  })
})

describe('published calendar links', () => {
  it('gives the subscription link and the web page of a published calendar', () => {
    const published = cal({ publicUrl: 'https://cloud.example/remote.php/dav/public-calendars/TOKEN1/' })
    expect(subscriptionLinkOf(published)).toBe(
      'https://cloud.example/remote.php/dav/public-calendars/TOKEN1?export'
    )
    expect(publicPageOf(published, 'https://cloud.example/nc/')).toBe(
      'https://cloud.example/nc/index.php/apps/calendar/p/TOKEN1'
    )
    expect(subscriptionLinkOf(cal({}))).toBeUndefined()
    expect(publicPageOf(cal({}), 'https://cloud.example')).toBeUndefined()
  })
})
