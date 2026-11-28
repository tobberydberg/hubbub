import { decode, element, text } from './calendars'

// Rooms that can be booked for a meeting, from Nextcloud's room backends (such as Calendar Resource
// Management): invited like a person, Nextcloud accepts or declines for the room by its calendar.

export interface BookableRoom {
  email: string
  name: string
  capacity?: number
  building?: string
  number?: string
  features: string[]
}

export function parseRooms(xml: string): BookableRoom[] {
  const rooms: BookableRoom[] = []
  for (const response of element('response', xml)) {
    const addresses = element('href', text('calendar-user-address-set', response)).map((h) =>
      decode(h.replace(/<[^>]+>/g, '').trim())
    )
    const mailto = addresses.find((a) => /^mailto:/i.test(a))
    if (!mailto) continue
    const capacity = Number(text('room-seating-capacity', response))
    rooms.push({
      email: mailto.replace(/^mailto:/i, ''),
      name: decode(text('displayname', response)) || mailto.replace(/^mailto:/i, ''),
      capacity: capacity > 0 ? capacity : undefined,
      building: decode(text('room-building-name', response)) || undefined,
      number: decode(text('room-number', response)) || undefined,
      features: decode(text('room-features', response))
        .split(',')
        .map((f) => f.trim())
        .filter(Boolean)
    })
  }
  return rooms.sort((a, b) => a.name.localeCompare(b.name))
}
