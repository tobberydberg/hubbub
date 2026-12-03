import type { MailFolder, MailSummary } from '@shared/mail'
import type { PendingChange } from './offline-queue'
import { mailKey } from './mail-threads'

// Mail kept on this computer to read offline: each folder's messages of the last 30 days (and at least
// its first page), and their texts, kept fresh from what Mail reads, with the changes made offline
// applied over them.

/** How far back mail is kept to read offline */
export const OFFLINE_MAIL_DAYS = 30
/** A folder's newest messages kept however old they are */
const KEEP_NEWEST = 50

export interface KeptList {
  messages: MailSummary[]
  /** When it was read from the server, ms */
  at: number
}

/** Where a folder's messages are kept (per kind of mail: Nextcloud Mail or the mail server) */
export const listKey = (kind: string, folder: Pick<MailFolder, 'account' | 'id'>): string =>
  `${kind}/${folder.account}/${folder.id}`

/** Where a message's text is kept */
export const bodyKey = (kind: string, m: Pick<MailSummary, 'account' | 'folder' | 'id'>): string =>
  `${kind}/${m.account}/${m.folder}/${m.id}`

/**
 * A folder's kept messages with a page just read from the server (newest first): the page stands for
 * everything from its oldest message on (messages gone from there are gone), older kept ones stay unless
 * the whole folder was read (`complete`). What's older than the days kept goes, but for the newest few.
 */
export function mergeKept(
  kept: MailSummary[],
  page: MailSummary[],
  complete: boolean,
  now: number,
  days = OFFLINE_MAIL_DAYS
): MailSummary[] {
  const oldest = page.length ? page[page.length - 1].date : Infinity
  const inPage = new Set(page.map(mailKey))
  const older = complete ? [] : kept.filter((m) => m.date < oldest && !inPage.has(mailKey(m)))
  const all = [...page, ...older].sort((a, b) => b.date - a.date)
  const since = now - days * 86_400_000
  return all.filter((m, i) => i < KEEP_NEWEST || m.date >= since)
}

/** A later page of a folder added to what's kept */
export function addKept(
  kept: MailSummary[],
  more: MailSummary[],
  now: number,
  days = OFFLINE_MAIL_DAYS
): MailSummary[] {
  const byKey = new Map(kept.map((m) => [mailKey(m), m]))
  for (const m of more) byKey.set(mailKey(m), m)
  const since = now - days * 86_400_000
  return [...byKey.values()]
    .sort((a, b) => b.date - a.date)
    .filter((m, i) => i < KEEP_NEWEST || m.date >= since)
}

interface MailChangeData {
  messages: MailSummary[]
  change?: Partial<Record<string, boolean>>
}

/** The kept messages as the changes waiting make them: flags set, moved and deleted ones gone */
export function withPending(messages: MailSummary[], pending: PendingChange[]): MailSummary[] {
  let list = messages
  for (const c of pending) {
    const data = c.data as MailChangeData
    if (!Array.isArray(data?.messages)) continue
    const keys = new Set(data.messages.map(mailKey))
    if (c.kind === 'mail.flags' && data.change) {
      const change = data.change
      list = list.map((m) =>
        keys.has(mailKey(m))
          ? {
              ...m,
              ...(change.seen !== undefined ? { seen: change.seen } : {}),
              ...(change.flagged !== undefined ? { flagged: change.flagged } : {}),
              ...(change.answered !== undefined ? { answered: change.answered } : {}),
              ...(change.forwarded !== undefined ? { forwarded: change.forwarded } : {})
            }
          : m
      )
    } else if (c.kind === 'mail.move' || c.kind === 'mail.remove') {
      list = list.filter((m) => !keys.has(mailKey(m)))
    }
  }
  return list
}

/** A folder's unread count as the changes waiting make it */
export function unreadWithPending(folder: MailFolder, pending: PendingChange[]): number {
  let unread = folder.unread
  for (const c of pending) {
    const data = c.data as MailChangeData
    if (c.kind !== 'mail.flags' || data?.change?.seen === undefined || !Array.isArray(data.messages)) continue
    for (const m of data.messages) {
      if (m.folder !== folder.id || m.account !== folder.account) continue
      if (data.change.seen && !m.seen) unread--
      if (!data.change.seen && m.seen) unread++
    }
  }
  return Math.max(0, unread)
}

/** Messages of a conversation among those kept (by its root, or the messages it refers to) */
export function keptThread(m: MailSummary, kept: MailSummary[]): MailSummary[] {
  const ids = new Set([m.messageId, m.inReplyTo, ...(m.references ?? [])].filter(Boolean) as string[])
  const found = kept.filter(
    (x) =>
      mailKey(x) === mailKey(m) ||
      (m.threadRoot && x.threadRoot === m.threadRoot) ||
      (x.messageId && ids.has(x.messageId)) ||
      (m.messageId && (x.inReplyTo === m.messageId || x.references?.includes(m.messageId)))
  )
  if (!found.some((x) => mailKey(x) === mailKey(m))) found.push(m)
  return found.sort((a, b) => a.date - b.date)
}

/** Whether a mail error says the message isn't there any more (moved or deleted elsewhere) */
export const messageGone = (err: unknown): boolean => {
  const e = err as { message?: unknown; status?: unknown } | null
  if (e?.status === 404) return true
  const text = typeof e?.message === 'string' ? e.message : String(err)
  return /isn’t there any more|message is gone|not found|no such message|nonexistent|\bNo messages\b|HTTP 404/i.test(
    text
  )
}
