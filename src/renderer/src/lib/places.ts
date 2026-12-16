import { placeOf, type CalendarEvent, type Geo } from './caldav'

// Opening an event's place on a map, in the browser: at its position when it was looked up (GEO), else by
// what the place says. Nothing is sent from Hubbub; the map site gets the place when the link is opened.

export type MapService = 'osm' | 'google' | 'apple'

/** The choices in Settings → Calendar → Places, in order */
export const MAP_SERVICES: MapService[] = ['osm', 'google', 'apple']

/** The link that shows a place on a map; null when there's nothing to show (no place, or only a link) */
export function mapLink(service: MapService, place: string | undefined, geo?: Geo): string | null {
  const text = place?.trim() ?? ''
  const q = encodeURIComponent(text)
  if (geo) {
    const { lat, lon } = geo
    if (service === 'google') return `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`
    if (service === 'apple') return `https://maps.apple.com/?ll=${lat},${lon}${text ? `&q=${q}` : ''}`
    return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`
  }
  if (!text || /^https?:\/\//i.test(text)) return null
  if (service === 'google') return `https://www.google.com/maps/search/?api=1&query=${q}`
  if (service === 'apple') return `https://maps.apple.com/?q=${q}`
  return `https://www.openstreetmap.org/search?query=${q}`
}

/** "Open in map" for an event: at its position, or by its place (not a link to its call) */
export const eventMapLink = (
  service: MapService,
  e: Pick<CalendarEvent, 'location' | 'talkToken' | 'onlineMeeting' | 'geo'>
): string | null => mapLink(service, placeOf(e), e.geo)
