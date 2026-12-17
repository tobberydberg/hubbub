import { describe, expect, it } from 'vitest'
import {
  graphCalendar,
  graphContact,
  graphContactBody,
  graphEvent,
  graphEventBody,
  graphFlagPatch,
  graphFolders,
  graphMailQuery,
  graphMessage,
  graphRecurrence,
  graphTime,
  hubbubCopyMarks,
  isHubbubCopy,
  msBusyEvents,
  msCalendarHref,
  msEventPath,
  occurrenceIdOf,
  parseMsHref,
  shiftedRecurrence,
  toGraphTime,
  type GraphEvent
} from './graph-map'
import { draftOf } from './contacts'
import { wantedBlocks } from './busy'
import type { RepeatRule } from './repeat'

describe('paths', () => {
  it('reads back the account, calendar and event', () => {
    const cal = msCalendarHref('acc1', 'AAMkAD-x_y=')
    expect(parseMsHref(cal)).toEqual({ ms: 'acc1', id: 'AAMkAD-x_y=' })
    expect(parseMsHref(`${cal}|ev1`)).toEqual({ ms: 'acc1', id: 'AAMkAD-x_y=', event: 'ev1' })
    expect(parseMsHref('/remote.php/dav/calendars/x/')).toBeNull()
  })
})

describe('graphMessage', () => {
  it('maps a message for the list', () => {
    const m = graphMessage(
      {
        id: 'm1',
        subject: 'Hello',
        from: { emailAddress: { name: 'Ann', address: 'ann@example.com' } },
        toRecipients: [{ emailAddress: { name: 'me@example.com', address: 'me@example.com' } }],
        receivedDateTime: '2026-12-01T10:00:00Z',
        isRead: false,
        flag: { flagStatus: 'flagged' },
        hasAttachments: true,
        bodyPreview: '  Hi\r\n there ',
        internetMessageId: '<a@b>',
        conversationId: 'c1',
        parentFolderId: 'f1',
        categories: ['Red'],
        importance: 'high'
      },
      'ms:acc'
    )
    expect(m).toMatchObject({
      id: 'm1',
      folder: 'f1',
      account: 'ms:acc',
      messageId: '<a@b>',
      threadRoot: 'c1',
      from: [{ name: 'Ann', email: 'ann@example.com' }],
      to: [{ email: 'me@example.com' }],
      date: Date.UTC(2026, 11, 1, 10),
      seen: false,
      flagged: true,
      hasAttachments: true,
      preview: 'Hi there',
      labels: ['Red'],
      important: true
    })
  })

  it('uses the sender without a from', () => {
    expect(graphMessage({ id: 'x', sender: { emailAddress: { address: 's@x.org' } } }, 'a').from).toEqual([
      { email: 's@x.org' }
    ])
  })
})

describe('graphFolders', () => {
  it('builds paths and roles, with the role folders first', () => {
    const list = graphFolders(
      [
        { id: 'p', displayName: 'Projects', parentFolderId: 'i', unreadItemCount: 2 },
        { id: 'i', displayName: 'Inbox', parentFolderId: 'root', unreadItemCount: 5 },
        { id: 's', displayName: 'Sent Items', parentFolderId: 'root' },
        { id: 'h', displayName: 'Hidden', isHidden: true }
      ],
      new Map([
        ['i', 'inbox'],
        ['s', 'sent']
      ]),
      'acc'
    )
    expect(list.map((f) => [f.path, f.role, f.unread])).toEqual([
      ['Inbox', 'inbox', 5],
      ['Sent Items', 'sent', 0],
      ['Inbox/Projects', undefined, 2]
    ])
  })
})

describe('graphMailQuery', () => {
  it('searches words and fields with KQL', () => {
    const q = graphMailQuery({ text: ['budget'], from: 'ann', hasAttachment: true, unread: true })
    expect(q.search).toBe('"budget from:ann hasattachments:true"')
    expect(graphMailQuery({ text: [], subject: 'q4 plan' }).search).toBe('"subject:\\"q4 plan\\""')
    expect(q.filter).toBeUndefined()
    // Unread is checked on each result
    expect(q.keep({ seen: true } as never)).toBe(false)
  })

  it('filters on read and starred alone, newest first', () => {
    const q = graphMailQuery({ text: [], unread: true, starred: true })
    expect(q.search).toBeUndefined()
    expect(q.filter).toBe(
      "receivedDateTime ge 1900-01-01T00:00:00Z and isRead eq false and flag/flagStatus eq 'flagged'"
    )
  })
})

describe('graphFlagPatch', () => {
  it('maps read and starred, and nothing else', () => {
    expect(graphFlagPatch({ seen: true, flagged: false })).toEqual({
      isRead: true,
      flag: { flagStatus: 'notFlagged' }
    })
    expect(graphFlagPatch({ answered: false, junk: true })).toBeNull()
  })

  it('keeps replied and forwarded as Outlook does', () => {
    expect(graphFlagPatch({ answered: true })).toEqual({
      singleValueExtendedProperties: [
        { id: 'Integer 0x1081', value: '102' },
        { id: 'Integer 0x1080', value: '261' }
      ]
    })
    expect(graphFlagPatch({ forwarded: true })?.singleValueExtendedProperties).toEqual([
      { id: 'Integer 0x1081', value: '104' },
      { id: 'Integer 0x1080', value: '262' }
    ])
  })
})

describe('replied and forwarded from Graph', () => {
  const verb = (value?: string) =>
    graphMessage(
      { id: 'm', ...(value ? { singleValueExtendedProperties: [{ id: 'Integer 0x1081', value }] } : {}) },
      'a'
    )
  it('reads what was last done with a message', () => {
    expect([verb('102').answered, verb('102').forwarded]).toEqual([true, false])
    expect(verb('103').answered).toBe(true)
    expect([verb('104').answered, verb('104').forwarded]).toEqual([false, true])
    expect([verb().answered, verb().forwarded]).toEqual([false, false])
    expect(verb('0').answered).toBe(false)
  })
})

describe('events', () => {
  const cal = msCalendarHref('acc', 'cal1')
  const base: GraphEvent = {
    id: 'occ1',
    iCalUId: 'uid1',
    subject: 'Budget review',
    start: { dateTime: '2026-12-04T13:00:00.0000000', timeZone: 'UTC' },
    end: { dateTime: '2026-12-04T14:00:00.0000000', timeZone: 'UTC' },
    isOrganizer: false,
    organizer: { emailAddress: { name: 'Ann', address: 'ann@example.com' } },
    attendees: [
      { emailAddress: { address: 'me@example.com' }, type: 'required', status: { response: 'none' } },
      {
        emailAddress: { address: 'room@example.com', name: 'Room' },
        type: 'resource',
        status: { response: 'accepted' }
      }
    ],
    responseStatus: { response: 'notResponded' },
    isReminderOn: true,
    reminderMinutesBeforeStart: 10,
    type: 'occurrence',
    seriesMasterId: 'series1',
    originalStart: '2026-12-04T13:00:00Z',
    onlineMeeting: { joinUrl: 'https://teams.microsoft.com/l/meetup-join/x' }
  }

  it('maps an invitation occurrence', () => {
    const e = graphEvent(base, cal, ['ME@example.com'])
    expect(e).toMatchObject({
      href: `${cal}|series1`,
      id: `${cal}|series1#occ1`,
      calendarHref: cal,
      uid: 'uid1',
      recurrenceId: '2026-12-04T13:00:00Z',
      start: Date.UTC(2026, 11, 4, 13),
      end: Date.UTC(2026, 11, 4, 14),
      allDay: false,
      myAnswer: 'NEEDS-ACTION',
      reminders: [10],
      onlineMeeting: { service: 'Microsoft Teams' }
    })
    expect(e.attendees[0]).toMatchObject({ isMe: true, answer: 'NEEDS-ACTION' })
    expect(e.attendees[1]).toMatchObject({ resource: true, answer: 'ACCEPTED' })
    expect(occurrenceIdOf(e)).toBe('occ1')
  })

  it('notes when the organizer asks for no answers', () => {
    expect(graphEvent({ ...base, responseRequested: false }, cal, []).noReplies).toBe(true)
    expect(graphEvent({ ...base, responseRequested: true }, cal, []).noReplies).toBeUndefined()
    expect(graphEvent(base, cal, []).noReplies).toBeUndefined()
    // Your own meeting: there's nobody to answer
    expect(
      graphEvent({ ...base, isOrganizer: true, responseRequested: false }, cal, []).noReplies
    ).toBeUndefined()
  })

  describe('where Graph has it', () => {
    const at = (e: GraphEvent): string => `/me/calendars/cal1/events/${e.id}`
    const single = graphEvent({ ...base, id: 'one', type: 'singleInstance', seriesMasterId: null }, cal, [])
    const occurrence = graphEvent(base, cal, [])
    const exception = graphEvent({ ...base, id: 'exc1', type: 'exception' }, cal, [])

    it('a single event: by its id, in its own calendar', () => {
      expect(msEventPath(single, false)).toEqual({
        ms: 'acc',
        calendarId: 'cal1',
        eventId: 'one',
        path: '/me/calendars/cal1/events/one'
      })
      // It has no series: the same
      expect(msEventPath(single, true).path).toBe('/me/calendars/cal1/events/one')
    })

    it('one occurrence, or one changed on its own: by the occurrence’s id', () => {
      expect(msEventPath(occurrence, false).path).toBe(at(base))
      expect(msEventPath(exception, false).path).toBe('/me/calendars/cal1/events/exc1')
    })

    it('the series: by its seriesMaster’s id, from any occurrence', () => {
      expect(msEventPath(occurrence, true)).toMatchObject({
        eventId: 'series1',
        path: '/me/calendars/cal1/events/series1'
      })
      expect(msEventPath(exception, true).path).toBe('/me/calendars/cal1/events/series1')
    })

    it('with ids made safe for the path', () => {
      const odd = graphEvent(
        { ...base, id: 'AAMk+a/b=', seriesMasterId: 'AAMk+s/m=' },
        msCalendarHref('acc', 'AQMk/c='),
        []
      )
      expect(msEventPath(odd, false).path).toBe('/me/calendars/AQMk%2Fc%3D/events/AAMk%2Ba%2Fb%3D')
      expect(msEventPath(odd, true).path).toBe('/me/calendars/AQMk%2Fc%3D/events/AAMk%2Bs%2Fm%3D')
    })

    it('is nowhere for an event that isn’t Microsoft’s', () => {
      expect(() => msEventPath({ ...single, href: '/remote.php/dav/calendars/a/b/c.ics' }, false)).toThrow()
    })
  })

  it('keeps all-day events at local midnight', () => {
    expect(graphTime({ dateTime: '2026-12-24T00:00:00.0000000', timeZone: 'UTC' }, true)).toBe(
      new Date(2026, 11, 24).getTime()
    )
    expect(toGraphTime(new Date(2026, 11, 24).getTime(), true).dateTime).toBe('2026-12-24T00:00:00')
    expect(toGraphTime(Date.UTC(2026, 11, 24, 8, 30), false)).toEqual({
      dateTime: '2026-12-24T08:30:00',
      timeZone: 'UTC'
    })
  })

  it('says cancelled and free', () => {
    const e = graphEvent({ ...base, isCancelled: true, showAs: 'free', isOrganizer: true }, cal, [])
    expect(e.status).toBe('CANCELLED')
    expect(e.free).toBe(true)
    expect(e.myAnswer).toBeUndefined()
  })

  it('writes the dialog as Graph takes it', () => {
    const start = Date.UTC(2026, 11, 10, 9)
    const body = graphEventBody(
      {
        title: 'Plan',
        start,
        end: start + 3_600_000,
        allDay: false,
        location: 'Room 1',
        description: 'Notes',
        reminder: 15,
        repeat: null,
        attendees: [{ name: 'Ann', email: 'ann@example.com' }]
      },
      false
    )
    expect(body).toMatchObject({
      subject: 'Plan',
      start: { dateTime: '2026-12-10T09:00:00', timeZone: 'UTC' },
      isReminderOn: true,
      reminderMinutesBeforeStart: 15,
      attendees: [{ emailAddress: { address: 'ann@example.com' }, type: 'required' }],
      recurrence: null
    })
  })

  it('reads and writes Outlook’s Private as busy only', () => {
    expect(graphEvent({ ...base, sensitivity: 'private' }, cal, []).privacy).toBe('busy')
    expect(graphEvent({ ...base, sensitivity: 'normal' }, cal, []).privacy).toBeUndefined()
    const d = {
      title: 'Plan',
      start: 0,
      end: 3_600_000,
      allDay: false,
      location: '',
      description: '',
      reminder: null,
      repeat: null,
      attendees: []
    }
    expect(graphEventBody({ ...d, privacy: 'busy' }, true).sensitivity).toBe('private')
    expect(graphEventBody({ ...d, privacy: 'hidden' }, true).sensitivity).toBe('private')
    expect(graphEventBody({ ...d, privacy: 'public' }, false).sensitivity).toBe('normal')
    // Unchanged: left as Outlook has it
    expect(graphEventBody(d, false)).not.toHaveProperty('sensitivity')
  })

  it('reads and writes the place’s position on the map', () => {
    const at = { displayName: 'Kungsgatan 12', coordinates: { latitude: 57.7, longitude: 11.9 } }
    expect(graphEvent({ ...base, location: at }, cal, []).geo).toEqual({ lat: 57.7, lon: 11.9 })
    expect(
      graphEvent({ ...base, location: { displayName: 'x', coordinates: {} } }, cal, []).geo
    ).toBeUndefined()
    const d = {
      title: 'Plan',
      start: 0,
      end: 1,
      allDay: false,
      location: 'Kungsgatan 12',
      description: '',
      reminder: null,
      repeat: null,
      attendees: []
    }
    expect(graphEventBody({ ...d, geo: { lat: 57.7, lon: 11.9 } }, true).location).toEqual({
      displayName: 'Kungsgatan 12',
      coordinates: { latitude: 57.7, longitude: 11.9 }
    })
    expect(graphEventBody(d, true).location).toEqual({ displayName: 'Kungsgatan 12' })
  })

  it('maps repeat rules', () => {
    const rule: RepeatRule = {
      freq: 'MONTHLY',
      interval: 2,
      byDay: [],
      monthMode: 'weekday',
      byMonthDay: [],
      setPos: -1,
      weekday: 'FR',
      byMonth: [],
      end: 'count',
      count: 5,
      until: null
    }
    const start = new Date(2026, 11, 25, 9).getTime()
    expect(graphRecurrence(rule, start)).toEqual({
      pattern: { type: 'relativeMonthly', interval: 2, daysOfWeek: ['friday'], index: 'last' },
      range: { type: 'numbered', startDate: '2026-12-25', numberOfOccurrences: 5 }
    })
    expect(
      graphRecurrence({ ...rule, freq: 'WEEKLY', byDay: ['MO', 'WE'], end: 'never' }, start).pattern
    ).toEqual({
      type: 'weekly',
      interval: 2,
      daysOfWeek: ['monday', 'wednesday']
    })
  })

  it('maps a calendar', () => {
    expect(
      graphCalendar({ id: 'c', name: 'Work', color: 'lightGreen', canEdit: false }, 'acc', 'Me', 3)
    ).toMatchObject({
      href: 'ms:acc|c',
      name: 'Work',
      color: '#5db85c',
      writable: false,
      source: { id: 'acc' }
    })
  })

  it('knows a calendar of another owner as shared with the user', () => {
    const cal = (address?: string) =>
      graphCalendar(
        { id: 'c', name: 'Boss', owner: { name: 'Anna Berg', address } },
        'acc',
        'Me',
        0,
        'Me@Example.com'
      )
    expect(cal('anna@example.com').sharedBy).toBe('Anna Berg')
    expect(cal('me@example.com').sharedBy).toBeUndefined()
    expect(cal(undefined).sharedBy).toBeUndefined()
  })
})

describe('contacts', () => {
  it('maps a contact', () => {
    const c = graphContact(
      {
        id: 'c1',
        givenName: 'Ann',
        surname: 'Example',
        emailAddresses: [{ address: 'ann@example.com' }, { address: '' }],
        mobilePhone: '+1 555',
        businessPhones: ['+1 556'],
        companyName: 'Fabrikam',
        businessAddress: { street: 'Main 1', city: 'Town', postalCode: '123' },
        birthday: '1990-05-17T00:00:00Z',
        categories: ['Friends'],
        changeKey: 'k'
      },
      'acc'
    )!
    expect(c).toMatchObject({
      uid: 'c1',
      name: 'Ann Example',
      emails: [{ value: 'ann@example.com' }],
      phones: [
        { value: '+1 555', type: 'cell' },
        { value: '+1 556', type: 'work' }
      ],
      organization: 'Fabrikam',
      address: 'Main 1, 123 Town',
      book: 'ms:acc',
      href: 'ms:acc|c1',
      etag: 'k',
      birthday: '1990-05-17',
      groups: ['Friends']
    })
  })

  it('leaves out a contact with nothing to call it', () => {
    expect(graphContact({ id: 'x' }, 'acc')).toBeNull()
  })

  it('writes the form back, round trip', () => {
    const c = graphContact(
      {
        id: 'c1',
        givenName: 'Ann',
        surname: 'Example',
        emailAddresses: [{ address: 'ann@example.com' }],
        mobilePhone: '+1 555',
        homePhones: ['+1 557'],
        jobTitle: 'Planner'
      },
      'acc'
    )!
    const body = graphContactBody(draftOf(c))
    expect(body).toMatchObject({
      givenName: 'Ann',
      surname: 'Example',
      displayName: 'Ann Example',
      jobTitle: 'Planner',
      emailAddresses: [{ address: 'ann@example.com' }],
      mobilePhone: '+1 555',
      homePhones: ['+1 557'],
      birthday: null
    })
  })
})

describe('busy time from a Microsoft calendar', () => {
  const href = msCalendarHref('ms1', 'cal1')
  const ev = (over: Partial<GraphEvent>): GraphEvent => ({
    id: over.id ?? 'e',
    iCalUId: `uid-${over.id ?? 'e'}`,
    subject: 'Board meeting',
    start: { dateTime: '2026-12-14T09:00:00.0000000', timeZone: 'UTC' },
    end: { dateTime: '2026-12-14T10:00:00.0000000', timeZone: 'UTC' },
    showAs: 'busy',
    ...over
  })

  it('tells Hubbub’s own copies by their mark, their transactionId or their UID', () => {
    const marks = hubbubCopyMarks('hubbub-busy-abc-123')
    expect(isHubbubCopy(ev(marks))).toBe(true)
    // Graph may give the property's id in another case
    expect(
      isHubbubCopy(
        ev({
          singleValueExtendedProperties: [
            { id: marks.singleValueExtendedProperties[0].id.toUpperCase(), value: 'x' }
          ]
        })
      )
    ).toBe(true)
    expect(isHubbubCopy(ev({ transactionId: 'hubbub-busy-abc-123' }))).toBe(true)
    expect(isHubbubCopy(ev({ iCalUId: 'hubbub-busy-abc-123' }))).toBe(true)
    expect(isHubbubCopy(ev({}))).toBe(false)
    expect(isHubbubCopy(ev({ transactionId: 'outlook-123', singleValueExtendedProperties: [] }))).toBe(false)
    expect(
      isHubbubCopy(
        ev({
          singleValueExtendedProperties: [{ id: 'String {00000000-0000-0000-0000-000000000000} Name Other' }]
        })
      )
    ).toBe(false)
  })

  it('blocks busy, tentative and away; not free, working elsewhere, cancelled, declined or Hubbub’s own', () => {
    const events = msBusyEvents(
      [
        ev({ id: 'busy' }),
        ev({ id: 'tentative', showAs: 'tentative' }),
        ev({ id: 'oof', showAs: 'oof' }),
        ev({ id: 'unknown', showAs: 'unknown' }),
        ev({ id: 'free', showAs: 'free' }),
        ev({ id: 'elsewhere', showAs: 'workingElsewhere' }),
        ev({ id: 'cancelled', isCancelled: true }),
        ev({
          id: 'declined',
          isOrganizer: false,
          organizer: { emailAddress: { address: 'carol@example.test' } },
          responseStatus: { response: 'declined' }
        }),
        ev({ id: 'copy', ...hubbubCopyMarks('hubbub-busy-x-1') })
      ],
      href
    )
    expect(events.map((e) => e.calendarHref)).toEqual(Array(8).fill(href))
    const blocks = wantedBlocks('ms_ms1_0123456789', events, false)
    expect(blocks).toHaveLength(4)
    expect(blocks[0]).toMatchObject({
      start: Date.parse('2026-12-14T09:00:00Z'),
      end: Date.parse('2026-12-14T10:00:00Z'),
      allDay: false
    })
  })

  it('gives each occurrence of a series its own copy, the same every time', () => {
    const occurrence = (id: string, day: string): GraphEvent =>
      ev({
        id,
        iCalUId: 'series-uid',
        type: 'occurrence',
        seriesMasterId: 'master',
        originalStart: `2026-12-${day}T09:00:00Z`,
        start: { dateTime: `2026-12-${day}T09:00:00`, timeZone: 'UTC' },
        end: { dateTime: `2026-12-${day}T09:30:00`, timeZone: 'UTC' }
      })
    const once = wantedBlocks(
      'src',
      msBusyEvents([occurrence('o1', '14'), occurrence('o2', '15')], href),
      false
    )
    const again = wantedBlocks('src', msBusyEvents([occurrence('o2', '15')], href), false)
    expect(new Set(once.map((b) => b.uid)).size).toBe(2)
    expect(once[1].uid).toBe(again[0].uid)
  })
})

describe('shiftedRecurrence', () => {
  const weekly = {
    pattern: { type: 'weekly' as const, interval: 1, daysOfWeek: ['monday', 'thursday'] },
    range: { type: 'endDate' as const, startDate: '2026-12-14', endDate: '2027-03-01' }
  }
  it('moves the weekdays and the first and last day along', () => {
    expect(shiftedRecurrence(weekly, '2026-12-14', '2026-12-16')).toEqual({
      pattern: { type: 'weekly', interval: 1, daysOfWeek: ['wednesday', 'saturday'] },
      range: { type: 'endDate', startDate: '2026-12-16', endDate: '2027-03-03' }
    })
  })
  it('goes round the week backwards', () => {
    expect(shiftedRecurrence(weekly, '2026-12-14', '2026-12-13').pattern.daysOfWeek).toEqual([
      'sunday',
      'wednesday'
    ])
  })
  it('moves a day of the month round the end of the month, and a month round the year', () => {
    const yearly = {
      pattern: { type: 'absoluteYearly' as const, interval: 1, dayOfMonth: 31, month: 12 },
      range: { type: 'noEnd' as const, startDate: '2026-12-31' }
    }
    expect(shiftedRecurrence(yearly, '2026-12-31', '2027-01-01')).toEqual({
      pattern: { type: 'absoluteYearly', interval: 1, dayOfMonth: 1, month: 1 },
      range: { type: 'noEnd', startDate: '2027-01-01' }
    })
  })
})
