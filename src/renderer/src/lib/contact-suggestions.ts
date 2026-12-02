import type { MailSender } from '@shared/ipc'
import type { Contact } from './contacts'

// Suggested contacts: who writes to you most, from your mail, leaving out who you know already (in your
// address books or on the server), yourself, machines (no-reply, notifications, bounces) and those you
// said no to.

const MACHINE =
  /^(no-?reply|do-?not-?reply|donotreply|mailer-daemon|postmaster|bounces?|notifications?|notify|alerts?|newsletter|news|info|support|billing|invoice|calendar-notification)([+._-].*)?@/i

/**
 * Whether a sender is a machine rather than a person: a no-reply address, or someone's name sent by a
 * service ("Anna via Nextcloud", "Anna (via Google Docs)")
 */
export const isMachine = (address: string, name?: string): boolean =>
  MACHINE.test(address) || /\(?\bvia\s+\S.*\)?$/i.test(name ?? '')

export function suggestionsFrom(
  senders: MailSender[],
  contacts: Contact[],
  own: string[],
  dismissed: string[],
  limit = 100
): MailSender[] {
  const known = new Set<string>([
    ...contacts.filter((c) => !c.recent).flatMap((c) => c.emails.map((e) => e.value.toLowerCase())),
    ...own.map((a) => a.toLowerCase()),
    ...dismissed.map((a) => a.toLowerCase())
  ])
  const merged = new Map<string, MailSender>()
  for (const s of senders) {
    const address = s.address.trim().toLowerCase()
    if (!address.includes('@') || known.has(address) || isMachine(address, s.name)) continue
    const m = merged.get(address)
    if (!m) merged.set(address, { ...s, address })
    else {
      m.count += s.count
      if (s.last > m.last) {
        m.last = s.last
        m.name = s.name || m.name
      }
    }
  }
  return [...merged.values()].sort((a, b) => b.count - a.count || b.last - a.last).slice(0, limit)
}

/** A sender's name as first and last name, for a new contact ("Berg, Anna" and "Anna Berg" both work) */
export function splitName(
  name: string | undefined,
  address: string
): { firstName: string; lastName: string } {
  const n = (name ?? '').replace(/^["']|["']$/g, '').trim()
  if (!n || n.includes('@')) {
    const local = address
      .split('@')[0]
      .split(/[._-]+/)
      .filter(Boolean)
    const cap = (w: string): string => w.charAt(0).toUpperCase() + w.slice(1)
    return local.length >= 2
      ? { firstName: cap(local[0]), lastName: local.slice(1).map(cap).join(' ') }
      : { firstName: cap(local[0] ?? ''), lastName: '' }
  }
  if (n.includes(',')) {
    const [last, first] = n.split(',').map((x) => x.trim())
    return { firstName: first ?? '', lastName: last ?? '' }
  }
  const words = n.split(/\s+/)
  return words.length === 1
    ? { firstName: words[0], lastName: '' }
    : { firstName: words.slice(0, -1).join(' '), lastName: words[words.length - 1] }
}
