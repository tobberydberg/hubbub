import type { Participant } from '@shared/talk-types'
import type { Answer, CalendarEvent, EventPerson } from './caldav'
import { t } from '@renderer/i18n'
import { fold } from './people'

// Who was invited to a call but isn't in it: the conversation's members, and the people the meeting's
// calendar event invites (who may not be members, such as guests by email), each once.

export interface InvitedPerson {
  key: string
  name: string
  /** The Nextcloud user, for the picture */
  userId?: string
  /** A member of the conversation, who can be rung */
  attendeeId?: number
  /** Invited by email (to the conversation or the event) */
  email?: string
  /** Their answer to the calendar invitation */
  answer?: Answer
  organizer?: boolean
}

/** People in a conversation who can be invited to its calls: users, guests by email, federated users */
const PEOPLE = ['users', 'emails', 'federated_users']

/** The event behind a call: one linking to the conversation, the one going on now or else the nearest */
export function meetingEvent(events: CalendarEvent[], token: string, now: number): CalendarEvent | undefined {
  const linked = events.filter((e) => e.talkToken === token && !e.allDay)
  const distance = (e: CalendarEvent): number =>
    e.start <= now && now < e.end ? 0 : Math.min(Math.abs(e.start - now), Math.abs(e.end - now))
  return linked.sort((a, b) => distance(a) - distance(b))[0]
}

export function invitedNotHere(opts: {
  members: Participant[]
  event?: CalendarEvent
  /** Users in the call now */
  inCall: Set<string>
  selfId: string
  /** The Nextcloud user with an email address */
  userByEmail: (email: string) => string | undefined
}): InvitedPerson[] {
  const { members, event, inCall, selfId, userByEmail } = opts
  const here = (m: Participant): boolean => !!(m.inCall & 1) || inCall.has(m.actorId)
  const people = members.filter((m) => PEOPLE.includes(m.actorType) && m.actorId !== selfId)
  const out = new Map<string, InvitedPerson>()
  for (const m of people) {
    if (here(m)) continue
    out.set(`m:${m.attendeeId}`, {
      key: `m:${m.attendeeId}`,
      name: m.displayName || m.invitedActorId || m.actorId,
      userId: m.actorType === 'users' ? m.actorId : undefined,
      attendeeId: m.attendeeId,
      email: m.actorType === 'emails' ? m.invitedActorId : undefined
    })
  }

  const invitees: (EventPerson & { organizer?: boolean })[] = [
    ...(event?.organizer ? [{ ...event.organizer, organizer: true }] : []),
    ...(event?.attendees ?? [])
  ]
  for (const p of invitees) {
    if (p.isMe || p.resource) continue
    const email = p.email?.toLowerCase()
    const userId = email ? userByEmail(email) : undefined
    if (userId === selfId) continue
    const member =
      people.find((m) => m.actorType === 'users' && !!userId && m.actorId === userId) ??
      people.find((m) => m.actorType === 'emails' && !!email && m.invitedActorId?.toLowerCase() === email) ??
      people.find((m) => !!p.name && fold(m.displayName) === fold(p.name))
    if (member) {
      const known = out.get(`m:${member.attendeeId}`)
      // In the call, or already listed: the answer goes with them
      if (known) {
        known.answer ??= p.organizer ? undefined : p.answer
        known.organizer ||= !!p.organizer
        // Talk names a guest by email after the address; the invitation may know their name
        if (
          known.email &&
          known.name.toLowerCase() === known.email.toLowerCase() &&
          p.name &&
          !p.name.includes('@')
        )
          known.name = p.name
      }
      continue
    }
    if (userId && inCall.has(userId)) continue
    const key = `e:${email ?? fold(p.name)}`
    if (out.has(key)) continue
    out.set(key, {
      key,
      name: p.name || p.email || '',
      userId,
      email: p.email,
      answer: p.organizer ? undefined : p.answer,
      organizer: p.organizer
    })
  }

  // Coming first, then not answered, then maybe, then those who said no
  const rank = (p: InvitedPerson): number =>
    p.organizer || p.answer === 'ACCEPTED'
      ? 0
      : p.answer === 'TENTATIVE'
        ? 2
        : p.answer === 'DECLINED'
          ? 3
          : 1
  return [...out.values()].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
}

export function answerLabel(p: InvitedPerson): string | undefined {
  if (p.organizer) return t('calendar:answer.organizer')
  switch (p.answer) {
    case 'ACCEPTED':
      return t('calendar:answer.accepted')
    case 'TENTATIVE':
      return t('calendar:answer.maybe')
    case 'DECLINED':
      return t('calendar:answer.declined')
    case 'NEEDS-ACTION':
      return t('calendar:answer.noAnswer')
    default:
      return p.email ? t('calendar:answer.invitedByEmail') : undefined
  }
}
