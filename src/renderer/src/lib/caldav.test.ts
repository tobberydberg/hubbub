import { describe, expect, it } from 'vitest'
import {
  onlineMeetingIn,
  parseCalendarList,
  parseEvents,
  placeOf,
  sharePrincipal,
  talkTokenIn,
  utcStamp
} from './caldav'

// Shaped like Nextcloud's responses (from a Nextcloud 31 test server)
const list = `<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav" xmlns:cs="http://calendarserver.org/ns/" xmlns:oc="http://owncloud.org/ns">
 <d:response><d:href>/remote.php/dav/calendars/alice/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
 <d:response><d:href>/remote.php/dav/calendars/alice/work/</d:href><d:propstat><d:prop>
  <d:displayname>Work</d:displayname><d:resourcetype><d:collection/><cal:calendar/></d:resourcetype>
  <x1:calendar-color xmlns:x1="http://apple.com/ns/ical/">#2E9E6BFF</x1:calendar-color><x1:calendar-order xmlns:x1="http://apple.com/ns/ical/">2</x1:calendar-order>
  <cs:getctag>http://sabre.io/ns/sync/7</cs:getctag><oc:owner-principal>principals/users/alice</oc:owner-principal>
  <d:current-user-privilege-set><d:privilege><d:write/></d:privilege><d:privilege><d:read/></d:privilege></d:current-user-privilege-set>
  <cal:supported-calendar-component-set><cal:comp name="VEVENT"/></cal:supported-calendar-component-set>
 </d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
 <d:response><d:href>/remote.php/dav/calendars/alice/personal/</d:href><d:propstat><d:prop>
  <d:displayname>Personal</d:displayname><d:resourcetype><d:collection/><cal:calendar/></d:resourcetype>
  <x1:calendar-order xmlns:x1="http://apple.com/ns/ical/">1</x1:calendar-order><cs:getctag>http://sabre.io/ns/sync/3</cs:getctag>
  <oc:owner-principal>principals/users/alice</oc:owner-principal>
  <d:current-user-privilege-set><d:privilege><d:all/></d:privilege></d:current-user-privilege-set>
 </d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
 <d:response><d:href>/remote.php/dav/calendars/alice/oncall_shared_by_bob/</d:href><d:propstat><d:prop>
  <d:displayname>Team on-call (Bob Test)</d:displayname><d:resourcetype><d:collection/><cal:calendar/></d:resourcetype>
  <x1:calendar-color xmlns:x1="http://apple.com/ns/ical/">#D9822B</x1:calendar-color><cs:getctag>http://sabre.io/ns/sync/1</cs:getctag>
  <oc:owner-principal>principals/users/bob</oc:owner-principal><x2:owner-displayname xmlns:x2="http://nextcloud.com/ns">Bob Test</x2:owner-displayname>
  <d:current-user-privilege-set><d:privilege><d:read/></d:privilege></d:current-user-privilege-set>
 </d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
 <d:response><d:href>/remote.php/dav/calendars/alice/tasks/</d:href><d:propstat><d:prop>
  <d:displayname>Tasks</d:displayname><d:resourcetype><d:collection/><cal:calendar/></d:resourcetype>
  <cal:supported-calendar-component-set><cal:comp name="VTODO"/></cal:supported-calendar-component-set>
 </d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
 <d:response><d:href>/remote.php/dav/calendars/alice/contact_birthdays/</d:href><d:propstat><d:prop>
  <d:displayname>Contact birthdays</d:displayname><d:resourcetype><d:collection/><cal:calendar/></d:resourcetype>
  <oc:owner-principal>principals/users/alice</oc:owner-principal>
  <d:current-user-privilege-set><d:privilege><d:write-properties/></d:privilege><d:privilege><d:read/></d:privilege></d:current-user-privilege-set>
 </d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
 <d:response><d:href>/remote.php/dav/calendars/alice/inbox/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/><cal:schedule-inbox/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
</d:multistatus>`

const report = `<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav">
 <d:response><d:href>/remote.php/dav/calendars/alice/work/standup.ics</d:href><d:propstat><d:prop><cal:calendar-data>BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:standup
SUMMARY:Daily standup
DTSTART:20261123T080000Z
DTEND:20261123T081500Z
LOCATION:https://cloud.example.com/index.php/call/txkonz23
RECURRENCE-ID:20261123T080000Z
END:VEVENT
BEGIN:VEVENT
UID:standup
SUMMARY:Daily standup
DTSTART:20261124T080000Z
DTEND:20261124T081500Z
LOCATION:https://cloud.example.com/index.php/call/txkonz23
RECURRENCE-ID:20261124T080000Z
END:VEVENT
END:VCALENDAR
</cal:calendar-data></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
 <d:response><d:href>/remote.php/dav/calendars/alice/work/review.ics</d:href><d:propstat><d:prop><cal:calendar-data>BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:review
SUMMARY:Architecture review &amp; planning
DTSTART:20261125T133000Z
DTEND:20261125T143000Z
DESCRIPTION:Bring the diagrams\\, please.
ORGANIZER;CN=Bob Test:mailto:bob@example.test
ATTENDEE;CN=Bob Test;PARTSTAT=ACCEPTED;ROLE=CHAIR:mailto:bob@example.test
ATTENDEE;CN=Alice Test;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:Alice@Example.test
BEGIN:VALARM
ACTION:DISPLAY
TRIGGER:-PT15M
END:VALARM
END:VEVENT
END:VCALENDAR
</cal:calendar-data></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
 <d:response><d:href>/remote.php/dav/calendars/alice/work/birthday.ics</d:href><d:propstat><d:prop><cal:calendar-data>BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:birthday
SUMMARY:Carol's birthday
DTSTART;VALUE=DATE:20261127
DTEND;VALUE=DATE:20261128
END:VEVENT
END:VCALENDAR
</cal:calendar-data></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
</d:multistatus>`

const ctx = {
  calendarHref: '/remote.php/dav/calendars/alice/work/',
  serverUrl: 'https://cloud.example.com',
  myEmails: ['alice@example.test']
}

describe('parseCalendarList', () => {
  const calendars = parseCalendarList(list, 'alice')

  it('keeps event calendars, in the user’s order', () => {
    expect(calendars.map((c) => c.name)).toEqual(['Contact birthdays', 'Team on-call', 'Personal', 'Work'])
  })

  it('reads colors, write access, sharing and the change tag', () => {
    const [birthdays, shared, personal, work] = calendars
    // Allowed to rename it (write-properties), not to write events into it
    expect(birthdays.writable).toBe(false)
    expect(work).toMatchObject({ color: '#2E9E6B', writable: true, ctag: 'http://sabre.io/ns/sync/7' })
    expect(personal).toMatchObject({ color: '#0082c9', writable: true, sharedBy: undefined })
    expect(shared).toMatchObject({ sharedBy: 'Bob Test', writable: false })
  })

  it('lists Nextcloud subscriptions as read-only calendars', () => {
    const [sub] = parseCalendarList(
      `<d:multistatus xmlns:d="DAV:" xmlns:cs="http://calendarserver.org/ns/"><d:response><d:href>/remote.php/dav/calendars/alice/holidays/</d:href><d:propstat><d:prop><d:displayname>Holidays</d:displayname><d:resourcetype><d:collection/><cs:subscribed/></d:resourcetype><cs:source><d:href>https://example.com/h.ics</d:href></cs:source><cs:getctag>5</cs:getctag><d:current-user-privilege-set><d:privilege><d:all/></d:privilege></d:current-user-privilege-set></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`,
      'alice'
    )
    expect(sub).toMatchObject({ name: 'Holidays', subscription: true, writable: false, ctag: '5' })
  })

  // Shaped like Nextcloud 35's answers: the owner's list, and the same list as Bob sees it
  const own = `<d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav" xmlns:cs="http://calendarserver.org/ns/" xmlns:oc="http://owncloud.org/ns"><d:response><d:href>/remote.php/dav/calendars/alice/groceries/</d:href><d:propstat><d:prop>
  <d:displayname>Groceries</d:displayname><d:resourcetype><d:collection/><cal:calendar/></d:resourcetype>
  <d:current-user-privilege-set><d:privilege><d:write/></d:privilege><d:privilege><d:read/></d:privilege></d:current-user-privilege-set>
  <cal:supported-calendar-component-set><cal:comp name="VTODO"/></cal:supported-calendar-component-set>
  <oc:invite><oc:user><d:href>principal:principals/users/bob</d:href><oc:common-name>Bob Test</oc:common-name><oc:invite-accepted/><oc:access><oc:read-write/></oc:access></oc:user><oc:user><d:href>principal:principals/groups/sales%20team</d:href><oc:common-name>Sales &amp; more</oc:common-name><oc:invite-accepted/><oc:access><oc:read/></oc:access></oc:user><oc:user><d:href>principal:principals/users/alice</d:href><oc:common-name>Alice Test</oc:common-name><oc:invite-accepted/><oc:access><oc:read-write/></oc:access></oc:user><oc:user><d:href>principal:principals/circles/455O7wJF</d:href><oc:common-name>Movers</oc:common-name><oc:invite-accepted/><oc:access><oc:read/></oc:access></oc:user></oc:invite>
  <cs:allowed-sharing-modes><cs:can-be-shared/><cs:can-be-published/></cs:allowed-sharing-modes>
  <cs:publish-url><d:href>https://cloud.example.com/remote.php/dav/public-calendars/2oRMPLFo</d:href></cs:publish-url>
  <d:owner><d:href>/remote.php/dav/principals/users/alice/</d:href></d:owner>
 </d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
 <d:response><d:href>/remote.php/dav/calendars/alice/chores_shared_by_bob/</d:href><d:propstat><d:prop>
  <d:displayname>Chores (Bob Test)</d:displayname><d:resourcetype><d:collection/><cal:calendar/></d:resourcetype>
  <d:current-user-privilege-set><d:privilege><d:write-properties/></d:privilege><d:privilege><d:read/></d:privilege></d:current-user-privilege-set>
  <cal:supported-calendar-component-set><cal:comp name="VTODO"/></cal:supported-calendar-component-set>
  <oc:invite/><cs:allowed-sharing-modes/>
  <oc:owner-principal>principals/users/bob</oc:owner-principal><x1:owner-displayname xmlns:x1="http://nextcloud.com/ns">Bob Test</x1:owner-displayname><oc:read-only>1</oc:read-only>
 </d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`

  it('reads who an own list is shared with (not its owner, for the link), at what access, and its public link', () => {
    const groceries = parseCalendarList(own, 'alice', 'VTODO').find((c) => c.name === 'Groceries')!
    expect(groceries).toMatchObject({
      name: 'Groceries',
      writable: true,
      sharedBy: undefined,
      canShare: true,
      canPublish: true,
      publicUrl: 'https://cloud.example.com/remote.php/dav/public-calendars/2oRMPLFo'
    })
    expect(groceries.shares).toEqual([
      {
        principal: 'principal:principals/users/bob',
        kind: 'user',
        id: 'bob',
        name: 'Bob Test',
        readOnly: false
      },
      {
        principal: 'principal:principals/groups/sales%20team',
        kind: 'group',
        id: 'sales team',
        name: 'Sales & more',
        readOnly: true
      },
      {
        principal: 'principal:principals/circles/455O7wJF',
        kind: 'team',
        id: '455O7wJF',
        name: 'Movers',
        readOnly: true
      }
    ])
  })

  it('reads who shared a list with the user, and that it is view only', () => {
    const chores = parseCalendarList(own, 'alice', 'VTODO').find((c) => c.name === 'Chores')
    expect(chores).toMatchObject({ sharedBy: 'Bob Test', sharedById: 'bob', writable: false })
    expect(chores?.shares).toBeUndefined()
    expect(chores?.canShare).toBeUndefined()
  })
})

describe('sharePrincipal', () => {
  it('names people, groups and teams as CalDAV sharing does', () => {
    expect(sharePrincipal(0, 'bob')).toBe('principal:principals/users/bob')
    expect(sharePrincipal(1, 'sales team')).toBe('principal:principals/groups/sales%20team')
    expect(sharePrincipal(7, 'abc123')).toBe('principal:principals/circles/abc123')
    expect(sharePrincipal(4, 'x@example.com')).toBeNull()
  })
})

describe('a calendar shared from another server', () => {
  // As Nextcloud 35 lists an accepted federated calendar: no owner, no change tag, a hashed name
  const xml = (
    name: string,
    privileges: string
  ): string => `<d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav">
 <d:response><d:href>/remote.php/dav/calendars/alice/${name}/</d:href><d:propstat><d:prop>
  <d:displayname>Team rota</d:displayname><d:resourcetype><d:collection/><cal:calendar/></d:resourcetype>
  <d:current-user-privilege-set>${privileges}</d:current-user-privilege-set>
  <cal:supported-calendar-component-set><cal:comp name="VEVENT"/></cal:supported-calendar-component-set>
 </d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`

  it('is shared with the user, from another server, read-only unless it lets them write', () => {
    const [remote] = parseCalendarList(
      xml('0cc175b9c0f1b6a831c399e269772661', '<d:privilege><d:read/></d:privilege>'),
      'alice'
    )
    expect(remote).toMatchObject({
      name: 'Team rota',
      federated: true,
      sharedBy: 'Another server',
      writable: false
    })
    expect(remote.sharedById).toBeUndefined()
    expect(remote.canShare).toBeUndefined()
    const [editable] = parseCalendarList(
      xml('0cc175b9c0f1b6a831c399e269772661', '<d:privilege><d:write-content/></d:privilege>'),
      'alice'
    )
    expect(editable.writable).toBe(true)
  })

  it('leaves out calendars in Nextcloud’s trash bin, which it still lists', () => {
    const deleted = xml('holidays', '<d:privilege><d:read/></d:privilege>').replace(
      '<d:displayname>',
      '<x2:deleted-at xmlns:x2="http://nextcloud.com/ns">2026-12-08T01:00:13+00:00</x2:deleted-at><d:displayname>'
    )
    expect(parseCalendarList(deleted, 'alice')).toEqual([])
    const kept = xml('holidays', '').replace(
      '<d:displayname>',
      '<x2:deleted-at xmlns:x2="http://nextcloud.com/ns"/><d:displayname>'
    )
    expect(parseCalendarList(kept, 'alice')).toHaveLength(1)
  })

  it('isn’t one when it only lacks an owner', () => {
    const [own] = parseCalendarList(xml('holidays', '<d:privilege><d:read/></d:privilege>'), 'alice')
    expect(own.federated).toBeUndefined()
    expect(own.sharedBy).toBeUndefined()
  })
})

describe('parseEvents', () => {
  const events = parseEvents(report, ctx)

  it('gives each occurrence of a repeating event its own entry', () => {
    const standups = events.filter((e) => e.uid === 'standup')
    expect(standups).toHaveLength(2)
    expect(new Set(standups.map((e) => e.id)).size).toBe(2)
    expect(standups[1].start).toBe(Date.UTC(2026, 10, 24, 8, 0))
    expect(standups[1].end - standups[1].start).toBe(15 * 60_000)
    expect(standups[0].recurrenceId).toBeTruthy()
  })

  it('finds the Talk conversation of the event', () => {
    expect(events[0].talkToken).toBe('txkonz23')
    expect(events.find((e) => e.uid === 'review')?.talkToken).toBeUndefined()
  })

  it('finds no conversation on a server without Talk', () => {
    expect(parseEvents(report, { ...ctx, talk: false }).every((e) => e.talkToken === undefined)).toBe(true)
  })

  it('reads invitations: organizer, attendees and the user’s own answer', () => {
    const review = events.find((e) => e.uid === 'review')!
    expect(review.title).toBe('Architecture review & planning')
    expect(review.description).toBe('Bring the diagrams, please.')
    expect(review.organizer).toMatchObject({ name: 'Bob Test', isMe: false })
    expect(review.attendees.map((a) => [a.name, a.answer, a.isMe])).toEqual([
      ['Bob Test', 'ACCEPTED', false],
      ['Alice Test', 'NEEDS-ACTION', true]
    ])
    expect(review.myAnswer).toBe('NEEDS-ACTION')
    expect(review.reminders).toEqual([15])
  })

  it('takes the answer you gave when you’re among the invitees at two of your addresses', () => {
    const twice = `<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav">
 <d:response><d:href>/remote.php/dav/calendars/alice/work/alias.ics</d:href><d:propstat><d:prop><cal:calendar-data>BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:alias
SUMMARY:Sent to my alias
DTSTART:20261127T090000Z
DTEND:20261127T100000Z
ORGANIZER;CN=Bob Test:mailto:bob@example.test
ATTENDEE;CN=Alice Test;PARTSTAT=NEEDS-ACTION:mailto:alice.alias@example.test
ATTENDEE;CN=Alice Test;PARTSTAT=DECLINED:mailto:alice@example.test
END:VEVENT
END:VCALENDAR
</cal:calendar-data></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
</d:multistatus>`
    const mine = { ...ctx, myEmails: ['alice@example.test', 'alice.alias@example.test'] }
    expect(parseEvents(twice, mine)[0].myAnswer).toBe('DECLINED')
    expect(parseEvents(twice, ctx)[0].myAnswer).toBe('DECLINED')
  })

  /** One event in a REPORT answer, with these lines in its VEVENT */
  const oneEvent = (lines: string): string => `<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav">
 <d:response><d:href>/remote.php/dav/calendars/alice/work/one.ics</d:href><d:propstat><d:prop><cal:calendar-data>BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:one
SUMMARY:Design review
DTSTART:20261127T090000Z
DTEND:20261127T100000Z
${lines}
END:VEVENT
END:VCALENDAR
</cal:calendar-data></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
</d:multistatus>`

  it('takes an invitee without an answer (no PARTSTAT) as not answered yet', () => {
    const [e] = parseEvents(
      oneEvent(
        'ORGANIZER;CN=Bob Test:mailto:bob@example.test\nATTENDEE;CN=Alice Test:mailto:alice@example.test'
      ),
      ctx
    )
    expect(e.myAnswer).toBe('NEEDS-ACTION')
  })

  it('gives no answer to someone who isn’t among the invitees, or who organizes it', () => {
    const notInvited = 'ORGANIZER;CN=Bob Test:mailto:bob@example.test\nATTENDEE:mailto:carol@example.test'
    expect(parseEvents(oneEvent(notInvited), ctx)[0].myAnswer).toBeUndefined()
    const organizing = 'ORGANIZER:mailto:alice@example.test\nATTENDEE:mailto:alice@example.test'
    expect(parseEvents(oneEvent(organizing), ctx)[0].myAnswer).toBeUndefined()
  })

  it('notes when the organizer gets no answers from Nextcloud (SCHEDULE-AGENT=CLIENT)', () => {
    const quiet =
      'ORGANIZER;SCHEDULE-AGENT=CLIENT:mailto:bob@example.test\nATTENDEE:mailto:alice@example.test'
    expect(parseEvents(oneEvent(quiet), ctx)[0].noReplies).toBe(true)
    const told = 'ORGANIZER:mailto:bob@example.test\nATTENDEE:mailto:alice@example.test'
    expect(parseEvents(oneEvent(told), ctx)[0].noReplies).toBeUndefined()
  })

  it('reads event data with the line endings encoded, as Nextcloud sends it', () => {
    const encoded = report.replace(/\n(?=[A-Z ])/g, '&#13;\n')
    expect(parseEvents(encoded, ctx).map((e) => e.uid)).toEqual(events.map((e) => e.uid))
  })

  it('keeps all-day events on their local day', () => {
    const birthday = events.find((e) => e.uid === 'birthday')!
    expect(birthday.allDay).toBe(true)
    expect(birthday.start).toBe(new Date(2026, 10, 27).getTime())
    expect(birthday.end).toBe(new Date(2026, 10, 28).getTime())
  })
})

describe('helpers', () => {
  it('only takes Talk links to the same server', () => {
    expect(talkTokenIn('Join: https://cloud.example.com/call/abc123', 'https://cloud.example.com/')).toBe(
      'abc123'
    )
    expect(
      talkTokenIn('https://other.example.com/index.php/call/abc123', 'https://cloud.example.com')
    ).toBeUndefined()
    // A look-alike host, or the server's address inside another link, isn't the server
    expect(talkTokenIn('https://cloudXexample.com/call/abc123', 'https://cloud.example.com')).toBeUndefined()
    expect(
      talkTokenIn('https://evil.test/?u=https://cloud.example.com/call/abc123', 'https://cloud.example.com')
    ).toBeUndefined()
    expect(
      talkTokenIn('https://evil.test/https://cloud.example.com/call/abc123', 'https://cloud.example.com')
    ).toBeUndefined()
    // Servers in a subfolder, and links at the end of a sentence
    expect(talkTokenIn('See https://host.test/nc/index.php/call/x1y2z3.', 'https://host.test/nc')).toBe(
      'x1y2z3'
    )
    expect(talkTokenIn('https://host.test/call/x1y2z3', 'https://host.test/nc')).toBeUndefined()
  })

  it('finds the link to join a Teams, Zoom or Meet meeting', () => {
    expect(
      onlineMeetingIn(
        undefined,
        'Microsoft Teams Meeting',
        'Join: https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0.'
      )
    ).toEqual({
      url: 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0',
      service: 'Microsoft Teams'
    })
    expect(onlineMeetingIn('https://us02web.zoom.us/j/123456?pwd=x')?.service).toBe('Zoom')
    expect(onlineMeetingIn('meet.google.com/abc', 'https://meet.google.com/abc-defg-hij')?.url).toBe(
      'https://meet.google.com/abc-defg-hij'
    )
    expect(onlineMeetingIn('Room 3', 'https://example.com')).toBeUndefined()
  })

  it('gives the place, but not a link to the event’s own call', () => {
    const talk = 'https://cloud.example.com/index.php/call/abc123'
    expect(placeOf({ location: talk, talkToken: 'abc123' })).toBeUndefined()
    expect(placeOf({ location: ' Room 4.12 ', talkToken: 'abc123' })).toBe('Room 4.12')
    expect(placeOf({ location: '' })).toBeUndefined()
    const teams = { url: 'https://teams.microsoft.com/l/meetup-join/x', service: 'Microsoft Teams' }
    expect(placeOf({ location: teams.url, onlineMeeting: teams })).toBeUndefined()
    // Another link, or a link in a sentence, is the place as written
    expect(placeOf({ location: 'https://example.com/venue', talkToken: 'abc123' })).toBe(
      'https://example.com/venue'
    )
    expect(placeOf({ location: `Room 2 or ${talk}`, talkToken: 'abc123' })).toBe(`Room 2 or ${talk}`)
  })

  it('writes CalDAV time stamps', () => {
    expect(utcStamp(Date.UTC(2026, 10, 24, 13, 5, 9))).toBe('20261124T130509Z')
  })
})
