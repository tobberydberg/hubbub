import { describe, expect, it } from 'vitest'
import {
  filterRooms,
  parseRooms,
  roomFeatures,
  roomsByBuilding,
  roomSizes,
  type BookableRoom
} from './booking'

const xml = `<d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/remote.php/dav/principals/calendar-rooms/</d:href><d:propstat><d:prop><d:displayname/></d:prop><d:status>HTTP/1.1 404 Not Found</d:status></d:propstat></d:response><d:response><d:href>/remote.php/dav/principals/calendar-rooms/calendar_resource_management-room-orion/</d:href><d:propstat><d:prop><d:displayname>Orion</d:displayname><cal:calendar-user-address-set><d:href>mailto:orion@rooms.example.test</d:href><d:href>/remote.php/dav/principals/calendar-rooms/calendar_resource_management-room-orion/</d:href></cal:calendar-user-address-set><cal:calendar-user-type>ROOM</cal:calendar-user-type><x1:room-type xmlns:x1="http://nextcloud.com/ns">Meeting room</x1:room-type><x1:room-seating-capacity xmlns:x1="http://nextcloud.com/ns">8</x1:room-seating-capacity><x1:room-building-name xmlns:x1="http://nextcloud.com/ns">Test HQ</x1:room-building-name><x1:room-features xmlns:x1="http://nextcloud.com/ns">VIDEO-CONFERENCING,PHONE</x1:room-features></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`

describe('parseRooms', () => {
  it('reads Nextcloud’s room principals', () => {
    expect(parseRooms(xml)).toEqual([
      {
        email: 'orion@rooms.example.test',
        name: 'Orion',
        capacity: 8,
        building: 'Test HQ',
        number: undefined,
        type: 'Meeting room',
        features: ['VIDEO-CONFERENCING', 'PHONE']
      }
    ])
  })
})

// As Nextcloud 35 with Calendar Resource Management answers (the 404 propstat included)
const atlas = `<d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/remote.php/dav/principals/calendar-rooms/calendar_resource_management-room-atlas/</d:href><d:propstat><d:prop><d:displayname>Atlas</d:displayname><cal:calendar-user-address-set><d:href>mailto:atlas@rooms.example.test</d:href></cal:calendar-user-address-set><cal:calendar-user-type>ROOM</cal:calendar-user-type><x1:room-type xmlns:x1="http://nextcloud.com/ns">Meeting room</x1:room-type><x1:room-seating-capacity xmlns:x1="http://nextcloud.com/ns">10</x1:room-seating-capacity><x1:room-building-name xmlns:x1="http://nextcloud.com/ns">North Office</x1:room-building-name><x1:room-features xmlns:x1="http://nextcloud.com/ns">VIDEO-CONFERENCING,TV,WHITEBOARD</x1:room-features><x1:room-building-address xmlns:x1="http://nextcloud.com/ns">Example Street 1, 12345 Testville</x1:room-building-address><x1:room-building-story xmlns:x1="http://nextcloud.com/ns">2nd floor</x1:room-building-story><x1:room-building-room-number xmlns:x1="http://nextcloud.com/ns">2.01</x1:room-building-room-number></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat><d:propstat><d:prop><x1:room-number xmlns:x1="http://nextcloud.com/ns"/></d:prop><d:status>HTTP/1.1 404 Not Found</d:status></d:propstat></d:response></d:multistatus>`

describe('rooms by office', () => {
  it('reads the building’s address, the floor and the room number', () => {
    expect(parseRooms(atlas)).toEqual([
      {
        email: 'atlas@rooms.example.test',
        name: 'Atlas',
        capacity: 10,
        building: 'North Office',
        address: 'Example Street 1, 12345 Testville',
        story: '2nd floor',
        number: '2.01',
        type: 'Meeting room',
        features: ['VIDEO-CONFERENCING', 'TV', 'WHITEBOARD']
      }
    ])
  })

  const room = (name: string, over: Partial<BookableRoom> = {}): BookableRoom => ({
    email: `${name.toLowerCase()}@rooms.example.test`,
    name,
    features: [],
    ...over
  })
  const rooms = [
    room('Vega', { building: 'North Office', capacity: 1, features: ['PHONE'], type: 'Phone booth' }),
    room('Atlas', {
      building: 'North Office',
      address: 'Example Street 1',
      capacity: 10,
      features: ['VIDEO-CONFERENCING', 'TV']
    }),
    room('Draco', {
      building: 'South Office',
      capacity: 12,
      features: ['WHEELCHAIR-ACCESSIBLE', 'VIDEO-CONFERENCING']
    }),
    room('Loft', { capacity: 6, features: ['SOFA'] })
  ]

  it('groups them by office, A to Z, with rooms in no building last', () => {
    expect(roomsByBuilding(rooms).map((g) => [g.building, g.address, g.rooms.map((r) => r.name)])).toEqual([
      ['North Office', 'Example Street 1', ['Atlas', 'Vega']],
      ['South Office', undefined, ['Draco']],
      [undefined, undefined, ['Loft']]
    ])
  })

  it('filters by size, by what they have and by words', () => {
    const names = (f: Partial<Parameters<typeof filterRooms>[1]>): string[] =>
      filterRooms(rooms, { query: '', seats: 0, features: [], ...f }).map((r) => r.name)
    expect(names({ seats: 8 })).toEqual(['Atlas', 'Draco'])
    expect(names({ features: ['VIDEO-CONFERENCING'] })).toEqual(['Atlas', 'Draco'])
    expect(names({ features: ['VIDEO-CONFERENCING', 'WHEELCHAIR-ACCESSIBLE'] })).toEqual(['Draco'])
    expect(names({ query: 'south' })).toEqual(['Draco'])
    expect(names({ query: 'phone booth' })).toEqual(['Vega'])
    expect(names({ seats: 50 })).toEqual([])
  })

  it('offers the sizes and features there are', () => {
    expect(roomSizes(rooms)).toEqual([2, 4, 6, 8, 10, 12])
    expect(roomSizes([])).toEqual([])
    expect(roomFeatures(rooms)).toEqual([
      'VIDEO-CONFERENCING',
      'TV',
      'PHONE',
      'WHEELCHAIR-ACCESSIBLE',
      'SOFA'
    ])
  })
})
