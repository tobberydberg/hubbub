import { describe, expect, it } from 'vitest'
import { bookingDay, bookingTokenIn, bookingUrl, formatFreeTimes } from './booking-pages'
import { formatDate, formatTime } from './calendar-time'

describe('booking pages', () => {
  const server = 'https://example.com/cloud'

  it('finds the page in a link to this server', () => {
    expect(
      bookingTokenIn('https://example.com/cloud/index.php/apps/calendar/appointment/QPFoM93Pt4x3', server)
    ).toBe('QPFoM93Pt4x3')
    expect(bookingTokenIn('https://example.com/cloud/apps/calendar/appointment/QPFoM93Pt4x3/', server)).toBe(
      'QPFoM93Pt4x3'
    )
    expect(bookingTokenIn(bookingUrl(server, 'abcd1234'), server)).toBe('abcd1234')
    // Confirming a booking is another page; other servers aren't asked
    expect(
      bookingTokenIn('https://example.com/cloud/apps/calendar/appointment/confirm/abc', server)
    ).toBeNull()
    expect(
      bookingTokenIn('https://other.example/cloud/apps/calendar/appointment/QPFoM93Pt4x3', server)
    ).toBeNull()
    expect(bookingTokenIn('https://example.com/cloud/apps/calendar/appointment/a%2F..', server)).toBeNull()
    expect(bookingTokenIn('nonsense', server)).toBeNull()
  })

  it('asks for local days', () => {
    expect(bookingDay(new Date(2026, 0, 5, 23, 30).getTime())).toBe('2026-01-05')
  })

  it('lists free times by day', () => {
    const a = new Date(2026, 10, 30, 9, 0).getTime()
    const b = new Date(2026, 10, 30, 9, 30).getTime()
    const c = new Date(2026, 11, 1, 10, 0).getTime()
    expect(formatFreeTimes([c, a, b])).toBe(
      `${formatDate(a)} ${formatTime(a)}, ${formatTime(b)} · ${formatDate(c)} ${formatTime(c)}`
    )
  })
})
