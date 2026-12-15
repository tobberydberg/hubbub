import type { MailSummary } from '@shared/mail'

// Which new mail Hubbub tells you about (Settings → Notifications → What you're notified about → New mail):
// each mail account has its choice: all new mail in its inbox, only mail from your VIPs and replies to you,
// or none. Unread counts don't depend on it.

export type MailNotifyChoice = 'all' | 'vip' | 'none'

export const MAIL_NOTIFY_CHOICES: MailNotifyChoice[] = ['all', 'vip', 'none']

/** A mail account's choice (by its id, on a server); all new mail until one is made */
export const notifyChoice = (
  kept: Record<string, Record<string, MailNotifyChoice>> | undefined,
  serverId: string,
  account: string
): MailNotifyChoice => {
  const c = kept?.[serverId]?.[account]
  return c === 'vip' || c === 'none' ? c : 'all'
}

/** One of your addresses in To (not only Cc, and not a list's address) */
export const toMeDirectly = (m: Pick<MailSummary, 'to'>, own: Set<string>): boolean =>
  m.to.some((a) => own.has(a.email.trim().toLowerCase()))

/** An answer to a message, sent to you directly */
export const replyToMe = (
  m: Pick<MailSummary, 'to' | 'inReplyTo' | 'references'>,
  own: Set<string>
): boolean => !!(m.inReplyTo || m.references?.length) && toMeDirectly(m, own)

/** Whether a new mail is told about, by its account's choice */
export function worthTelling(
  m: MailSummary,
  choice: MailNotifyChoice,
  opts: { own: Set<string>; vip: (email: string) => boolean }
): boolean {
  if (choice === 'none') return false
  if (choice === 'all') return true
  const from = m.from[0]?.email
  return (!!from && opts.vip(from)) || replyToMe(m, opts.own)
}
