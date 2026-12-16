import { decode, element, text } from './calendars'

// Rooms that can be booked for a meeting, from Nextcloud's room backends (such as Calendar Resource
// Management): invited like a person, Nextcloud accepts or declines for the room by its calendar.

export interface BookableRoom {
  email: string
  name: string
  capacity?: number
  /** The office it's in, and that building's address */
  building?: string
  address?: string
  /** Its floor, room number and kind ("Meeting room", "Phone booth") */
  story?: string
  number?: string
  type?: string
  /** What it has: VIDEO-CONFERENCING, TV, PROJECTOR, WHITEBOARD, PHONE, WHEELCHAIR-ACCESSIBLE, … */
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
    const prop = (name: string): string | undefined => decode(text(name, response)).trim() || undefined
    rooms.push({
      email: mailto.replace(/^mailto:/i, ''),
      name: decode(text('displayname', response)) || mailto.replace(/^mailto:/i, ''),
      capacity: capacity > 0 ? capacity : undefined,
      building: prop('room-building-name'),
      ...(prop('room-building-address') ? { address: prop('room-building-address') } : {}),
      ...(prop('room-building-story') ? { story: prop('room-building-story') } : {}),
      number: prop('room-building-room-number') ?? prop('room-number'),
      ...(prop('room-type') ? { type: prop('room-type') } : {}),
      features: decode(text('room-features', response))
        .split(',')
        .map((f) => f.trim())
        .filter(Boolean)
    })
  }
  return rooms.sort((a, b) => a.name.localeCompare(b.name))
}

/** What a room may have, in the order the filter shows them (others the server names come after) */
export const ROOM_FEATURES = [
  'VIDEO-CONFERENCING',
  'TV',
  'PROJECTOR',
  'WHITEBOARD',
  'PHONE',
  'WHEELCHAIR-ACCESSIBLE'
]

/** The sizes to filter by: "at least n people", up to the largest room */
export function roomSizes(rooms: BookableRoom[]): number[] {
  const largest = Math.max(0, ...rooms.map((r) => r.capacity ?? 0))
  return [2, 4, 6, 8, 10, 12, 16, 20, 30, 50].filter((n) => n <= largest)
}

/** The features the rooms have, known ones first */
export function roomFeatures(rooms: BookableRoom[]): string[] {
  const all = new Set(rooms.flatMap((r) => r.features.map((f) => f.toUpperCase())))
  return [
    ...ROOM_FEATURES.filter((f) => all.has(f)),
    ...[...all].filter((f) => !ROOM_FEATURES.includes(f)).sort()
  ]
}

export interface RoomFilter {
  /** Words in its name, number, floor, kind or office */
  query: string
  /** At least this many seats; 0 for any size */
  seats: number
  /** It has all of these */
  features: string[]
}

export function filterRooms(rooms: BookableRoom[], f: RoomFilter): BookableRoom[] {
  const words = f.query.toLowerCase().split(/\s+/).filter(Boolean)
  return rooms.filter((r) => {
    if (f.seats && (r.capacity ?? 0) < f.seats) return false
    const has = new Set(r.features.map((x) => x.toUpperCase()))
    if (!f.features.every((x) => has.has(x))) return false
    const text = [r.name, r.number, r.story, r.type, r.building].filter(Boolean).join(' ').toLowerCase()
    return words.every((w) => text.includes(w))
  })
}

export interface RoomGroup {
  /** The office; none for rooms in no building */
  building?: string
  address?: string
  rooms: BookableRoom[]
}

/** Rooms by the office they're in, offices A to Z and rooms in no building last; rooms A to Z in each */
export function roomsByBuilding(rooms: BookableRoom[]): RoomGroup[] {
  const groups = new Map<string, RoomGroup>()
  for (const r of rooms) {
    const key = r.building?.toLowerCase() ?? ''
    let g = groups.get(key)
    if (!g) {
      g = { ...(r.building ? { building: r.building } : {}), rooms: [] }
      groups.set(key, g)
    }
    if (!g.address && r.address) g.address = r.address
    g.rooms.push(r)
  }
  return [...groups.values()]
    .map((g) => ({ ...g, rooms: [...g.rooms].sort((a, b) => a.name.localeCompare(b.name)) }))
    .sort((a, b) => (!a.building ? 1 : !b.building ? -1 : a.building.localeCompare(b.building)))
}
