import type { MailSummary } from '@shared/mail'
import { toMeDirectly } from './mail-notify'

// Muted conversations: new messages in one are marked read and don't notify, until one is written to you
// directly (your address in To), which unmutes it. Kept per mail account, by the conversation's id, which
// stays the same on every kind of server: Nextcloud Mail's conversation (the first message's Message-ID),
// Outlook's conversationId, or (a mail server) the first Message-ID in References. The Message-IDs seen in
// it are kept too, so a reply that names only its parent is still found.

export interface MutedThread {
  /** The conversation's id */
  id: string
  /** Message-IDs in it */
  refs: string[]
  /** When it was muted, ms */
  at: number
}

/** Conversations kept muted per mail account: the oldest go first */
export const MUTED_MAX = 300
/** Message-IDs kept per conversation */
const REFS_MAX = 60

type Ids = Pick<MailSummary, 'threadRoot' | 'references' | 'inReplyTo' | 'messageId'>

/** A message's conversation id: the server's own, or the first Message-ID it answers, or its own */
export const threadIdOf = (m: Ids): string | undefined =>
  m.threadRoot || m.references?.[0] || m.inReplyTo || m.messageId

const idsOf = (m: Ids): string[] =>
  [m.messageId, m.inReplyTo, ...(m.references ?? [])].filter((x): x is string => !!x)

/** The muted conversation a message is in, if any */
export function mutedThreadOf(list: MutedThread[] | undefined, m: Ids): MutedThread | undefined {
  if (!list?.length) return undefined
  const id = threadIdOf(m)
  const mine = idsOf(m)
  return list.find(
    (t) => t.id === id || (!!m.threadRoot && t.id === m.threadRoot) || mine.some((r) => t.refs.includes(r))
  )
}

/** The conversation (its messages) muted: kept first, the oldest muted dropped past the cap */
export function withMuted(list: MutedThread[] | undefined, messages: Ids[], now: number): MutedThread[] {
  const oldest = messages[0]
  const id = messages.map((m) => m.threadRoot).find(Boolean) ?? (oldest && threadIdOf(oldest))
  if (!id) return list ?? []
  const refs = [...new Set(messages.flatMap(idsOf))].slice(-REFS_MAX)
  const rest = (list ?? []).filter((t) => t.id !== id && !refs.some((r) => t.refs.includes(r)))
  return [{ id, refs, at: now }, ...rest].slice(0, MUTED_MAX)
}

/** Without the conversation a message is in */
export const withoutMuted = (list: MutedThread[] | undefined, m: Ids): MutedThread[] => {
  const t = mutedThreadOf(list, m)
  return (list ?? []).filter((x) => x !== t)
}

/** A new message in a muted conversation is remembered as part of it */
export function noted(list: MutedThread[], t: MutedThread, m: Ids): MutedThread[] {
  const refs = [...new Set([...t.refs, ...idsOf(m)])].slice(-REFS_MAX)
  return list.map((x) => (x === t ? { ...x, refs } : x))
}

/**
 * What a new message does to the muted conversations: nothing (not muted), it's kept quiet (marked read, no
 * notification), or it's to you directly and unmutes the conversation
 */
export function muteDecision(
  list: MutedThread[] | undefined,
  m: Ids & Pick<MailSummary, 'to'>,
  own: Set<string>
): 'not-muted' | 'quiet' | 'unmute' {
  if (!mutedThreadOf(list, m)) return 'not-muted'
  return toMeDirectly(m, own) ? 'unmute' : 'quiet'
}
