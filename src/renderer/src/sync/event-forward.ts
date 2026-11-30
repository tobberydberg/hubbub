import { talk, type MailAccount } from '@renderer/api/talk'
import type { CalendarEvent } from '@renderer/lib/caldav'
import { formatDate, formatEventTime } from '@renderer/lib/calendar-time'
import { forwardIcs, type Invitee } from '@renderer/lib/ical-edit'
import { allowed, calendarAccess, mayAnswer } from './calendar-access'
import { inviteMore } from './calendar-edit'
import { eventRights } from './event-actions'

// Forwarding an invitation, as in Outlook. Your own meeting: the people are added to it, and
// Nextcloud sends them the invitation (people on this server get it in their calendar). Someone
// else's, when its organizer allows forwarding: the invitation goes to them by mail from your
// Nextcloud Mail, and their answers go to the organizer, whose calendar then adds them.

/** 'invite' adds them to your own meeting; 'mail' mails them someone else's invitation */
export type ForwardMode = 'invite' | 'mail'

export function forwardMode(accountId: string, event: CalendarEvent): ForwardMode | null {
  const { organizer } = event
  if (!organizer) return null
  if (organizer.isMe) return eventRights(accountId, event).edit ? 'invite' : null
  if (event.noForward || !organizer.email || !event.myAnswer) return null
  return mayAnswer(calendarAccess(accountId)) ? 'mail' : null
}

/** The Mail account to forward from: the one you're invited at, else your first */
export function forwardingAccount(accounts: MailAccount[], event: CalendarEvent): MailAccount | undefined {
  const mine = new Set(event.attendees.filter((a) => a.isMe && a.email).map((a) => a.email!.toLowerCase()))
  const own = accounts.filter((a) => !a.isDelegated)
  return (
    own.find(
      (a) => mine.has(a.emailAddress.toLowerCase()) || a.aliases?.some((x) => mine.has(x.alias.toLowerCase()))
    ) ??
    own[0] ??
    accounts[0]
  )
}

/** The mail's text: your note, then what, when, where and who invites */
export function forwardText(event: CalendarEvent, note: string): string {
  const organizer = event.organizer
  const lines = [
    note.trim(),
    note.trim() ? '' : null,
    '---------- Forwarded invitation ----------',
    event.title,
    `When: ${formatDate(event.start, { weekday: 'long' })}${event.allDay ? '' : `, ${formatEventTime(event)}`}${event.recurrenceId ? ' (repeats)' : ''}`,
    event.location ? `Where: ${event.location}` : null,
    event.onlineMeeting && event.onlineMeeting.url !== event.location
      ? `${event.onlineMeeting.service}: ${event.onlineMeeting.url}`
      : null,
    organizer
      ? `Organizer: ${organizer.name && organizer.name !== organizer.email ? `${organizer.name} <${organizer.email}>` : organizer.email}`
      : null,
    event.description ? `\n${event.description}` : null
  ]
  return lines.filter((l) => l !== null).join('\n')
}

/** Why Nextcloud Mail didn't send a mail, by its status for the mail */
const SEND_FAILURES: Record<number, string> = {
  1: 'Your Nextcloud Mail account has no Sent folder chosen; choose one in Mail’s account settings',
  8: 'There are too many people to send to at once',
  9: 'Nextcloud Mail sends no more mail for now (its limit); try again later',
  10: 'The mail server didn’t take the mail',
  11: 'The mail was sent, but couldn’t be kept in your Sent folder'
}

const who = (people: Invitee[]): string =>
  people.length === 1 ? people[0].name || people[0].email : `${people.length} people`

/**
 * Forwards the invitation to people, as the mode says; resolves with what to tell the user, and
 * throws with what went wrong.
 */
export async function forwardInvitation(
  accountId: string,
  event: CalendarEvent,
  to: Invitee[],
  opts: { mode: ForwardMode; note?: string; mailAccountId?: number }
): Promise<string> {
  if (!to.length) throw new Error('Nobody to forward it to')
  if (opts.mode === 'invite') {
    await inviteMore(accountId, event, to)
    return `${who(to)} ${to.length === 1 ? 'is' : 'are'} invited; Nextcloud sends the invitation`
  }

  if (!allowed(accountId, 'answer')) throw new Error('Hubbub may not send invitations for you')
  if (opts.mailAccountId === undefined) throw new Error('You have no account in Nextcloud Mail')
  const got = await window.hubbub.calendarObject(accountId, { method: 'GET', href: event.href })
  if (got.status !== 200) throw new Error(`The event could not be read (HTTP ${got.status})`)
  const attachment = await window.hubbub.mailInvitationAttachment(accountId, forwardIcs(got.body, to))
  const api = talk(accountId)
  const created = await api.mailOutbox({
    mailAccountId: opts.mailAccountId,
    to: to.map((p) => ({ email: p.email, label: p.name || p.email })),
    subject: `Fwd: ${event.title}`,
    body: forwardText(event, opts.note ?? ''),
    attachments: [attachment]
  })
  const id = created.data?.data?.id
  if (!created.ok || typeof id !== 'number') {
    throw new Error(created.data?.message || created.error || 'The mail couldn’t be written')
  }
  const sent = await api.mailSend(id)
  if (!sent.ok) {
    // Not left in the outbox, which Mail would send later on its own
    await api.mailOutboxDelete(id).catch(() => undefined)
    const status = Array.isArray(sent.data?.data) ? sent.data.data[0]?.status : undefined
    throw new Error(
      (status !== undefined && SEND_FAILURES[status]) ||
        sent.data?.message ||
        sent.error ||
        'The mail couldn’t be sent'
    )
  }
  return `Invitation forwarded to ${who(to)}`
}
