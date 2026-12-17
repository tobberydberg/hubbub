import { describe, expect, it } from 'vitest'
import { calendarUriOf, davFailure, davReason, isTrashConflict, trashedWithUid } from './caldav-trash'

// Nextcloud's reasons for refusing a calendar change, and its calendar trash bin.

const sabre = (message: string): string =>
  '<?xml version="1.0" encoding="utf-8"?>\n<d:error xmlns:d="DAV:" xmlns:s="http://sabredav.org/ns">\n' +
  '  <s:exception>Sabre\\DAV\\Exception\\Forbidden</s:exception>\n' +
  `  <s:message>${message}</s:message>\n</d:error>`

const TRASH_REFUSAL = sabre(
  'A calendar object with URI abc-deleted.ics already exists in calendar 3, therefore this object can&apos;t be moved into the trashbin'
)

describe('the server’s reason', () => {
  it('is the message of its error answer', () => {
    expect(davReason(sabre('Access denied &amp; more'))).toBe('Access denied & more')
    expect(davReason('')).toBeUndefined()
    expect(davReason('<html>Bad gateway</html>')).toBeUndefined()
  })

  it('comes after the status', () => {
    expect(davFailure(403, sabre('Access denied'))).toBe('HTTP 403: Access denied')
    expect(davFailure(500, '')).toBe('HTTP 500')
  })
})

describe('the calendar trash bin', () => {
  it('is what a refused delete names', () => {
    expect(isTrashConflict(403, TRASH_REFUSAL)).toBe(true)
    expect(isTrashConflict(403, TRASH_REFUSAL.replace('&apos;', "'"))).toBe(true)
    expect(isTrashConflict(403, sabre('Access denied'))).toBe(false)
    expect(isTrashConflict(500, TRASH_REFUSAL)).toBe(false)
  })

  const answer = `<d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav" xmlns:nc="http://nextcloud.com/ns">
<d:response><d:href>/remote.php/dav/calendars/alice/trashbin/objects/12.ics</d:href><d:propstat><d:prop>
<cal:calendar-data>BEGIN:VCALENDAR&#13;
BEGIN:VEVENT&#13;
UID:040000008200E00074C5B7101A82E0080000000080A5&#13;
 2F2AB5DC01000000000000000010000000&#13;
END:VEVENT&#13;
BEGIN:VEVENT&#13;
UID:040000008200E00074C5B7101A82E0080000000080A52F2AB5DC01000000000000000010000000&#13;
RECURRENCE-ID:20261208T090000Z&#13;
END:VEVENT&#13;
END:VCALENDAR</cal:calendar-data><nc:calendar-uri>personal</nc:calendar-uri></d:prop></d:propstat></d:response>
<d:response><d:href>/remote.php/dav/calendars/alice/trashbin/objects/13.ics</d:href><d:propstat><d:prop>
<cal:calendar-data><![CDATA[BEGIN:VCALENDAR
BEGIN:VEVENT
UID:other
END:VEVENT
END:VCALENDAR]]></cal:calendar-data><nc:calendar-uri>personal</nc:calendar-uri></d:prop></d:propstat></d:response>
<d:response><d:href>/remote.php/dav/calendars/alice/trashbin/objects/14.ics</d:href><d:propstat><d:prop>
<cal:calendar-data>BEGIN:VCALENDAR
BEGIN:VEVENT
UID:040000008200E00074C5B7101A82E0080000000080A52F2AB5DC01000000000000000010000000
END:VEVENT
END:VCALENDAR</cal:calendar-data><nc:calendar-uri>work</nc:calendar-uri></d:prop></d:propstat></d:response>
</d:multistatus>`
  const uid = '040000008200E00074C5B7101A82E0080000000080A52F2AB5DC01000000000000000010000000'

  it('has deleted events found by their exact UID (folded too) and their calendar', () => {
    const [found, ...more] = trashedWithUid(answer, uid, 'personal')
    expect(more).toEqual([])
    expect(found).toMatchObject({
      href: '/remote.php/dav/calendars/alice/trashbin/objects/12.ics',
      calendarUri: 'personal'
    })
    // With its text as it was, to tell which deleted copy it is
    expect(found.ics).toContain('RECURRENCE-ID:20261208T090000Z')
    expect(trashedWithUid(answer, uid, 'work').map((t) => t.href)).toEqual([
      '/remote.php/dav/calendars/alice/trashbin/objects/14.ics'
    ])
    expect(trashedWithUid(answer, uid.slice(0, 20), 'personal')).toEqual([])
    expect(trashedWithUid('', uid, 'personal')).toEqual([])
  })

  it('names a calendar as its path does', () => {
    expect(calendarUriOf('/remote.php/dav/calendars/alice/personal/')).toBe('personal')
    expect(calendarUriOf('/remote.php/dav/calendars/alice/my%20work')).toBe('my work')
  })
})
