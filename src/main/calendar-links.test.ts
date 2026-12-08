import { describe, expect, it } from 'vitest'
import { nextcloudFeedUrl } from './calendar-links'

const feed = (link: string): string => nextcloudFeedUrl(new URL(link)).href

describe('nextcloudFeedUrl', () => {
  it('turns Nextcloud Calendar’s public page into the calendar file', () => {
    expect(feed('https://cloud.example.com/apps/calendar/p/AbC123xyz')).toBe(
      'https://cloud.example.com/remote.php/dav/public-calendars/AbC123xyz?export'
    )
    expect(feed('https://cloud.example.com/nc/index.php/apps/calendar/p/AbC123xyz/dayGridMonth/now')).toBe(
      'https://cloud.example.com/nc/remote.php/dav/public-calendars/AbC123xyz?export'
    )
    expect(feed('https://cloud.example.com/apps/calendar/embed/AbC123xyz')).toBe(
      'https://cloud.example.com/remote.php/dav/public-calendars/AbC123xyz?export'
    )
    // Several calendars in one link: the first
    expect(feed('https://cloud.example.com/apps/calendar/p/AbC-DeF')).toBe(
      'https://cloud.example.com/remote.php/dav/public-calendars/AbC?export'
    )
  })

  it('asks the calendar’s own address for its file', () => {
    expect(feed('http://127.0.0.1:8090/remote.php/dav/public-calendars/NmQE/')).toBe(
      'http://127.0.0.1:8090/remote.php/dav/public-calendars/NmQE/?export'
    )
    expect(feed('https://c.example/remote.php/dav/public-calendars/NmQE?export')).toBe(
      'https://c.example/remote.php/dav/public-calendars/NmQE?export'
    )
  })

  it('leaves every other link alone', () => {
    for (const link of [
      'https://calendar.google.com/calendar/ical/x/private-abc/basic.ics',
      'https://cloud.example.com/remote.php/dav/calendars/anna/personal/',
      'https://cloud.example.com/apps/calendar/timeGridWeek/now'
    ])
      expect(feed(link)).toBe(link)
  })
})
