import type { OutboxCopy } from '@shared/ipc'
import { t } from '@renderer/i18n'
import { isConnectionError } from './connection'
import type { PendingChange } from './offline-queue'
import { errorStatus, RetryLater } from './replay-status'

// The chat's outbox: a message written without a connection (text, files or both) waits here, in the
// order written, kept across restarts with the other changes made offline (a "chat.send" change per
// message), and goes by itself when the server can be reached. Files from this computer wait as copies
// kept by the main process (see main/chat-outbox.ts), uploaded when the message goes. A message the
// server refuses stays with the reason, and those after it to the same conversation wait behind it.

export const CHAT_SEND = 'chat.send'

/** Messages to one conversation go in order: a held one keeps those after it waiting */
export const chatTarget = (token: string): string => `chat:${token}`

export interface OutboxFile {
  /** The file's id in the message box it came from (its thumbnail meanwhile is kept by it) */
  id: string
  name: string
  size: number
  mime?: string
  /** From this computer: the copy kept for it, uploaded when the message goes */
  copy?: OutboxCopy
  /** Already in Nextcloud: shared by its path */
  path?: string
  /** For Nextcloud's preview of a file already there */
  fileId?: string
  /** Uploaded already: where, and whether into the conversation's draft folder (Talk's attachment API) */
  uploaded?: { path: string; draft: boolean }
  /** In the conversation already (sent before a try that stopped half way) */
  sent?: boolean
}

export interface ChatOutboxData {
  token: string
  /** The conversation's name as it was, for the list of what's waiting */
  room: string
  /** The message, or the files' caption; empty for files without text */
  text: string
  /** The text's reference id (also when it goes on its own after the files, on servers without captions) */
  referenceId: string
  files: OutboxFile[]
  /** One per file, marked as sent together (see lib/file-batches) */
  referenceIds: string[]
  replyTo?: number
  threadId?: number
  threadTitle?: string
  /** Nobody is notified */
  silent?: boolean
  /** A recording, sent as a voice message */
  voice?: boolean
  /** Written, ms */
  at: number
  /**
   * Tried before: the server may have it although no answer came, so what's new in the conversation is
   * looked at first, and what's there isn't sent again
   */
  tried?: boolean
}

export type ChatOutboxChange = PendingChange<ChatOutboxData>

export const isChatSend = (c: PendingChange): c is ChatOutboxChange =>
  c.kind === CHAT_SEND && !!c.data && typeof (c.data as ChatOutboxData).token === 'string'

/** The chat messages waiting, in the order they go */
export const chatOutboxOf = (queue: PendingChange[], token?: string): ChatOutboxChange[] =>
  queue.filter((c): c is ChatOutboxChange => isChatSend(c) && (token === undefined || c.data.token === token))

/**
 * How a waiting message stands: being sent now; waiting for the connection; held (the server refused
 * it, with the reason); or behind a held one to the same conversation
 */
export type OutboxState = 'sending' | 'waiting' | 'held' | 'behind'

export function outboxStates(
  entries: ChatOutboxChange[],
  sending: string | null | undefined
): { change: ChatOutboxChange; state: OutboxState }[] {
  let blocked = false
  return entries.map((change) => {
    const state: OutboxState =
      change.id === sending ? 'sending' : change.error ? 'held' : blocked ? 'behind' : 'waiting'
    if (change.error) blocked = true
    return { change, state }
  })
}

/** For the list of changes waiting: the messages per conversation, in the order they go */
export interface OutboxGroup {
  token: string
  room: string
  count: number
  /** Those the server refused, with their reasons */
  held: ChatOutboxChange[]
}

export function outboxGroups(queue: PendingChange[]): OutboxGroup[] {
  const groups = new Map<string, OutboxGroup>()
  for (const c of chatOutboxOf(queue)) {
    const g = groups.get(c.data.token) ?? { token: c.data.token, room: c.data.room, count: 0, held: [] }
    g.count++
    if (c.error) g.held.push(c)
    groups.set(c.data.token, g)
  }
  return [...groups.values()]
}

/** "Message to Design team", for a toast about one */
export const outboxLabel = (room: string): string => t('chat:outbox.label', { room })

/** "2 messages to Design team" */
export const groupLabel = (g: Pick<OutboxGroup, 'room' | 'count'>): string =>
  t('chat:outbox.group', { count: g.count, room: g.room })

/** Past this much in copies waiting, Hubbub says how much it keeps (it doesn't stop you) */
export const LARGE_COPIES = 500 * 1024 * 1024

/**
 * The bytes kept on this computer in copies of files waiting: those of the messages in the outbox (not
 * yet uploaded), and those in message boxes
 */
export function copiesSize(
  queues: Record<string, PendingChange[]>,
  boxes: Record<string, { size?: number; copy?: OutboxCopy }[]>
): number {
  let bytes = 0
  for (const queue of Object.values(queues))
    for (const c of chatOutboxOf(queue))
      for (const f of c.data.files) if (f.copy && !f.uploaded && !f.sent) bytes += f.size || 0
  for (const files of Object.values(boxes)) for (const f of files) if (f.copy) bytes += f.size || 0
  return bytes
}

/** The copies a server's outbox and message boxes refer to, which are kept when the rest are cleaned up */
export function copiesIn(
  queue: PendingChange[],
  boxes: Record<string, { copy?: OutboxCopy }[]>,
  accountId: string
): string[] {
  const ids = new Set<string>()
  for (const c of chatOutboxOf(queue)) for (const f of c.data.files) if (f.copy) ids.add(f.copy.id)
  for (const [draftKey, files] of Object.entries(boxes))
    if (draftKey.startsWith(`${accountId}/`)) for (const f of files) if (f.copy) ids.add(f.copy.id)
  return [...ids]
}

/** HTTP statuses that mean "not now" (no connection, signed out for a moment, busy, away) */
const NOT_NOW = new Set([401, 408, 423, 425, 429, 502, 503, 504])

/**
 * Whether something failed for want of a connection (or the server's not taking anything just now): then
 * the message waits and goes by itself later. Anything else is the server's answer, which a try by
 * itself won't change (too large, quota full, conversation gone, not allowed).
 */
export function waitsForConnection(err: unknown): boolean {
  if (err instanceof RetryLater) return true
  if (isConnectionError(err)) return true
  if ((err as { status?: unknown } | null)?.status === 0) return true
  const status = errorStatus(err)
  return status !== undefined && NOT_NOW.has(status)
}

/** An upload's failure as an error with its status, to tell whether it waits */
export function uploadError(res: { status: number; error?: string }): Error & { status: number } {
  return Object.assign(new Error(res.error || `HTTP ${res.status}`), { status: res.status })
}

/** Why the server didn't take a message (or, `upload`, the upload of one of its files), in words */
export function refusalText(err: unknown, upload?: string): string {
  const status = errorStatus(err)
  const detail = err instanceof Error ? err.message : String(err)
  if (upload !== undefined) {
    if (status === 507) return t('notices:chatOutbox.quota', { name: upload })
    if (status === 413) return t('notices:chatOutbox.fileTooLarge', { name: upload })
    return t('notices:chatOutbox.notUploaded', { name: upload, error: detail })
  }
  if (status === 413) return t('notices:chatOutbox.tooLong')
  if (status === 404) return t('notices:chatOutbox.gone')
  if (status === 403) return t('notices:chatOutbox.notAllowed')
  return detail
}

export interface FileSendOptions {
  caption?: string
  threadId?: number
  replyTo?: number
  threadTitle?: string
  silent?: boolean
  voice?: boolean
}

/**
 * What Talk is told with a file of several sent together: the text and a new thread's title go with the
 * last (on servers with captions), the rest with each
 */
export function fileMeta(
  opts: FileSendOptions,
  index: number,
  count: number,
  captions: boolean
): Record<string, unknown> {
  const last = index === count - 1
  const meta: Record<string, unknown> = {}
  if (last && captions && opts.caption) meta.caption = opts.caption
  if (last && opts.threadTitle) meta.threadTitle = opts.threadTitle
  if (opts.threadId) meta.threadId = opts.threadId
  if (opts.replyTo) meta.replyTo = opts.replyTo
  if (opts.silent) meta.silent = true
  if (opts.voice) meta.messageType = 'voice-message'
  return meta
}
