import { describe, expect, it } from 'vitest'
import type { Participant } from '@shared/talk-types'
import type { CalendarEvent } from './caldav'
import { answerLabel, invitedNotHere, meetingEvent } from './invited'

const member = (
  attendeeId: number,
  actorType: string,
  actorId: string,
  displayName: string,
  inCall = 0,
  invitedActorId?: string
): Participant =>
  ({ attendeeId, actorType, actorId, displayName, participantType: 3, inCall, invitedActorId }) as Participant

const event = (over: Partial<CalendarEvent>): CalendarEvent =>
  ({
    id: 'e',
    href: '',
    calendarHref: '',
    uid: 'u',
    title: 'Sync',
    start: 0,
    end: 0,
    allDay: false,
    attendees: [],
    reminders: [],
    ...over
  }) as CalendarEvent

describe('invited people', () => {
  const emails: Record<string, string> = {
    'bob@example.test': 'bob',
    'carol@example.test': 'carol',
    'me@example.test': 'alice'
  }
  const userByEmail = (e: string): string | undefined => emails[e]

  it('lists members and invitees who are not in the call, each once, with their answer', () => {
    const list = invitedNotHere({
      members: [
        member(1, 'users', 'alice', 'Alice', 1),
        member(2, 'users', 'bob', 'Bob'),
        member(3, 'users', 'carol', 'Carol', 1),
        member(4, 'emails', 'x1', 'guest@example.com', 0, 'guest@example.com'),
        member(5, 'groups', 'sales', 'Sales'),
        member(6, 'users', 'dave', 'Dave')
      ],
      event: event({
        organizer: { name: 'Alice', email: 'me@example.test', isMe: true },
        attendees: [
          { name: 'Bob', email: 'bob@example.test', answer: 'DECLINED', isMe: false },
          { name: 'Carol', email: 'carol@example.test', answer: 'ACCEPTED', isMe: false },
          { name: 'Gus Guest', email: 'Guest@example.com', answer: 'ACCEPTED', isMe: false },
          { name: 'Erin Outside', email: 'erin@partner.example', answer: 'NEEDS-ACTION', isMe: false },
          { name: 'Room 1', email: 'room1@example.test', isMe: false, resource: true }
        ]
      }),
      inCall: new Set(['alice']),
      selfId: 'alice',
      userByEmail
    })
    expect(list.map((p) => [p.name, p.attendeeId, answerLabel(p)])).toEqual([
      ['Gus Guest', 4, 'Accepted'],
      ['Dave', 6, undefined],
      ['Erin Outside', undefined, 'No answer yet'],
      ['Bob', 2, 'Declined']
    ])
  })

  it('leaves out an invitee who is in the call as someone the conversation does not list', () => {
    const list = invitedNotHere({
      members: [],
      event: event({
        organizer: { name: 'Carol', email: 'carol@example.test', isMe: false },
        attendees: [{ name: 'Bob', email: 'bob@example.test', isMe: false }]
      }),
      inCall: new Set(['bob']),
      selfId: 'alice',
      userByEmail
    })
    expect(list.map((p) => [p.name, p.userId, answerLabel(p)])).toEqual([['Carol', 'carol', 'Organizer']])
  })

  it('finds the event going on now, else the nearest', () => {
    const h = 3_600_000
    const events = [
      event({ id: 'other', talkToken: 'zzz', start: 0, end: 2 * h }),
      event({ id: 'later', talkToken: 'abc', start: 5 * h, end: 6 * h }),
      event({ id: 'now', talkToken: 'abc', start: 0, end: 2 * h }),
      event({ id: 'allday', talkToken: 'abc', start: 0, end: 24 * h, allDay: true })
    ]
    expect(meetingEvent(events, 'abc', h)?.id).toBe('now')
    expect(meetingEvent(events, 'abc', 4 * h)?.id).toBe('later')
    expect(meetingEvent(events, 'none', h)).toBeUndefined()
  })
})
