import { t } from '@renderer/i18n'
import type { CalendarEvent } from '@renderer/lib/caldav'
import { talkTokenIn } from '@renderer/lib/caldav'
import { eventTime } from '@renderer/lib/events'
import { meetingEvent } from '@renderer/lib/invited'
import { conversationLink, meetingInfoText, type MeetingInfo } from '@renderer/lib/meeting-info'
import { invitePasswordIn, withoutPasswordLines } from '@renderer/lib/meeting-password'
import { roomTitle } from '@renderer/lib/rooms'
import { RoomType } from '@shared/talk-types'
import { useApp } from '@renderer/store/app'
import { eventsOf, useCalendar } from '@renderer/store/calendar'
import { copyText } from './actions'
import { keptPassword, useKeptPasswords } from './meeting-password'

// A meeting's link and details to copy: from a Talk conversation (with its calendar event, when
// there is one) or from a calendar event (its Talk conversation, or a Teams, Zoom, … meeting).

/** The conversation's dial-in, when it has it */
function phoneOf(accountId: string, token: string): MeetingInfo['phone'] {
  const a = useApp.getState().accounts[accountId]
  const room = a?.rooms[token]
  if (!room?.sipEnabled) return undefined
  const instructions = a?.caps?.config.call?.['sip-dialin-info']
  return {
    instructions: typeof instructions === 'string' ? instructions : undefined,
    conversationId: token,
    pin: room.sipEnabled !== 2
  }
}

/** The calendar's events, to find a conversation's meeting in */
function knownEvents(accountId: string): CalendarEvent[] {
  const c = useCalendar.getState().accounts[accountId]
  return [...eventsOf(c?.upcoming ?? null), ...eventsOf(c?.view ?? null)]
}

/** The conversation is linked from a meeting in the calendar */
export function inCalendar(accountId: string, token: string): boolean {
  return knownEvents(accountId).some((e) => e.talkToken === token)
}

/** A Talk conversation as a meeting: its calendar event nearest now gives the time and the details */
export function roomMeetingInfo(accountId: string, token: string): MeetingInfo | null {
  const a = useApp.getState().accounts[accountId]
  const room = a?.rooms[token]
  if (!a || !room) return null
  const event = meetingEvent(knownEvents(accountId), token, Date.now())
  if (event) return eventMeetingInfo(accountId, event)
  const time = eventTime(room)
  return {
    title: roomTitle(room, a.user?.displayname),
    when: time ? { start: time.start * 1000, end: time.end * 1000 } : undefined,
    link: conversationLink(a.info.serverUrl, token),
    password: room.type === RoomType.Public && !!room.hasPassword,
    conversation: { accountId, token },
    phone: phoneOf(accountId, token),
    description: room.description || undefined
  }
}

/** A calendar event as a meeting: its Talk conversation, or the Teams, Zoom, … meeting it links to */
export function eventMeetingInfo(accountId: string, event: CalendarEvent): MeetingInfo {
  const a = useApp.getState().accounts[accountId]
  const token = event.talkToken
  const room = token ? a?.rooms[token] : undefined
  const link = token && a ? conversationLink(a.info.serverUrl, token) : event.onlineMeeting?.url
  // The place, unless it is only the link to join
  const location =
    event.location &&
    event.location !== event.onlineMeeting?.url &&
    !(token && a && talkTokenIn(event.location, a.info.serverUrl) === token)
      ? event.location
      : undefined
  // The password as the invitation gives it (or not), said once next to the link
  const guestPassword = token ? invitePasswordIn(event.description) : undefined
  return {
    title: event.title,
    when: { start: event.start, end: event.end, allDay: event.allDay },
    location,
    link,
    service: token ? undefined : event.onlineMeeting?.service,
    password: room?.type === RoomType.Public && !!room.hasPassword,
    // Not one set again elsewhere since
    guestPassword:
      room?.hasPassword === false || (token && keptInfo(accountId, token)?.elsewhere)
        ? undefined
        : guestPassword,
    phone: token ? phoneOf(accountId, token) : undefined,
    description: token && event.description ? withoutPasswordLines(event.description) : event.description
  }
}

export function copyMeetingLink(info: MeetingInfo): void {
  if (info.link) void copyText(info.link, t('notices:meetings.linkCopied'))
}

/** The conversation a meeting's event links to, nearest now, when the calendar has it */
export function eventOfRoom(accountId: string, token: string): CalendarEvent | undefined {
  return meetingEvent(knownEvents(accountId), token, Date.now())
}

const keptInfo = (accountId: string, token: string) =>
  useKeptPasswords.getState().accounts[accountId]?.[token]

/** With the kept password next to the link, for a meeting without an event whose organizer chose so */
async function withKeptPassword(info: MeetingInfo): Promise<MeetingInfo> {
  const c = info.conversation
  if (!c || !info.password || info.guestPassword) return info
  if (!useKeptPasswords.getState().accounts[c.accountId]?.[c.token]?.invite) return info
  const guestPassword = await keptPassword(c.accountId, c.token)
  return guestPassword ? { ...info, guestPassword } : info
}

export function copyMeetingInfo(info: MeetingInfo): void {
  void withKeptPassword(info).then((i) => copyText(meetingInfoText(i), t('notices:meetings.detailsCopied')))
}
