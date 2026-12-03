import type { MailBody, OutgoingMail } from '@shared/mail'
import { keepAttachments, keptAttachment, parseMessage } from './mail-parse'
import { inspectSecure } from './mail-protect'
import { deliverPrepared, prepareMail, type PreparedMail } from './mail-send'
import { offlineGet, offlinePut, offlineRemove } from './offline'

// Mail kept on this computer for working offline, the parts done here: the small attachments of the
// messages kept (so they open offline too), and the Outbox of a mail server account, where a message
// written offline waits as it was put together, signed and encrypted when it was sent from the composer.

const FILES = 'mail-file'
const OUTBOX = 'outbox'
/** Attachments up to this size are kept with their message */
export const KEEP_FILE_MAX = 2 * 1024 * 1024

interface KeptFile {
  name: string
  type: string
  /** base64 */
  data: string
}

const fileKey = (bodyKey: string, id: string): string => `${bodyKey}#${id}`

/**
 * Keeps the small attachments of a message just read (by the key its attachments are kept under while
 * open). Only called for messages kept to read offline, never encrypted ones; the ids kept.
 */
export function keepFiles(
  accountId: string,
  bodyKey: string,
  attachmentsKey: string,
  ids: string[],
  date?: number
): string[] {
  const kept: string[] = []
  for (const id of ids) {
    try {
      const a = keptAttachment(attachmentsKey, String(id))
      if (a.content.length > KEEP_FILE_MAX) continue
      const file: KeptFile = { name: a.name, type: a.type, data: a.content.toString('base64') }
      if (offlinePut(accountId, FILES, fileKey(bodyKey, String(id)), file, date)) kept.push(String(id))
    } catch {
      // Not there any more: not kept
    }
  }
  return kept
}

/**
 * A kept message's attachments, opened again offline: those kept on this computer are made available
 * under a new key (as when the message is read); which ones
 */
export function restoreFiles(
  accountId: string,
  bodyKey: string,
  ids: string[]
): { key: string; kept: string[] } {
  const files = new Map<string, { name: string; type: string; content: Buffer }>()
  for (const id of ids) {
    const f = offlineGet(accountId, FILES, fileKey(bodyKey, String(id))) as KeptFile | null
    if (f && typeof f.data === 'string')
      files.set(String(id), { name: f.name, type: f.type, content: Buffer.from(f.data, 'base64') })
  }
  return { key: keepAttachments(files), kept: [...files.keys()] }
}

// The Outbox (mail server accounts)

interface StoredPrepared {
  from: string
  messageId: string
  deliveries: { to: string[]; raw: string }[]
  sentCopy: string
}

const VALID_OUTBOX_ID = /^[\w-]{1,64}$/

function outboxId(id: string): string {
  if (!VALID_OUTBOX_ID.test(id)) throw new Error('Unknown message')
  return id
}

const stored = (p: PreparedMail): StoredPrepared => ({
  from: p.from,
  messageId: p.messageId,
  deliveries: p.deliveries.map((d) => ({ to: d.to, raw: d.raw.toString('base64') })),
  sentCopy: p.sentCopy.toString('base64')
})

function prepared(accountId: string, id: string): PreparedMail {
  const s = offlineGet(accountId, OUTBOX, outboxId(id)) as StoredPrepared | null
  if (!s?.sentCopy) throw new Error('The message isn’t in the Outbox any more')
  return {
    from: s.from,
    messageId: s.messageId,
    deliveries: s.deliveries.map((d) => ({ to: d.to, raw: Buffer.from(d.raw, 'base64') })),
    sentCopy: Buffer.from(s.sentCopy, 'base64')
  }
}

/**
 * Puts a message in the Outbox: put together, signed and encrypted now (a key's passphrase is asked for
 * now, as when sending), and kept until it can be sent. Its size.
 */
export async function outboxKeep(accountId: string, id: string, mail: OutgoingMail): Promise<number> {
  const p = await prepareMail(accountId, mail)
  if (!offlinePut(accountId, OUTBOX, outboxId(id), stored(p)))
    throw new Error('The message is too large to keep in the Outbox')
  return p.deliveries.reduce((n, d) => n + d.raw.length, 0)
}

/** Sends a message from the Outbox; it leaves the Outbox once sent */
export async function outboxSend(accountId: string, id: string): Promise<void> {
  const p = prepared(accountId, id)
  await deliverPrepared(accountId, p, (left) =>
    // Those it went to already don't get it again when the rest is tried later
    offlinePut(accountId, OUTBOX, outboxId(id), stored({ ...p, deliveries: left }))
  )
  offlineRemove(accountId, OUTBOX, outboxId(id))
}

/** A message in the Outbox, read as it will arrive (your copy: an encrypted one is opened with your key) */
export async function outboxOpen(accountId: string, id: string): Promise<MailBody> {
  const raw = prepared(accountId, id).sentCopy
  const { inner, security } = await inspectSecure(raw)
  const body = await parseMessage(inner, { remote: false })
  if (security.signature || security.encryption) body.security = security
  return body
}

export function outboxDrop(accountId: string, id: string): void {
  offlineRemove(accountId, OUTBOX, outboxId(id))
}
