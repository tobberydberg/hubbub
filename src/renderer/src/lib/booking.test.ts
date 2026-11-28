import { describe, expect, it } from 'vitest'
import { parseRooms } from './booking'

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
        features: ['VIDEO-CONFERENCING', 'PHONE']
      }
    ])
  })
})
