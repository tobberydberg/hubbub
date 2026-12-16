import { describe, expect, it } from 'vitest'
import { eventMapLink, mapLink } from './places'

describe('mapLink', () => {
  const geo = { lat: 57.7055, lon: 11.9668 }

  it('shows a place looked up at its position', () => {
    expect(mapLink('osm', 'Kungsgatan 12, Göteborg', geo)).toBe(
      'https://www.openstreetmap.org/?mlat=57.7055&mlon=11.9668#map=17/57.7055/11.9668'
    )
    expect(mapLink('google', 'x', geo)).toBe(
      'https://www.google.com/maps/search/?api=1&query=57.7055,11.9668'
    )
    expect(mapLink('apple', 'Room 4', geo)).toBe('https://maps.apple.com/?ll=57.7055,11.9668&q=Room%204')
  })

  it('searches for any other place by what it says', () => {
    expect(mapLink('osm', ' Kungsgatan 12, Göteborg ')).toBe(
      'https://www.openstreetmap.org/search?query=Kungsgatan%2012%2C%20G%C3%B6teborg'
    )
    expect(mapLink('google', 'Room 4')).toBe('https://www.google.com/maps/search/?api=1&query=Room%204')
    expect(mapLink('apple', 'Room 4')).toBe('https://maps.apple.com/?q=Room%204')
  })

  it('has nothing to show for no place or a link', () => {
    expect(mapLink('osm', '')).toBeNull()
    expect(mapLink('osm', undefined)).toBeNull()
    expect(mapLink('osm', 'https://cloud.example.com/call/abc')).toBeNull()
  })
})

describe('eventMapLink', () => {
  it('shows an event’s place, but not its call’s link', () => {
    expect(eventMapLink('osm', { location: 'Room 4' })).toBe(
      'https://www.openstreetmap.org/search?query=Room%204'
    )
    expect(
      eventMapLink('osm', { location: 'https://cloud.example.com/call/abc', talkToken: 'abc' })
    ).toBeNull()
    expect(
      eventMapLink('osm', {
        location: 'https://cloud.example.com/call/abc',
        talkToken: 'abc',
        geo: { lat: 1, lon: 2 }
      })
    ).toContain('mlat=1')
  })
})
