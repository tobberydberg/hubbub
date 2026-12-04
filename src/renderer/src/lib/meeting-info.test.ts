import { describe, expect, it } from 'vitest'
import { formatDate, formatEventTime } from './calendar-time'
import { conversationLink, meetingInfoText } from './meeting-info'

const at = (h: number, m = 0): number => new Date(2026, 11, 1, h, m).getTime()

describe('meetingInfoText', () => {
  it('lists what, when, where, the link and how to dial in, without anyone’s PIN', () => {
    const text = meetingInfoText({
      title: 'Planning',
      when: { start: at(11), end: at(12) },
      location: 'Room 4',
      link: conversationLink('https://cloud.example.com/', 'abc123'),
      password: true,
      phone: { instructions: 'Call +46 8 123 456', conversationId: 'abc123', pin: true },
      description: 'Agenda: next quarter'
    })
    expect(text).toBe(
      [
        'Planning',
        // In the system's language, as the calendar shows it
        `${formatDate(at(11), { weekday: 'long' })}, ${formatEventTime({ start: at(11), end: at(12), allDay: false })}`,
        'Where: Room 4',
        '',
        'Join the meeting: https://cloud.example.com/index.php/call/abc123',
        'Guests need the password from the organizer.',
        '',
        'Join by phone',
        'Call +46 8 123 456',
        'Conversation ID: abc123',
        'Then enter your own PIN, from the conversation’s details in Talk.',
        '',
        'Agenda: next quarter'
      ].join('\n')
    )
  })

  it('names the service of a meeting elsewhere and leaves out what isn’t there', () => {
    const text = meetingInfoText({
      title: 'Vendor sync',
      link: 'https://teams.microsoft.com/l/meetup-join/x',
      service: 'Microsoft Teams',
      location: 'https://teams.microsoft.com/l/meetup-join/x'
    })
    expect(text).toBe(
      'Vendor sync\n\nJoin the Microsoft Teams meeting: https://teams.microsoft.com/l/meetup-join/x'
    )
  })

  it('gives the password next to the link when the organizer chose to', () => {
    const text = meetingInfoText({
      title: 'Planning',
      link: conversationLink('https://cloud.example.com', 'abc123'),
      password: true,
      guestPassword: 'Xy-7pq-Rt'
    })
    expect(text).toBe(
      'Planning\n\nJoin the meeting: https://cloud.example.com/index.php/call/abc123\nPassword for guests: Xy-7pq-Rt'
    )
  })

  it('needs no PIN when the conversation lets anyone dial in', () => {
    const text = meetingInfoText({ title: 'Open call', phone: { conversationId: 'abc123', pin: false } })
    expect(text).toBe('Open call\n\nJoin by phone\nConversation ID: abc123')
  })
})
