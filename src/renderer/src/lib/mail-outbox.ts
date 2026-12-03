import type {
  MailAddress,
  MailSummary,
  OutgoingAttachment,
  OutgoingMail,
  SecurityRequest
} from '@shared/mail'
import type { PendingChange } from './offline-queue'

// The Outbox: mail sent while offline (or while its server couldn't be reached) waits on this computer
// and goes, in order with the other changes made offline, once the server can be reached. Each message
// is a change waiting ("mail.send") that says who it's to and what it's about; the message itself is kept
// beside it: for a mail server account as put together, signed and encrypted when it was sent, for
// Nextcloud Mail as written (Nextcloud Mail signs and encrypts it when it sends it).

export const SEND_KIND = 'mail.send'

/** What the Outbox shows of a message waiting, and what's done once it's sent */
export interface OutboxData {
  backend: 'nextcloud' | 'imap' | 'graph'
  /** Where the message is kept ("outbox" kind, by this key) */
  id: string
  /** The mail account it goes from, and which of its addresses */
  account: string
  identityId: string
  from: MailAddress
  to: MailAddress[]
  cc: MailAddress[]
  bcc: MailAddress[]
  subject: string
  /** When it was sent (from the composer), ms */
  queuedAt: number
  /** To be sent at this time (send later), ms */
  sendAt?: number
  /** Bytes, about */
  size: number
  attachments: { name: string; size: number }[]
  security?: SecurityRequest
  /** Marked answered or forwarded once sent */
  answers?: MailSummary
  forwards?: MailSummary[]
  /** A draft it was written from, deleted once it's sent */
  replaces?: MailSummary
  /** Where it was saved as a draft while written (a mail server's Drafts), deleted once it's sent */
  draft?: unknown
  /** Kept to write on it again */
  inReplyTo?: string
  references?: string[]
  receipt?: boolean
}

/** A message for Nextcloud Mail as kept in the Outbox: its files as base64 */
export type StoredSending = Omit<OutgoingMail, 'attachments'> & {
  account: string
  identity: unknown
  draft?: unknown
  attachments: (Exclude<OutgoingAttachment, { kind: 'file' }> | StoredFile)[]
}

interface StoredFile {
  kind: 'file'
  name: string
  type: string
  /** base64 */
  data: string
}

export function toBase64(data: Uint8Array): string {
  let text = ''
  const CHUNK = 0x8000
  for (let i = 0; i < data.length; i += CHUNK)
    text += String.fromCharCode(...data.subarray(i, Math.min(i + CHUNK, data.length)))
  return btoa(text)
}

export function fromBase64(text: string): Uint8Array {
  const raw = atob(text)
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

/** A message to keep in the Outbox (its files from this computer as text) */
export function storeSending<M extends OutgoingMail & { account: string; identity: unknown }>(
  mail: M
): StoredSending {
  return {
    ...mail,
    attachments: mail.attachments.map((a) =>
      a.kind === 'file' ? { kind: 'file', name: a.name, type: a.type, data: toBase64(a.data) } : a
    )
  }
}

/** A message kept in the Outbox, to send or write on */
export function readSending<M>(stored: StoredSending): M {
  return {
    ...stored,
    attachments: stored.attachments.map((a) =>
      a.kind === 'file' ? { ...a, data: fromBase64((a as StoredFile).data) } : a
    )
  } as M
}

/** The messages in the Outbox, in the order they go, for Mail's kind (Nextcloud Mail or the mail server) */
export const outboxOf = (queue: PendingChange[], backend: string): (PendingChange & { data: OutboxData })[] =>
  queue.filter(
    (c): c is PendingChange & { data: OutboxData } =>
      c.kind === SEND_KIND && (c.data as OutboxData | null)?.backend === backend
  )

const recipients = (d: Pick<OutboxData, 'to' | 'cc' | 'bcc'>): string => {
  const all = [...d.to, ...d.cc, ...d.bcc]
  const first = all[0] ? all[0].name || all[0].email : 'nobody'
  return all.length > 1 ? `${first} and ${all.length - 1} more` : first
}

/** For the changes waiting: "Send “Minutes” to Anna" */
export const outboxLabel = (d: Pick<OutboxData, 'subject' | 'to' | 'cc' | 'bcc'>): string =>
  `Send “${d.subject.trim() || 'no subject'}” to ${recipients(d)}`

/** A mail server's and Microsoft's changes don't wait for Nextcloud's, nor for each other */
export const queueLane = (kind: OutboxData['backend']): string | undefined =>
  kind === 'imap' ? 'mail-server' : kind === 'graph' ? 'microsoft' : undefined
