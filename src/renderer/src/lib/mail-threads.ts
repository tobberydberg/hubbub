import type { MailSummary } from '@shared/mail'

// Conversations in Mail's list: messages that answer each other (by Message-ID, In-Reply-To and
// References, or Nextcloud Mail's own conversation) are one row, with the newest message on top.

export interface Conversation {
  /** The key of its newest message */
  key: string
  /** Newest first */
  messages: MailSummary[]
  unread: number
  flagged: boolean
  hasAttachments: boolean
}

/** A message's key in the list: folder and id */
export const mailKey = (m: { folder: string; id: string; account: string }): string =>
  `${m.account}::${m.folder}::${m.id}`

const PREFIX = /^\s*((re|aw|sv|vs|antw|ref|fw|fwd|wg|vb|tr|rv|enc|odp|r)(\[\d+\])?\s*:\s*)+/i

/** The subject without Re:, Fwd: and their kin */
export function baseSubject(subject: string): string {
  return subject.replace(PREFIX, '').replace(/\s+/g, ' ').trim()
}

/** Groups messages into conversations, keeping the list's order (by each one's newest message) */
export function conversations(messages: MailSummary[]): Conversation[] {
  // Union-find over the Message-IDs each message names
  const parent = new Map<string, string>()
  const find = (x: string): string => {
    let root = x
    while (parent.get(root) !== root) root = parent.get(root) ?? root
    let at = x
    while (at !== root) {
      const next = parent.get(at) as string
      parent.set(at, root)
      at = next
    }
    return root
  }
  const add = (x: string): void => {
    if (!parent.has(x)) parent.set(x, x)
  }
  const union = (a: string, b: string): void => {
    add(a)
    add(b)
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent.set(ra, rb)
  }
  // Only within an account: the same mail to two of your accounts is a conversation in each (All accounts)
  const own = (m: MailSummary): string => `${m.account}|${m.messageId || `key:${mailKey(m)}`}`
  for (const m of messages) {
    const id = own(m)
    add(id)
    if (m.threadRoot) union(id, `${m.account}|root:${m.threadRoot}`)
    for (const r of [...(m.references ?? []), m.inReplyTo]) if (r) union(id, `${m.account}|${r}`)
  }
  const groups = new Map<string, MailSummary[]>()
  const order: string[] = []
  for (const m of messages) {
    const root = find(own(m))
    if (!groups.has(root)) {
      groups.set(root, [])
      order.push(root)
    }
    groups.get(root)?.push(m)
  }
  return order.map((root) => {
    const list = (groups.get(root) ?? []).slice().sort((a, b) => b.date - a.date)
    return {
      key: mailKey(list[0]),
      messages: list,
      unread: list.filter((m) => !m.seen).length,
      flagged: list.some((m) => m.flagged),
      hasAttachments: list.some((m) => m.hasAttachments)
    }
  })
}

/** Each message on its own, as conversations of one */
export const singles = (messages: MailSummary[]): Conversation[] =>
  messages.map((m) => ({
    key: mailKey(m),
    messages: [m],
    unread: m.seen ? 0 : 1,
    flagged: m.flagged,
    hasAttachments: m.hasAttachments
  }))

/** The newest of some messages: the one a conversation's row replies to and forwards */
export const newestOf = (messages: MailSummary[]): MailSummary | undefined =>
  messages.reduce<MailSummary | undefined>((a, m) => (!a || m.date > a.date ? m : a), undefined)

/**
 * What the reader's buttons and keys act on: the one message picked from the conversation's lines in the
 * list (`shown`), when one was and it's still there; else `all`
 */
export function pickedOr(
  open: { messages: MailSummary[]; shown?: string } | null | undefined,
  all: MailSummary[]
): MailSummary[] {
  const picked = open?.shown ? open.messages.find((m) => mailKey(m) === open.shown) : undefined
  return picked ? [picked] : all
}
