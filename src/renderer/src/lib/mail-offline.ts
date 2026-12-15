import type { MailFolder, MailQuery, MailSummary } from '@shared/mail'
import type { PendingChange } from './offline-queue'
import { labelMatches } from './mail-labels'
import { mailKey } from './mail-threads'

// Mail kept on this computer to read offline: each folder's messages of the last 30 days (or as many as
// chosen in Settings → Mail, and at least its first page), their texts and small attachments, kept fresh
// from what Mail reads, with the changes made offline applied over them: messages moved offline show in
// the folder they were moved to at once. Kept mail can be searched offline too.

/** How far back mail is kept to read offline, unless chosen otherwise */
export const OFFLINE_MAIL_DAYS = 30

/** How much mail is kept to read offline (Settings → Mail): days, all of it, or none */
export type MailOfflineKeep = 7 | 30 | 90 | 'all' | 'off'

/** The days kept: Infinity for all, 0 for none */
export const keepDays = (keep: MailOfflineKeep | undefined): number =>
  keep === 'off' ? 0 : keep === 'all' ? Infinity : (keep ?? OFFLINE_MAIL_DAYS)

const MB = 1024 * 1024

/**
 * How many bytes mail kept offline may take per server, for the days kept: the texts, the attachments
 * (up to 2 MB each) and the folder lists. Past it, what was read longest ago goes first.
 */
export function offlineLimits(keep: MailOfflineKeep | undefined): Record<string, number> {
  const [body, file, list] =
    keep === 'off'
      ? [0, 0, 0]
      : keep === 7
        ? [100, 250, 20]
        : keep === 90
          ? [500, 1000, 60]
          : keep === 'all'
            ? [1500, 3000, 100]
            : [200, 500, 30]
  return { 'mail-body': body * MB, 'mail-file': file * MB, 'mail-list': list * MB }
}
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

/** A folder's unread count as the changes waiting make it: read and unread, moved and deleted messages */
export function unreadWithPending(folder: MailFolder, pending: PendingChange[]): number {
  let unread = folder.unread
  const here = (f: { account: string; id: string } | null): boolean =>
    !!f && f.id === folder.id && f.account === folder.account
  for (const e of pendingEffects(pending).values()) {
    if (here({ account: e.before.account, id: e.before.folder }) && !e.before.seen) unread--
    if (here(e.folder) && !e.seen) unread++
  }
  return Math.max(0, unread)
}

interface MoveData {
  messages: MailSummary[]
  to?: Pick<MailFolder, 'account' | 'id'>
}

/** Where messages changed offline will be once the changes are made, and whether read, by message key */
function pendingEffects(
  pending: PendingChange[]
): Map<string, { before: MailSummary; folder: { account: string; id: string } | null; seen: boolean }> {
  const out = new Map<
    string,
    { before: MailSummary; folder: { account: string; id: string } | null; seen: boolean }
  >()
  for (const c of pending) {
    const data = c.data as (MailChangeData & MoveData) | null
    if (!Array.isArray(data?.messages) || !c.kind.startsWith('mail.')) continue
    for (const m of data.messages) {
      const k = mailKey(m)
      const e = out.get(k) ?? { before: m, folder: { account: m.account, id: m.folder }, seen: m.seen }
      if (c.kind === 'mail.flags' && data.change?.seen !== undefined) e.seen = data.change.seen
      else if (c.kind === 'mail.move' && data.to) e.folder = { account: data.to.account, id: data.to.id }
      else if (c.kind === 'mail.remove') e.folder = null
      out.set(k, e)
    }
  }
  return out
}

// Moves made offline: shown in the folder they were moved to at once

/** A message moved offline, as it shows in the folder it was moved to (until the move is made) */
export function projectInto(m: MailSummary, to: Pick<MailFolder, 'account' | 'id'>): MailSummary {
  const from = m.movedFrom ?? { folder: m.folder, id: m.id }
  return {
    ...m,
    account: to.account,
    folder: to.id,
    id: `offline:${from.folder}:${from.id}`,
    movedFrom: from
  }
}

/** The message as it is on the server (one shown where it was moved offline is still where it was) */
export function original(m: MailSummary): MailSummary {
  if (!m.movedFrom) return m
  const { movedFrom, ...rest } = m
  return { ...rest, folder: movedFrom.folder, id: movedFrom.id }
}

/**
 * A folder's kept messages as the changes waiting make them: flags set, moved and deleted ones gone, and
 * those moved here offline shown (with a stand-in id, see projectInto), newest first
 */
export function projectFolder(
  folder: Pick<MailFolder, 'account' | 'id'>,
  kept: MailSummary[],
  pending: PendingChange[]
): MailSummary[] {
  const list = withPending(kept, pending)
  const moved: MailSummary[] = []
  for (const [, e] of pendingEffects(pending)) {
    const b = e.before
    if (!e.folder || e.folder.id !== folder.id || e.folder.account !== folder.account) continue
    if (b.folder === folder.id && b.account === folder.account) continue
    const now =
      withPending(
        [b],
        pending.filter((c) => c.kind === 'mail.flags')
      )[0] ?? b
    moved.push(projectInto(now, folder))
  }
  if (!moved.length) return list
  const have = new Set(list.map(mailKey))
  return [...list, ...moved.filter((m) => !have.has(mailKey(m)))].sort((a, b) => b.date - a.date)
}

/** The keys of messages a move waits for, with the move: to make another change to them in its stead */
export function pendingMoves(queue: PendingChange[]): Map<string, PendingChange> {
  const out = new Map<string, PendingChange>()
  for (const c of queue) {
    if (c.kind !== 'mail.move') continue
    for (const m of (c.data as MoveData).messages ?? []) out.set(mailKey(m), c)
  }
  return out
}

/** The queue without these messages in the moves waiting (a move again, or undone, takes its place) */
export function withoutMoves(queue: PendingChange[], keys: Set<string>): PendingChange[] {
  if (!keys.size) return queue
  return queue.flatMap((c) => {
    if (c.kind !== 'mail.move') return [c]
    const data = c.data as MoveData
    const left = data.messages.filter((m) => !keys.has(mailKey(m)))
    if (left.length === data.messages.length) return [c]
    if (!left.length) return []
    return [{ ...c, target: mailTarget(left), data: { ...data, messages: left } }]
  })
}

/** What a mail change is to (to fold changes to the same messages together) */
export const mailTarget = (ms: MailSummary[]): string => `mail:${ms.map(mailKey).sort().join(',')}`

/**
 * A flag change to messages that a move waits for goes just before that move, while they're still where
 * they are on the server (flags go along with a moved message); a change to others is added as usual
 */
export function placeFlagChange(
  queue: PendingChange[],
  next: PendingChange,
  add: (queue: PendingChange[], next: PendingChange) => PendingChange[],
  newId: () => string
): PendingChange[] {
  const data = next.data as MailChangeData
  const moves = pendingMoves(queue)
  const byMove = new Map<PendingChange, MailSummary[]>()
  const rest: MailSummary[] = []
  for (const m of data.messages) {
    const move = moves.get(mailKey(m))
    if (move) byMove.set(move, [...(byMove.get(move) ?? []), m])
    else rest.push(m)
  }
  let out = queue
  for (const [move, ms] of byMove) {
    const i = out.indexOf(move)
    const before: PendingChange = {
      ...next,
      id: newId(),
      target: mailTarget(ms),
      data: { ...data, messages: ms }
    }
    out = [...out.slice(0, i), before, ...out.slice(i)]
  }
  if (rest.length) out = add(out, { ...next, target: mailTarget(rest), data: { ...data, messages: rest } })
  return out
}

// Searching what's kept (offline)

const low = (s: string | undefined): string => (s ?? '').toLowerCase()
const people = (list: MailSummary['from']): string =>
  list
    .map((a) => `${a.name ?? ''} ${a.email}`)
    .join(' ')
    .toLowerCase()

/** The words a search looks for in messages' texts */
export const bodyWords = (q: MailQuery): string[] =>
  [...q.text, ...(q.body ? [q.body] : [])].map((w) => w.toLowerCase()).filter(Boolean)

/**
 * Whether a kept message is what a search asks for: free words in the sender, recipients, subject or
 * text, and the rest as the server would take them. `inText`: the words found in its text (kept).
 */
export function matchesKept(m: MailSummary, q: MailQuery, inText: string[] = []): boolean {
  const text = new Set(inText.map((w) => w.toLowerCase()))
  const heads = `${people(m.from)} ${people(m.to)} ${people(m.cc)} ${low(m.subject)}`
  for (const w of q.text) {
    const word = w.toLowerCase()
    if (!heads.includes(word) && !text.has(word)) return false
  }
  if (q.from && !people(m.from).includes(low(q.from))) return false
  if (q.to && !people(m.to).includes(low(q.to))) return false
  if (q.cc && !people(m.cc).includes(low(q.cc))) return false
  if (q.subject && !low(m.subject).includes(low(q.subject))) return false
  if (q.body && !text.has(low(q.body))) return false
  if (q.unread !== undefined && q.unread === m.seen) return false
  if (q.starred !== undefined && q.starred !== m.flagged) return false
  if (q.answered !== undefined && q.answered !== m.answered) return false
  if (q.hasAttachment && !m.hasAttachments) return false
  if (q.toAny?.length && !q.toAny.some((a) => `${people(m.to)} ${people(m.cc)}`.includes(low(a))))
    return false
  if (q.invitation && !m.invitation) return false
  // (label:Project Y finds Project_Y too)
  if (q.label && !m.labels.some((l) => labelMatches(l, q.label!))) return false
  if (q.before !== undefined && m.date >= q.before) return false
  if (q.after !== undefined && m.date < q.after) return false
  return true
}

/** The kept messages a search finds, newest first; `found`: the words found in texts, by message key */
export const searchKept = (
  messages: MailSummary[],
  q: MailQuery,
  found: Record<string, string[]>
): MailSummary[] =>
  messages.filter((m) => matchesKept(m, q, found[mailKey(m)])).sort((a, b) => b.date - a.date)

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

/**
 * A mail server's messages as they are in their folders now, for a change made offline that is sent
 * later. Such a change knows its messages by their numbers in the folder (UIDs), which a server may
 * give out anew (the folder was made again, or restored): the same number can then be another message.
 * So each is looked up by its Message-ID first. One still there under its number is taken as it is; one
 * that has another number now is taken under that; one that's gone is left out. A message without a
 * Message-ID can't be told apart: it keeps its number for a harmless change, and is left out of a move
 * or delete (`strict`), which must never hit another message.
 *
 * `find` gives the numbers of the messages with these Message-IDs in a folder now.
 */
export async function sameMessages(
  ms: MailSummary[],
  find: (folder: string, messageIds: string[]) => Promise<string[]>,
  strict: boolean
): Promise<MailSummary[]> {
  const CHUNK = 50
  const out: MailSummary[] = []
  const folders = new Map<string, MailSummary[]>()
  for (const m of ms) folders.set(m.folder, [...(folders.get(m.folder) ?? []), m])
  for (const [folder, list] of folders) {
    const known = list.filter((m) => m.messageId)
    if (!strict) out.push(...list.filter((m) => !m.messageId))
    if (!known.length) continue
    const ids = [...new Set(known.map((m) => m.messageId as string))]
    const now = new Set<string>()
    for (let i = 0; i < ids.length; i += CHUNK)
      for (const id of await find(folder, ids.slice(i, i + CHUNK))) now.add(String(id))
    const taken = new Set<string>()
    const moved: MailSummary[] = []
    for (const m of known) {
      if (now.has(m.id)) {
        taken.add(m.id)
        out.push(m)
      } else moved.push(m)
    }
    // Under another number now: found again by its own Message-ID
    for (const m of moved) {
      const found = (await find(folder, [m.messageId as string])).map(String).filter((id) => !taken.has(id))
      for (const id of found) {
        taken.add(id)
        out.push({ ...m, id })
      }
    }
  }
  return out
}
