// Focus time: while you're in a busy meeting, in a call, on Do not disturb, or in your quiet hours, only VIPs
// (and calls) reach you, and mentions if you like; what came meanwhile is listed under the Focus chip in the
// top bar (a conversation's messages in one row) and summed up when it ends.
import { t } from '@renderer/i18n'

export interface FocusSettings {
  busy: boolean
  calls: boolean
  dnd: boolean
  quiet: boolean
  /** "HH:MM" */
  quietFrom: string
  quietTo: string
}

export interface FocusNow {
  /** A meeting going on that blocks the time (not free, not all day), its title */
  busyEvent?: string
  inCall: boolean
  dnd: boolean
  now: number
}

const minutesOf = (hhmm: string): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim())
  if (!m || +m[1] > 23 || +m[2] > 59) return null
  return +m[1] * 60 + +m[2]
}

/** Whether a moment is in the quiet hours (which may run over midnight) */
export function inQuietHours(now: number, from: string, to: string): boolean {
  const a = minutesOf(from)
  const b = minutesOf(to)
  if (a === null || b === null || a === b) return false
  const d = new Date(now)
  const t = d.getHours() * 60 + d.getMinutes()
  return a < b ? t >= a && t < b : t >= a || t < b
}

/** Why it's focus time now, in words; null when it isn't */
export function focusReason(s: FocusSettings, n: FocusNow): string | null {
  if (s.calls && n.inCall) return t('focus.inCall')
  if (s.dnd && n.dnd) return t('focus.dnd')
  if (s.busy && n.busyEvent) return t('focus.inEvent', { event: n.busyEvent })
  if (s.quiet && inQuietHours(n.now, s.quietFrom, s.quietTo)) return t('focus.quietHours')
  return null
}

export interface Missed {
  /** Messages by conversation name */
  chat: Record<string, number>
  mail: number
  /** Invitations and Nextcloud's notifications */
  other?: number
}

export type HeldKind = 'chat' | 'mail' | 'invitation' | 'nextcloud'

/** A notification Focus held back: kept in memory only, never saved */
export interface Held {
  kind: HeldKind
  /** What it is about, within its kind: a conversation (account/token), a mail, an invitation, … */
  key: string
  accountId: string
  /** The conversation's name, the mail's sender, the invitation's or notification's title */
  title: string
  /** The latest message, the mail's subject, what the notification says */
  text: string
  /** Who wrote the latest message, in a conversation with several people */
  author?: string
  /** Whose picture it shows: a conversation's, else a user's (else initials) */
  roomToken?: string
  userId?: string
  /** When the latest came (ms) */
  at: number
  /** How many: a conversation's messages, else 1 */
  count: number
  /** Opens it, as its notification would have */
  open: () => void
}

/** How many rows are kept: the oldest go first */
export const HELD_MAX = 100

/**
 * Keeps a notification Focus held back, newest first. A conversation's next messages join its row (counted,
 * with the latest author and text), which moves to the top; the same mail or notification twice is kept
 * once. `count`: how many messages it stands for (one notification tells the latest of several), else 1.
 */
export function hold(list: Held[], item: Omit<Held, 'count'> & { count?: number }, max = HELD_MAX): Held[] {
  const same = list.find((h) => h.kind === item.kind && h.key === item.key)
  if (same && item.kind !== 'chat') return list
  const next: Held = { ...item, count: (same?.count ?? 0) + (item.count ?? 1) }
  return [next, ...list.filter((h) => h !== same)].slice(0, max)
}

/** How many notifications were held back */
export const heldCount = (list: Held[]): number => list.reduce((n, h) => n + h.count, 0)

/** The rows by group, as the Focus chip's list shows them: chat, mail, then invitations and Nextcloud */
export function heldGroups(list: Held[]): { chat: Held[]; mail: Held[]; other: Held[] } {
  return {
    chat: list.filter((h) => h.kind === 'chat'),
    mail: list.filter((h) => h.kind === 'mail'),
    other: list.filter((h) => h.kind === 'invitation' || h.kind === 'nextcloud')
  }
}

/** What was held back, for the summary when focus time ends */
export function missedOf(list: Held[]): Missed {
  const m: Required<Missed> = { chat: {}, mail: 0, other: 0 }
  for (const h of list) {
    if (h.kind === 'chat') m.chat[h.title] = (m.chat[h.title] ?? 0) + h.count
    else if (h.kind === 'mail') m.mail += h.count
    else m.other += h.count
  }
  return m
}

/** "While you were focused: 5 messages in 2 conversations and 1 mail" */
export function missedSummary(m: Missed): string | null {
  const rooms = Object.keys(m.chat)
  const messages = Object.values(m.chat).reduce((a, b) => a + b, 0)
  const chat = messages
    ? rooms.length === 1
      ? t('focus.missed.messagesIn', { count: messages, room: rooms[0] })
      : t('focus.missed.messagesInRooms', {
          messages: t('focus.missed.messages', { count: messages }),
          rooms: t('focus.missed.conversations', { count: rooms.length })
        })
    : ''
  const mail = m.mail ? t('focus.missed.mails', { count: m.mail }) : ''
  const other = m.other ? t('focus.missed.others', { count: m.other }) : ''
  const parts = [chat, mail, other].filter(Boolean)
  if (parts.length === 3) return t('focus.missed.summaryThree', { a: chat, b: mail, c: other })
  if (parts.length === 2) return t('focus.missed.summaryBoth', { chat: parts[0], mail: parts[1] })
  return parts.length ? t('focus.missed.summary', { what: parts[0] }) : null
}
