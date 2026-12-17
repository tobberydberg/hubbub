import { describe, expect, it } from 'vitest'
import { parseEvents } from './caldav'
import {
  invitationGlance,
  cancelledInvitation,
  cancellationOf,
  revives,
  scheduledByClient,
  includesMe,
  withMe,
  conflictHref,
  invitationFileName,
  parseMailInvitation,
  pendingChange,
  refusedChange,
  sequenceOf,
  trashesInvitation,
  updatedInvitation
} from './invitations'

// Shaped like an invitation from Microsoft Exchange / Teams
const teams = (sequence: number, start = '20261127T100000', partstat = 'NEEDS-ACTION'): string =>
  [
    'BEGIN:VCALENDAR',
    'METHOD:REQUEST',
    'PRODID:Microsoft Exchange Server 2010',
    'VERSION:2.0',
    'BEGIN:VTIMEZONE',
    'TZID:W. Europe Standard Time',
    'BEGIN:STANDARD',
    'DTSTART:16010101T030000',
    'TZOFFSETFROM:+0200',
    'TZOFFSETTO:+0100',
    'RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=10',
    'END:STANDARD',
    'BEGIN:DAYLIGHT',
    'DTSTART:16010101T020000',
    'TZOFFSETFROM:+0100',
    'TZOFFSETTO:+0200',
    'RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=3',
    'END:DAYLIGHT',
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    'ORGANIZER;CN=Erik Partner:mailto:erik@partner.example',
    `ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=${partstat};RSVP=TRUE;CN=Alice Test:mailto:alice@example.test`,
    'UID:040000008200E00074C5B7101A82E008ABC',
    'SUMMARY:Integration kick-off',
    `DTSTART;TZID=W. Europe Standard Time:${start}`,
    `DTEND;TZID=W. Europe Standard Time:${start.replace('T10', 'T11')}`,
    `SEQUENCE:${sequence}`,
    'X-MICROSOFT-SKYPETEAMSMEETINGURL:https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n')

const read = (ics: string, myEmails = ['alice@example.test']) =>
  parseEvents(
    `<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/x.ics</d:href><d:propstat><d:prop><c:calendar-data>${ics
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')}</c:calendar-data></d:prop></d:propstat></d:response></d:multistatus>`,
    { calendarHref: '/c/', serverUrl: 'https://cloud.example.com', myEmails }
  )

describe('mail invitations', () => {
  it('reads an invitation and stores it without METHOD', () => {
    const inv = parseMailInvitation(teams(0), 'REQUEST')!
    expect(inv).toMatchObject({ method: 'REQUEST', uid: '040000008200E00074C5B7101A82E008ABC', sequence: 0 })
    expect(inv.ics).not.toContain('METHOD:')
    const [event] = read(inv.ics)
    expect(event.myAnswer).toBe('NEEDS-ACTION')
    expect(event.onlineMeeting?.service).toBe('Microsoft Teams')
    expect(inv.end).toBeGreaterThan(Date.UTC(2026, 10, 27))
  })

  it('ignores replies and anything that isn’t an event', () => {
    expect(parseMailInvitation(teams(0), 'REPLY')).toBeNull()
    expect(parseMailInvitation('not a calendar', 'REQUEST')).toBeNull()
  })

  it('takes the organizer’s update and keeps the user’s answer while the time stays', () => {
    const stored = parseMailInvitation(teams(0, '20261127T100000', 'ACCEPTED'), 'REQUEST')!.ics
    const update = teams(1).replace('SUMMARY:Integration kick-off', 'SUMMARY:Kick-off, new agenda')
    const merged = updatedInvitation(stored, update, ['Alice@example.test'])
    expect(sequenceOf(merged)).toBe(1)
    expect(read(merged)[0]).toMatchObject({ title: 'Kick-off, new agenda', myAnswer: 'ACCEPTED' })
  })

  it('asks for an answer again when the organizer moves the meeting', () => {
    const stored = parseMailInvitation(teams(0, '20261127T100000', 'ACCEPTED'), 'REQUEST')!.ics
    const merged = updatedInvitation(stored, teams(1, '20261127T140000', 'ACCEPTED'), ['Alice@example.test'])
    expect(merged).toContain('T140000')
    expect(read(merged)[0].myAnswer).toBe('NEEDS-ACTION')
  })

  it('marks a cancelled meeting', () => {
    const stored = parseMailInvitation(teams(0), 'REQUEST')!.ics
    expect(read(cancelledInvitation(stored, 1))[0].status).toBe('CANCELLED')
  })

  it('brings a meeting back only with an invitation newer than the cancellation', () => {
    const stored = parseMailInvitation(teams(3), 'REQUEST')!.ics
    const cancelled = cancelledInvitation(stored, 3)
    expect(cancellationOf(cancelled)).toEqual({ cancelled: true, sequence: 3 })
    expect(revives(cancelled, 3)).toBe(false)
    expect(revives(cancelled, 4)).toBe(true)
    expect(revives(stored, 5)).toBe(false)
  })

  it('brings back a meeting an older cancellation was applied to (before versions were noted)', () => {
    const stored = parseMailInvitation(teams(3), 'REQUEST')!.ics
    const legacy = stored.replace('BEGIN:VEVENT', 'BEGIN:VEVENT\r\nSTATUS:CANCELLED')
    expect(cancellationOf(legacy)).toEqual({ cancelled: true, sequence: null })
    expect(revives(legacy, 3)).toBe(true)
    expect(revives(legacy, 2)).toBe(false)
  })

  it('marks the organizer as scheduling the meeting, and takes the mark off again', () => {
    const stored = parseMailInvitation(teams(0), 'REQUEST')!.ics
    const marked = scheduledByClient(stored, true)
    expect(marked).toMatch(/ORGANIZER[^:]*SCHEDULE-AGENT=CLIENT/)
    expect(marked).toMatch(/ATTENDEE[^:]*SCHEDULE-AGENT=CLIENT/)
    const clean = scheduledByClient(marked, false)
    expect(clean).not.toContain('SCHEDULE-AGENT')
    expect(read(clean)[0].myAnswer).toBe('NEEDS-ACTION')
  })

  it('marks only the organizer of a meeting you are invited to, so your answer is remembered', () => {
    // Nextcloud skips a marked invitee: taking the mark off then looked like a first answer, and was mailed
    const stored = parseMailInvitation(teams(0), 'REQUEST')!.ics
    const marked = scheduledByClient(stored, true, false)
    expect(marked).toMatch(/ORGANIZER[^:]*SCHEDULE-AGENT=CLIENT/)
    expect(marked).not.toMatch(/ATTENDEE[^:]*SCHEDULE-AGENT/)
    expect(scheduledByClient(marked, false)).not.toContain('SCHEDULE-AGENT')
  })

  it('adds you to an invitation that doesn’t list you, unanswered', () => {
    const stored = parseMailInvitation(teams(0), 'REQUEST')!.ics
    const me = { email: 'tobias@example.test', name: 'Tobias' }
    expect(includesMe(stored, ['alice@example.test'])).toBe(true)
    expect(withMe(stored, me, ['alice@example.test'])).toBe(stored)
    const forwarded = withMe(stored, me, ['tobias@example.test'])
    expect(includesMe(forwarded, ['tobias@example.test'])).toBe(true)
    const [event] = read(forwarded, ['tobias@example.test'])
    expect(event.myAnswer).toBe('NEEDS-ACTION')
  })

  it('names files after safe UIDs only', () => {
    expect(invitationFileName('040000008200E008ABC')).toBe('040000008200E008ABC.ics')
    expect(invitationFileName('../evil/uid')).toMatch(/^hubbub-[\w-]+\.ics$/)
  })

  it('takes updates and cancellations only from the meeting’s organizer', () => {
    const stored = parseMailInvitation(teams(0), 'REQUEST')!.ics
    const mine = ['alice@example.test']
    expect(refusedChange(stored, teams(1), mine)).toBeNull()
    // Anyone who knows the UID: a co-invitee, or someone the invitation was forwarded to
    const forged = teams(5).replace('mailto:erik@partner.example', 'mailto:mallory@evil.example')
    expect(refusedChange(stored, forged, mine)).toMatch(/mallory@evil\.example.*erik@partner\.example/)
    expect(refusedChange(stored, teams(5).replace(/ORGANIZER[^\r]*\r\n/, ''), mine)).toMatch(/no one/)
    // The user's own meeting, or an event without an organizer, isn't changed by mail at all
    const own = stored.replace('mailto:erik@partner.example', 'mailto:alice@example.test')
    expect(refusedChange(own, own, mine)).toMatch(/you organize/)
    const plain = stored.replace(/ORGANIZER[^\r]*\r\n/, '')
    expect(refusedChange(plain, teams(1), mine)).toMatch(/your own event/)
  })
})

describe('what a mail would change', () => {
  const mine = ['alice@example.test']
  const stored = parseMailInvitation(teams(1), 'REQUEST')!.ics
  const inv = (sequence: number, method = 'REQUEST', ics = teams(sequence)) =>
    parseMailInvitation(ics.replace('METHOD:REQUEST', `METHOD:${method}`), method)!
  it('is an update when newer, a cancellation when the meeting is still on', () => {
    expect(pendingChange(stored, inv(2), mine)).toBe('update')
    expect(pendingChange(stored, inv(1), mine)).toBeNull()
    expect(pendingChange(stored, inv(0), mine)).toBeNull()
    expect(pendingChange(stored, inv(1, 'CANCEL'), mine)).toBe('cancel')
    expect(pendingChange(stored, inv(0, 'CANCEL'), mine)).toBeNull()
  })
  it('is nothing once cancelled, until a newer invitation brings the meeting back', () => {
    const off = cancelledInvitation(stored, 1)
    expect(pendingChange(off, inv(1, 'CANCEL'), mine)).toBeNull()
    expect(pendingChange(off, inv(1), mine)).toBeNull()
    expect(pendingChange(off, inv(2), mine)).toBe('update')
  })
  it('is nothing when the mail names another organizer, or the meeting is your own', () => {
    const forged = teams(5).replace('mailto:erik@partner.example', 'mailto:mallory@evil.example')
    expect(pendingChange(stored, inv(5, 'REQUEST', forged), mine)).toBeNull()
    const own = stored.replace('mailto:erik@partner.example', 'mailto:alice@example.test')
    expect(pendingChange(own, inv(5), mine)).toBeNull()
  })
})

describe('invitation glance', () => {
  const reply = (start: string): string =>
    [
      'BEGIN:VCALENDAR',
      'METHOD:REPLY',
      'BEGIN:VEVENT',
      'UID:abc-123',
      'SUMMARY:Accepté : Planning\\, Q1',
      start,
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n')

  it('reads a UTC start, the title and the UID', () => {
    const g = invitationGlance(reply('DTSTART:20261204T090000Z'))
    expect(g).toEqual({
      uid: 'abc-123',
      summary: 'Accepté : Planning, Q1',
      start: Date.UTC(2026, 11, 4, 9, 0)
    })
  })

  it('reads a local start in the computer’s time', () => {
    expect(invitationGlance(reply('DTSTART;TZID=Europe/Stockholm:20261204T090000')).start).toBe(
      new Date(2026, 11, 4, 9, 0).getTime()
    )
  })

  it('treats the 1601 placeholder of some Outlook replies as no date', () => {
    expect(invitationGlance(reply('DTSTART;TZID=W. Europe Standard Time:16010101T000000')).start).toBeNull()
    expect(invitationGlance(reply('DTSTART:16010101T000000Z')).start).toBeNull()
  })

  it('has no date without a start, or with one that isn’t a date', () => {
    expect(invitationGlance(reply('X-NOTHING:1')).start).toBeNull()
    expect(invitationGlance(reply('DTSTART:20261399T000000Z')).start).toBeNull()
  })
})

describe('trashesInvitation', () => {
  it('keeps the mail unless asked', () => {
    expect(trashesInvitation('off', 'ACCEPTED')).toBe(false)
  })
  it('after accepting: only a yes', () => {
    expect(trashesInvitation('accepted', 'ACCEPTED')).toBe(true)
    expect(trashesInvitation('accepted', 'TENTATIVE')).toBe(false)
    expect(trashesInvitation('accepted', 'DECLINED')).toBe(false)
  })
  it('after a yes or a maybe: not after a no', () => {
    expect(trashesInvitation('attending', 'ACCEPTED')).toBe(true)
    expect(trashesInvitation('attending', 'TENTATIVE')).toBe(true)
    expect(trashesInvitation('attending', 'DECLINED')).toBe(false)
    expect(trashesInvitation('attending', 'NEEDS-ACTION')).toBe(false)
  })
  it('after any answer: yes, maybe and no, but not taking the answer back', () => {
    expect(trashesInvitation('answered', 'ACCEPTED')).toBe(true)
    expect(trashesInvitation('answered', 'TENTATIVE')).toBe(true)
    expect(trashesInvitation('answered', 'DECLINED')).toBe(true)
    expect(trashesInvitation('answered', 'NEEDS-ACTION')).toBe(false)
  })
})

describe('conflictHref', () => {
  const cal = '/remote.php/dav/calendars/anna/personal/'
  const answer = (href: string): string =>
    `<?xml version="1.0"?><d:error xmlns:d="DAV:" xmlns:s="http://sabredav.org/ns"><s:message>Calendar object with uid already exists in this calendar collection.</s:message><cal:no-uid-conflict xmlns:cal="urn:ietf:params:xml:ns:caldav"><d:href>${href}</d:href></cal:no-uid-conflict></d:error>`

  it('is the event the calendar names, as a file of the calendar written to', () => {
    expect(conflictHref(answer(`${cal}other-name.ics`), cal)).toBe(`${cal}other-name.ics`)
    expect(conflictHref(answer(`${cal}no%20ending`), cal.slice(0, -1))).toBe(`${cal}no%20ending`)
    expect(conflictHref(answer(`${cal}a b&amp;c.ics`), cal)).toBe(`${cal}a%20b%26c.ics`)
    expect(conflictHref(answer(`${cal}100%.ics`), cal)).toBe(`${cal}100%25.ics`)
  })

  it('never leaves the calendar written to', () => {
    expect(conflictHref(answer('/remote.php/dav/calendars/other/shared/x.ics'), cal)).toBe(`${cal}x.ics`)
  })

  it('is nothing when the answer names no event', () => {
    expect(conflictHref('<d:error><s:message>Bad Request</s:message></d:error>', cal)).toBeUndefined()
    expect(conflictHref('', cal)).toBeUndefined()
  })
})
