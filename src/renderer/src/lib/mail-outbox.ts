import type {
  MailAddress,
  MailSummary,
  OutgoingAttachment,
  OutgoingMail,
  SecurityRequest
} from '@shared/mail'
import type { PendingChange } from './offline-queue'
import { t } from '@renderer/i18n'

// The Outbox: mail sent while offline (or while its server couldn't be reached) waits on this computer
// and goes, in order with the other changes made offline, once the server can be reached. Each message
// is a change waiting ("mail.send") that says who it's to and what it's about; the message itself is kept
// beside it: for a mail server account as put together, signed and encrypted when it was sent, for
// Nextcloud Mail as written (Nextcloud Mail signs and encrypts it when it sends it).

export const SEND_KIND = 'mail.send'

/** What the Outbox shows of a message waiting, and what's done once it's sent */
export interface OutboxData {
  /** `added`: from a mail account added in Hubbub, kept under its own id (`account`) */
  backend: 'nextcloud' | 'imap' | 'graph' | 'added'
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
  /** Its Message-ID, the same for every try: to look for it in Sent when a try ended without an answer */
  messageId?: string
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

/**
 * The messages in the Outbox, in the order they go, for Mail's kind (Nextcloud Mail or the mail server),
 * with those of the mail accounts added in Hubbub
 */
export const outboxOf = (queue: PendingChange[], backend: string): (PendingChange & { data: OutboxData })[] =>
  queue.filter((c): c is PendingChange & { data: OutboxData } => {
    const kind = c.kind === SEND_KIND ? (c.data as OutboxData | null)?.backend : undefined
    return !!kind && (kind === backend || kind === 'added')
  })

/** For the changes waiting: "Send “Minutes” to Anna" */
export const outboxLabel = (d: Pick<OutboxData, 'subject' | 'to' | 'cc' | 'bcc'>): string => {
  const all = [...d.to, ...d.cc, ...d.bcc]
  const subject = d.subject.trim() || t('mail:message.noSubjectPlain')
  const first = all[0] ? all[0].name || all[0].email : t('mail:outbox.label.nobody')
  return all.length > 1
    ? t('mail:outbox.label.toMany', { subject, first, count: all.length - 1 })
    : t('mail:outbox.label.to', { subject, first })
}

/** A mail server's, Microsoft's and added accounts' changes don't wait for Nextcloud's, nor for each other */
export const queueLane = (kind: OutboxData['backend']): string | undefined =>
  kind === 'imap'
    ? 'mail-server'
    : kind === 'graph'
      ? 'microsoft'
      : kind === 'added'
        ? 'added-mail'
        : undefined

// Sending can fail in ways that mean different things for the message, and only one of them may put it
// (back) in the Outbox to be tried again by itself: when nothing was handed over. A try that ended without
// an answer just as the server had the message may have gone out; trying again by itself could deliver it
// twice, so then Sent is looked at, and else the user is asked.

/**
 * How sending failed: `not-sent` nothing was handed over (it can wait and go later); `maybe-sent` the
 * server may have it; `with-server` the server has it and goes on trying itself (Nextcloud Mail's own
 * outbox); `refused` it said no
 */
export type SendOutcome = 'not-sent' | 'maybe-sent' | 'with-server' | 'refused'

/** As the main process says it for a mail server (see main/mail-send-errors.ts), in English or Swedish */
const MAYBE_SENT = /may have been sent already|kan redan ha skickats/
/** As notices:mailApi.waitsInOutbox says it, in either language */
const WITH_SERVER = /waits in Nextcloud Mail’s outbox|väntar i Nextcloud Mails utkorg/

/** Whether an error says the message may have gone out (the main process's words for a mail server) */
export const saysMaybeSent = (text: string): boolean => MAYBE_SENT.test(text)
/** A request that was made, and whose answer never came or came from something in between */
const NO_ANSWER =
  /ERR_TIMED_OUT|ERR_CONNECTION_(RESET|CLOSED|ABORTED)|ERR_EMPTY_RESPONSE|ERR_NETWORK_CHANGED|ERR_NETWORK_IO_SUSPENDED|ERR_HTTP2|^aborted$|\babort(ed)?\b.*\btime|timed? ?out|\bHTTP (502|504)\b/i

/**
 * What a failed send means. `isConnectionError` says whether an error is for want of a connection at all.
 * A mail server's errors say themselves when the message may have gone out; requests to Nextcloud Mail and
 * Microsoft are told apart here: one that never reached the server, or one that got no answer.
 */
export function sendOutcome(
  err: unknown,
  backend: OutboxData['backend'],
  isConnectionError: (err: unknown) => boolean
): SendOutcome {
  const e = err as { message?: unknown; status?: unknown } | null
  const text = typeof e?.message === 'string' ? e.message : typeof err === 'string' ? err : ''
  const message = text.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
  if (WITH_SERVER.test(message)) return 'with-server'
  if (MAYBE_SENT.test(message)) return 'maybe-sent'
  if (backend !== 'imap' && backend !== 'added') {
    if (e?.status === 502 || e?.status === 504 || NO_ANSWER.test(message)) return 'maybe-sent'
  }
  return isConnectionError(err) ? 'not-sent' : 'refused'
}

/** A Message-ID for a message about to be sent: the same for every try of it */
export const newMessageId = (from: string): string => {
  const domain = /^[\w.-]{1,190}$/.test(from.split('@')[1] ?? '') ? from.split('@')[1] : 'hubbub.local'
  return `<${crypto.randomUUID()}@${domain}>`
}

/** Said when a try ended without an answer, and it isn't in Sent */
export const checkSent = (): string => t('mail:outbox.checkSent')
