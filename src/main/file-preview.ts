import { simpleParser, type AddressObject } from 'mailparser'
import type { FilePreviewRead, MailFilePreview } from '@shared/ipc'
import type { MailAddress } from '@shared/mail'
import { getAccount, getCredentials } from './accounts'
import { fileUrl } from './files'
import { accountSession, authHeaders } from './http'
import { mt } from './i18n'
import { parseMessage, safeHtml } from './mail-parse'

// The file viewer's reading: a file of the user's read whole (up to a size the viewer gives), a mail file
// (.eml) taken apart as Mail takes a message apart, and an office document's HTML made safe the way Mail
// makes a message's safe. Every file is someone else's content: nothing in it runs, and nothing here
// reaches outside the user's own files.

type Handle = <A extends unknown[], R>(channel: string, fn: (...args: A) => R | Promise<R>) => void

/** The most the viewer reads whole of any file (larger ones stream, or show a card instead) */
const MAX_READ = 300 * 1024 * 1024
/** The most a mail file or an office document's HTML may be */
const MAX_MAIL = 50 * 1024 * 1024

/**
 * Reads a file of the user's whole, unless it's larger than `max` bytes: then only its size is told, and
 * nothing more is read
 */
export async function readFile(accountId: string, path: string, max: number): Promise<FilePreviewRead> {
  const account = getAccount(accountId)
  if (!account) throw new Error('Unknown account')
  const limit = Math.min(MAX_READ, Math.max(0, Math.floor(Number(max) || 0)))
  const creds = getCredentials(accountId)
  const res = await accountSession(accountId).fetch(fileUrl(creds, account.userId, String(path)), {
    headers: authHeaders(creds)
  })
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined)
    throw new Error(res.status === 404 ? mt('polish2.files.gone') : `HTTP ${res.status}`)
  }
  const declared = Number(res.headers.get('content-length') ?? NaN)
  if (Number.isFinite(declared) && declared > limit) {
    await res.body?.cancel().catch(() => undefined)
    return { tooBig: true, size: declared }
  }
  // Counted while it comes, for a server that doesn't say how large it is
  const parts: Uint8Array[] = []
  let size = 0
  const reader = res.body?.getReader()
  if (!reader) return { data: new Uint8Array(0) }
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel().catch(() => undefined)
      return { tooBig: true, size }
    }
    parts.push(value)
  }
  const data = new Uint8Array(size)
  let at = 0
  for (const p of parts) {
    data.set(p, at)
    at += p.byteLength
  }
  return { data }
}

const addresses = (a: AddressObject | AddressObject[] | undefined): MailAddress[] =>
  (Array.isArray(a) ? a : a ? [a] : [])
    .flatMap((x) => x.value)
    .flatMap((v) => (v.group ? v.group : [v]))
    .filter((v) => !!v.address)
    .map((v) => ({ email: v.address as string, ...(v.name ? { name: v.name } : {}) }))

/**
 * A mail file taken apart for reading, as Mail reads a message: its text made safe (pictures from the
 * internet left out), its attachments kept in memory for MailApi.attachment
 */
export async function readMailFile(data: Uint8Array): Promise<MailFilePreview> {
  if (!(data instanceof Uint8Array) || data.byteLength > MAX_MAIL) throw new Error('Invalid mail file')
  const raw = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  const [envelope, body] = await Promise.all([
    simpleParser(raw, { skipHtmlToText: true, skipTextToHtml: true, skipImageLinks: true }),
    parseMessage(raw, { remote: false })
  ])
  return {
    subject: envelope.subject ?? '',
    from: addresses(envelope.from),
    to: addresses(envelope.to),
    cc: addresses(envelope.cc),
    date: envelope.date ? envelope.date.getTime() : undefined,
    body
  }
}

/** HTML made from a document (a .docx), made safe as a mail's is; nothing from the internet is loaded */
export async function safeDocumentHtml(html: string): Promise<string> {
  if (typeof html !== 'string' || html.length > MAX_MAIL) throw new Error('Invalid document')
  return (await safeHtml(html, false)).html
}

export function registerPreviewIpc(handle: Handle): void {
  handle('preview:read', (accountId: string, path: string, max: number) =>
    readFile(String(accountId), String(path), Number(max))
  )
  handle('preview:mail', (data: Uint8Array) => readMailFile(data))
  handle('preview:safeHtml', (html: string) => safeDocumentHtml(html))
}
