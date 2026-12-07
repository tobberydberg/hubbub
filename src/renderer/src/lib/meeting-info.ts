import { t } from '@renderer/i18n'
import { formatDate, formatEventTime } from './calendar-time'
import { ASK_FOR_PASSWORD, PASSWORD_LINE } from './meeting-password'

// A meeting's details as text to pass on (in a mail, a chat elsewhere): what, when, the link to join
// and how to dial in. Your own dial-in PIN stays out: it is yours alone.

export interface MeetingInfo {
  title: string
  /** When, for a meeting in the calendar or an event conversation */
  when?: { start: number; end: number; allDay?: boolean }
  /** A place that isn't the join link */
  location?: string
  /** The link to join: the Talk conversation, or a Teams, Zoom, … meeting */
  link?: string
  /** "Microsoft Teams", "Zoom", …, when the link isn't Talk's */
  service?: string
  /** Guests joining by the link need a password */
  password?: boolean
  /** The password itself, when the organizer chose to give it in the invitation */
  guestPassword?: string
  /** The conversation, for a meeting without an event: its kept password is given when chosen so */
  conversation?: { accountId: string; token: string }
  /** Dial-in, when the conversation has it: the server's instructions, the conversation ID, and
   *  whether callers need their own PIN */
  phone?: { instructions?: string; conversationId: string; pin: boolean }
  description?: string
}

/** A Talk conversation's link, as Talk on the web shares it */
export function conversationLink(serverUrl: string, token: string): string {
  return `${serverUrl.replace(/\/+$/, '')}/index.php/call/${token}`
}

export function meetingInfoText(info: MeetingInfo): string {
  const blocks: string[][] = []
  const head = [info.title]
  if (info.when) {
    const { start, end, allDay = false } = info.when
    head.push(
      `${formatDate(start, { weekday: 'long' })}${allDay ? '' : `, ${formatEventTime({ start, end, allDay })}`}`
    )
  }
  if (info.location && info.location !== info.link)
    head.push(t('calendar:meetingInfo.where', { location: info.location }))
  blocks.push(head)
  if (info.link) {
    blocks.push([
      info.service
        ? t('calendar:meetingInfo.joinService', { service: info.service, link: info.link })
        : t('calendar:meetingInfo.join', { link: info.link }),
      ...(info.guestPassword
        ? [`${PASSWORD_LINE} ${info.guestPassword}`]
        : info.password
          ? [ASK_FOR_PASSWORD]
          : [])
    ])
  }
  if (info.phone) {
    blocks.push([
      t('calendar:meetingInfo.byPhone'),
      ...(info.phone.instructions?.trim() ? [info.phone.instructions.trim()] : []),
      t('calendar:meetingInfo.conversationId', { id: info.phone.conversationId }),
      ...(info.phone.pin ? [t('calendar:meetingInfo.pin')] : [])
    ])
  }
  if (info.description?.trim()) blocks.push([info.description.trim()])
  return blocks.map((b) => b.join('\n')).join('\n\n')
}
