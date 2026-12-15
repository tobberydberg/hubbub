import { randomUUID } from 'node:crypto'
import { lookup as dnsLookup, type LookupOptions } from 'node:dns'
import { request as httpsRequest, type RequestOptions } from 'node:https'
import nodemailer, { type Transporter } from 'nodemailer'
import MailComposer from 'nodemailer/lib/mail-composer'
import SMTPConnection from 'nodemailer/lib/smtp-connection'
import { Readable } from 'node:stream'
import type Mail from 'nodemailer/lib/mailer'
import {
  isAddedMail,
  type MailAddress,
  type MailSource,
  type OutgoingAttachment,
  type OutgoingMail,
  type SmtpSettings
} from '@shared/mail'
import { getAccount, getCredentials } from './accounts'
import { accountSession, authHeaders, buildUrl, ocsRequest } from './http'
import { describeImapError, smtpCredentials, getImapSettings } from './imap'
import {
  ensureFolder,
  folderFor,
  imapAppend,
  imapFind,
  imapRemove,
  imapSetFlags,
  imapSource
} from './mail-imap'
import { cleanOutgoing } from './mail-clean'
import { blockedUrl, isPrivateAddress } from './mail-hosts'
import { inlinePictures } from './mail-inline'
import { autocryptHeader } from './mail-keys'
import { keptAttachment } from './mail-parse'
import { graphMessageSource } from './microsoft'
import { encryptDraft, protectMessage } from './mail-protect'
import { SendError, sendFailure, smtpFailure } from './mail-send-errors'
import { mt } from './i18n'

// Sending mail from a mail server account: the message is put together here (with its attachments,
// pictures in the text and reply headers), sent by SMTP, and a copy kept in Sent. Drafts go to Drafts
// the same way. Nextcloud Mail accounts send through Nextcloud Mail instead (in the window).

const MAX_SIZE = 50 * 1024 * 1024

/** The message as it came, from wherever it is */
export async function sourceOf(accountId: string, source: MailSource): Promise<Buffer> {
  if (source.kind === 'imap')
    return imapSource(
      source.account && isAddedMail(source.account) ? source.account : accountId,
      source.folder,
      source.uid
    )
  if (source.kind === 'graph') return graphMessageSource(source.ms, source.id)
  const res = await ocsRequest(getCredentials(accountId), {
    accountId,
    method: 'GET',
    path: `/index.php/apps/mail/api/messages/${Math.round(source.id)}/source`,
    timeoutMs: 120_000
  })
  const text = (res.data as { source?: unknown } | null)?.source
  if (!res.ok || typeof text !== 'string') {
    throw new Error(
      res.status === 404
        ? mt('polish2.common.messageGone')
        : res.error || mt('polish2.common.messageUnreadable')
    )
  }
  return Buffer.from(text, 'utf8')
}

/** A file of the user's in Nextcloud */
async function nextcloudFile(accountId: string, path: string): Promise<Buffer> {
  const account = getAccount(accountId)
  if (!account) throw new Error(mt('polish2.common.unknownAccount'))
  const creds = getCredentials(accountId)
  const encoded = path
    .split('/')
    .filter((p) => p && p !== '.' && p !== '..')
    .map(encodeURIComponent)
    .join('/')
  const url = `${creds.serverUrl.replace(/\/+$/, '')}/remote.php/dav/files/${encodeURIComponent(account.userId)}/${encoded}`
  const res = await accountSession(accountId).fetch(url, {
    headers: { ...authHeaders(creds), Accept: '*/*' }
  })
  if (!res.ok)
    throw new Error(
      mt('polish2.mail.fileUnreadable', { name: path.split('/').pop() ?? path, status: res.status })
    )
  return Buffer.from(await res.arrayBuffer())
}

async function attachment(accountId: string, a: OutgoingAttachment): Promise<Mail.Attachment> {
  switch (a.kind) {
    case 'file':
      return { filename: a.name, contentType: a.type || undefined, content: Buffer.from(a.data) }
    case 'nextcloud':
      return {
        filename: a.name,
        contentType: a.type || undefined,
        content: await nextcloudFile(a.accountId ?? accountId, a.path)
      }
    case 'cached': {
      const kept = keptAttachment(a.key, a.id)
      return { filename: a.name || kept.name, contentType: kept.type, content: kept.content }
    }
    case 'message':
      return {
        filename: a.name,
        contentType: 'message/rfc822',
        content: await sourceOf(a.accountId ?? accountId, a.source)
      }
  }
}

const mailbox = (a: MailAddress): Mail.Address => ({ name: a.name ?? '', address: a.email })

/**
 * A message put together, as nodemailer takes it. Nothing in it is read from a file or fetched from an
 * address by nodemailer itself: what the window sends is made plain texts first, and both are turned off.
 */
async function options(accountId: string, from: OutgoingMail): Promise<Mail.Options> {
  const mail = cleanOutgoing(from)
  const domain = mail.from.email.split('@')[1] || 'hubbub.local'
  // Pictures pasted into the text go along as parts of the message the text points at (cid:), which
  // every mail app shows; left in the text as data: URLs, many show nothing
  const inline = mail.html ? inlinePictures(mail.html, domain) : { html: '', pictures: [] }
  const attachments: Mail.Attachment[] = [
    ...inline.pictures.map((p) => ({ ...p, contentDisposition: 'inline' as const })),
    ...(await Promise.all(mail.attachments.map((a) => attachment(accountId, a))))
  ]
  const size = attachments.reduce((n, a) => n + ((a.content as Buffer | undefined)?.length ?? 0), 0)
  if (size > MAX_SIZE) throw new Error(mt('polish2.mail.attachmentsTooBig'))
  return {
    from: mailbox(mail.from),
    to: mail.to.map(mailbox),
    cc: mail.cc.map(mailbox),
    bcc: mail.bcc.map(mailbox),
    ...(mail.replyTo ? { replyTo: mail.replyTo } : {}),
    subject: mail.subject,
    text: mail.text,
    ...(mail.html ? { html: inline.html } : {}),
    ...(mail.inReplyTo ? { inReplyTo: mail.inReplyTo } : {}),
    ...(mail.references?.length ? { references: mail.references } : {}),
    attachments,
    // Chosen by the window for a message it may have to try again; else made here
    messageId: mail.messageId ?? `<${randomUUID()}@${domain}>`,
    date: new Date(),
    disableFileAccess: true,
    disableUrlAccess: true,
    headers: {
      'User-Agent': 'Hubbub',
      ...(mail.receipt ? { 'Disposition-Notification-To': mail.from.email } : {})
    }
  }
}

/** The message as the mail server keeps it; Bcc kept (as in your own copy) */
function compile(opts: Mail.Options, keepBcc: boolean): Promise<Buffer> {
  const composer = new MailComposer(opts)
  const node = composer.compile()
  ;(node as unknown as { keepBcc: boolean }).keepBcc = keepBcc
  return node.build()
}

function transport(
  accountId: string,
  smtp?: SmtpSettings,
  password?: string,
  mailUsername?: string
): Transporter {
  const s = smtpCredentials(accountId, smtp, password, mailUsername)
  return nodemailer.createTransport(
    {
      host: s.smtp.host,
      port: s.smtp.port,
      secure: s.smtp.security === 'tls',
      requireTLS: s.smtp.security === 'starttls',
      ignoreTLS: s.smtp.security === 'none',
      auth: { user: s.username, pass: s.password },
      // Not the computer's name, which can say more about it than the mail server needs to know
      name: '[127.0.0.1]',
      tls: { servername: s.smtp.host, rejectUnauthorized: true },
      connectionTimeout: 20_000,
      greetingTimeout: 15_000,
      socketTimeout: 120_000
    },
    { disableFileAccess: true, disableUrlAccess: true }
  )
}

const describeSmtp = (err: unknown): string => {
  const e = err as { code?: string; responseCode?: number; response?: string; message?: string }
  if (e?.code === 'EAUTH') return mt('polish2.mail.smtpAuth')
  if (e?.code === 'EENVELOPE') return e.response || mt('polish2.mail.smtpRecipient')
  if (e?.code === 'ESOCKET' || e?.code === 'ECONNECTION' || e?.code === 'ETIMEDOUT')
    return describeImapError(err, true)
  return e?.response || e?.message || String(err)
}

/** Sends by SMTP, then keeps a copy in Sent (unless the server does); the Message-ID */
const protecting = (mail: OutgoingMail): boolean =>
  !!mail.security && (mail.security.sign || mail.security.encrypt)

/** Sends one prepared message by SMTP to these addresses */
/** How far sending is (bytes handed to the server of all), for the composer */
let sendProgress: (sent: number, total: number) => void = () => undefined
export function onSendProgress(fn: (sent: number, total: number) => void): void {
  sendProgress = fn
}

/**
 * A message as a stream the server reads at its own pace, telling how far it got; `handed` says whether
 * all of it was read (then only the server's answer can still be missing)
 */
function counted(raw: Buffer): { stream: Readable; handed: () => boolean } {
  const CHUNK = 64 * 1024
  let at = 0
  const stream = new Readable({
    read() {
      if (at >= raw.length) {
        this.push(null)
        return
      }
      const next = raw.subarray(at, at + CHUNK)
      at += next.length
      sendProgress(at, raw.length)
      this.push(next)
    }
  })
  return { stream, handed: () => at >= raw.length }
}

/**
 * Hands one message to the server for sending. A failure says what it means for the message (see
 * mail-send-errors.ts): not handed over, refused, or lost just as all of it was handed over.
 */
async function deliver(accountId: string, from: string, to: string[], raw: Buffer): Promise<void> {
  const t = transport(accountId)
  const message = counted(raw)
  try {
    await t.sendMail({ envelope: { from, to }, raw: message.stream })
  } catch (err) {
    const failure = smtpFailure(err, message.handed())
    throw new SendError(
      failure === 'maybe-sent'
        ? mt('polish2.mail.lostWhileHanding', { maybeSent: mt('polish2.mail.maybeSent') })
        : describeSmtp(err),
      failure
    )
  } finally {
    t.close()
  }
}

const sizes = new Map<string, { at: number; size: number | null }>()

/**
 * The largest message the server for sending takes (its SIZE), or null when it doesn't say or can't be
 * asked. Asked without signing in, and remembered for an hour.
 */
export async function smtpMaxSize(accountId: string): Promise<number | null> {
  const hit = sizes.get(accountId)
  if (hit && Date.now() - hit.at < 3_600_000) return hit.size
  let size: number | null = null
  try {
    const s = smtpCredentials(accountId)
    size = await new Promise<number | null>((resolve) => {
      const conn = new SMTPConnection({
        host: s.smtp.host,
        port: s.smtp.port,
        secure: s.smtp.security === 'tls',
        requireTLS: s.smtp.security === 'starttls',
        ignoreTLS: s.smtp.security === 'none',
        name: '[127.0.0.1]',
        tls: { servername: s.smtp.host, rejectUnauthorized: true },
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 15_000
      })
      const done = (v: number | null): void => {
        resolve(v)
        try {
          conn.quit()
        } catch {
          conn.close()
        }
      }
      conn.once('error', () => done(null))
      conn.connect(() => done((conn as unknown as { _maxAllowedSize?: number })._maxAllowedSize || null))
    })
  } catch {
    size = null
  }
  sizes.set(accountId, { at: Date.now(), size })
  return size
}

/** A message put together, signed and encrypted, ready to hand to the server for sending */
export interface PreparedMail {
  from: string
  messageId: string
  /** What goes to whom: one for everyone, or (encrypted, with Bcc) one per Bcc recipient besides */
  deliveries: { to: string[]; raw: Buffer }[]
  /** The copy kept in Sent: with Bcc, encrypted for you too */
  sentCopy: Buffer
}

/**
 * Puts a message together, signed and encrypted when asked; nothing is sent yet. Encrypted, each Bcc
 * recipient gets a copy encrypted for them alone (so the others can't see that there are more), and the
 * copy in Sent is encrypted for you too.
 */
export async function prepareMail(accountId: string, written: OutgoingMail): Promise<PreparedMail> {
  const mail = cleanOutgoing(written)
  if (!mail.to.length && !mail.cc.length && !mail.bcc.length) throw new Error(mt('polish2.mail.noRecipients'))
  const opts = await options(accountId, mail)
  const sec = mail.security
  if (sec && protecting(mail) && sec.protocol === 'pgp') {
    const autocrypt = await autocryptHeader(mail.from.email)
    if (autocrypt) opts.headers = { ...(opts.headers as Record<string, string>), Autocrypt: autocrypt }
  }
  const visible = [...mail.to, ...mail.cc].map((a) => a.email)
  const hidden = mail.bcc.map((a) => a.email)
  const from = mail.from.email
  const deliveries: PreparedMail['deliveries'] = []
  let sentCopy: Buffer
  if (sec && protecting(mail)) {
    if (sec.encrypt && hidden.length) {
      const plain = await compile(opts, false)
      if (visible.length)
        deliveries.push({ to: visible, raw: await protectMessage(plain, from, visible, sec) })
      for (const b of hidden) deliveries.push({ to: [b], raw: await protectMessage(plain, from, [b], sec) })
    } else {
      const raw = await protectMessage(await compile(opts, false), from, [...visible, ...hidden], sec)
      deliveries.push({ to: [...visible, ...hidden], raw })
    }
    sentCopy = await protectMessage(await compile(opts, true), from, [...visible, ...hidden], sec)
  } else {
    deliveries.push({ to: [...visible, ...hidden], raw: await compile(opts, false) })
    sentCopy = await compile(opts, true)
  }
  return { from, messageId: opts.messageId as string, deliveries, sentCopy }
}

/**
 * Hands a prepared message to the server for sending, then keeps the copy in Sent (unless the server
 * does). `delivered` is told after each part goes, so what's done isn't sent twice when the rest fails.
 */
export async function deliverPrepared(
  accountId: string,
  mail: PreparedMail,
  delivered?: (left: PreparedMail['deliveries']) => void
): Promise<void> {
  const left = mail.deliveries.slice()
  while (left.length) {
    await deliver(accountId, mail.from, left[0].to, left[0].raw)
    left.shift()
    delivered?.(left.slice())
  }
  if (getImapSettings(accountId)?.saveSent !== false) {
    try {
      const sent = await ensureFolder(accountId, 'sent', 'Sent')
      await imapAppend(accountId, sent, mail.sentCopy, ['\\Seen'])
    } catch (err) {
      console.warn('[mail] Sent copy', err)
    }
  }
}

/**
 * Sends by SMTP, then keeps a copy in Sent (unless the server does); the Message-ID. A signed or encrypted
 * message is signed and encrypted here (see prepareMail).
 */
export async function sendMail(accountId: string, mail: OutgoingMail): Promise<string> {
  const prepared = await prepareMail(accountId, mail)
  let left = prepared.deliveries
  try {
    await deliverPrepared(accountId, prepared, (rest) => (left = rest))
  } catch (err) {
    // Encrypted with Bcc, it goes out in parts: when some went and the rest didn't, sending it all
    // again would give the first ones a second copy, so it isn't tried again without the user
    if (left.length < prepared.deliveries.length && sendFailure(err) !== 'maybe-sent') {
      const names = (list: PreparedMail['deliveries']): string => list.flatMap((d) => d.to).join(', ')
      const got = prepared.deliveries.slice(0, prepared.deliveries.length - left.length)
      throw new SendError(
        mt('polish2.mail.partlySent', {
          got: names(got),
          left: names(left),
          error: err instanceof Error ? err.message : String(err),
          maybeSent: mt('polish2.mail.maybeSent')
        }),
        'maybe-sent'
      )
    }
    throw err
  }
  return prepared.messageId
}

/**
 * Whether a message is in Sent already, by its Message-ID: the copy is put there only once the server
 * took the message (by Hubbub, or by the server itself), so one found there went out. Not found says
 * nothing.
 */
export async function sentAlready(accountId: string, messageId: string | undefined): Promise<boolean> {
  if (!messageId) return false
  try {
    const sent = await folderFor(accountId, 'sent')
    return !!sent && (await imapFind(accountId, sent.path, [messageId])).length > 0
  } catch {
    return false
  }
}

/**
 * The message put together as it's sent (signed or encrypted when asked), for a Microsoft account, which
 * takes it as it is and keeps the copy in Sent Items itself; Bcc kept, for the server to send to
 */
export async function mimeOf(accountId: string, written: OutgoingMail, draft = false): Promise<Buffer> {
  const mail = cleanOutgoing(written)
  const opts = await options(accountId, mail)
  const sec = mail.security
  if (draft) {
    const raw = await compile(opts, true)
    return sec?.encrypt ? ((await encryptDraft(raw, mail.from.email, sec.protocol)) ?? raw) : raw
  }
  if (!mail.to.length && !mail.cc.length && !mail.bcc.length) throw new Error(mt('polish2.mail.noRecipients'))
  if (sec && protecting(mail)) {
    if (sec.protocol === 'pgp') {
      const autocrypt = await autocryptHeader(mail.from.email)
      if (autocrypt) opts.headers = { ...(opts.headers as Record<string, string>), Autocrypt: autocrypt }
    }
    const all = [...mail.to, ...mail.cc, ...mail.bcc].map((a) => a.email)
    return protectMessage(await compile(opts, true), mail.from.email, all, sec)
  }
  return compile(opts, true)
}

/**
 * Saves a draft in Drafts (replacing the one before); where it is now. A draft of a message to be encrypted
 * is kept encrypted to your own key, when you have one, so the copy on the server can't be read there.
 */
export async function saveDraft(
  accountId: string,
  mail: OutgoingMail,
  replaces?: { folder: string; uid: number }
): Promise<{ folder: string; uid: number } | null> {
  mail = cleanOutgoing(mail)
  const opts = await options(accountId, mail)
  const folder = await ensureFolder(accountId, 'drafts', 'Drafts')
  let raw = await compile(opts, true)
  if (mail.security?.encrypt) raw = (await encryptDraft(raw, mail.from.email, mail.security.protocol)) ?? raw
  const uid = await imapAppend(accountId, folder, raw, ['\\Draft', '\\Seen'])
  if (replaces) await imapRemove(accountId, replaces.folder, [replaces.uid]).catch(() => undefined)
  return uid ? { folder, uid } : null
}

/**
 * Tries the settings for sending: connects and signs in, sends nothing. `mailUsername`: the mail server's
 * user name in the form, used where sending has none of its own.
 */
export async function testSmtp(
  accountId: string,
  smtp: SmtpSettings,
  password?: string,
  mailUsername?: string
): Promise<{ ok: boolean; error?: string }> {
  let t: Transporter
  try {
    t = transport(accountId, smtp, password, mailUsername)
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
  try {
    await t.verify()
    return { ok: true }
  } catch (err) {
    return { ok: false, error: describeSmtp(err) }
  } finally {
    t.close()
  }
}

const header = (raw: string, name: string): string | undefined => {
  const head = raw.split(/\r?\n\r?\n/)[0].replace(/\r?\n[ \t]+/g, ' ')
  return new RegExp(`^${name}:\\s*(.*)$`, 'im').exec(head)?.[1]?.trim()
}

/** Sends a read receipt (RFC 8098) for a message, and marks it as answered ($MDNSent) */
export async function sendReceipt(accountId: string, source: MailSource, from: MailAddress): Promise<void> {
  if (source.kind !== 'imap') throw new Error(mt('polish2.mail.notImap'))
  const raw = (await sourceOf(accountId, source)).toString('utf8')
  const to = header(raw, 'Disposition-Notification-To')
  const address = to?.match(/[^\s<>,"]+@[^\s<>,"]+/)?.[0]
  if (!address) throw new Error(mt('polish2.mail.noReceiptAsked'))
  const subject = header(raw, 'Subject') ?? ''
  const messageId = header(raw, 'Message-ID')
  const boundary = `hubbub-${randomUUID()}`
  const text = `This is a read receipt for the message${subject ? ` "${subject}"` : ''} sent to ${from.email}. It says only that the message was shown; it doesn't say that it was read or understood.`
  const body = [
    `From: ${from.name ? `"${from.name.replace(/"/g, '')}" ` : ''}<${from.email}>`,
    `To: <${address}>`,
    `Subject: Read: ${subject.replace(/[\r\n]/g, ' ')}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${randomUUID()}@${from.email.split('@')[1] || 'hubbub.local'}>`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/report; report-type=disposition-notification; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    text,
    '',
    `--${boundary}`,
    'Content-Type: message/disposition-notification',
    '',
    'Reporting-UA: Hubbub',
    `Final-Recipient: rfc822;${from.email}`,
    ...(messageId ? [`Original-Message-ID: ${messageId}`] : []),
    'Disposition: manual-action/MDN-sent-manually; displayed',
    '',
    `--${boundary}--`,
    ''
  ].join('\r\n')
  const t = transport(accountId)
  try {
    await t.sendMail({ envelope: { from: from.email, to: [address] }, raw: body })
  } catch (err) {
    throw new Error(describeSmtp(err))
  } finally {
    t.close()
  }
  await imapSetFlags(accountId, source.folder, [source.uid], { add: ['$MDNSent'] })
}

/** Looks a name up for a connection, and refuses this computer and private networks: what it connects to */
const publicLookup = ((
  hostname: string,
  options: LookupOptions,
  callback: (err: NodeJS.ErrnoException | null, address?: unknown, family?: number) => void
): void => {
  dnsLookup(hostname, options, (err, address, family) => {
    if (err) return callback(err)
    const list = Array.isArray(address) ? address.map((a) => a.address) : [address as string]
    if (!list.length || list.some(isPrivateAddress))
      return callback(Object.assign(new Error(LOCAL_REFUSED), { code: 'EPRIVATE' }))
    callback(null, address, family)
  })
}) as unknown as NonNullable<RequestOptions['lookup']>

const LOCAL_REFUSED = 'Addresses on your own network aren’t used for unsubscribing'

const lookupAll = (host: string): Promise<string[]> =>
  new Promise((resolve, reject) =>
    dnsLookup(host, { all: true }, (err, list) => (err ? reject(err) : resolve(list.map((a) => a.address))))
  )

/** One request to a list's address; its status and where it redirects to */
function unsubscribeRequest(
  url: URL,
  method: 'POST' | 'GET'
): Promise<{ status: number; location?: string }> {
  return new Promise((resolve, reject) => {
    const body = method === 'POST' ? 'List-Unsubscribe=One-Click' : ''
    const req = httpsRequest(
      url,
      {
        method,
        lookup: publicLookup,
        timeout: 20_000,
        headers:
          method === 'POST'
            ? {
                'Content-Type': 'application/x-www-form-urlencoded',
                'Content-Length': Buffer.byteLength(body)
              }
            : {}
      },
      (res) => {
        res.resume()
        const location = res.headers.location
        resolve({ status: res.statusCode ?? 0, ...(location ? { location } : {}) })
      }
    )
    req.on('timeout', () => req.destroy(new Error(mt('polish2.mail.listNoAnswer'))))
    req.on('error', reject)
    req.end(body)
  })
}

/**
 * One-click unsubscribe (RFC 8058): a POST to the list's https address, with nothing of the user's. The
 * sender chooses the address, so it's never this computer or a private network, also not by a redirect
 * (each one is checked, and stays https).
 */
export async function unsubscribe(url: string): Promise<void> {
  let at = url
  let method: 'POST' | 'GET' = 'POST'
  for (let hop = 0; hop < 6; hop++) {
    const why = await blockedUrl(at, lookupAll, true)
    if (why) throw new Error(mt('polish2.mail.unsubscribeBlocked', { why }))
    const res = await unsubscribeRequest(new URL(at), method)
    if ([301, 302, 303, 307, 308].includes(res.status) && res.location) {
      at = new URL(res.location, at).toString()
      // As browsers do: the request is repeated as it was only when the server asks for that
      if (res.status !== 307 && res.status !== 308) method = 'GET'
      continue
    }
    if (res.status < 200 || res.status >= 300)
      throw new Error(mt('polish2.mail.listRefused', { status: res.status }))
    return
  }
  throw new Error(mt('polish2.mail.listRedirects'))
}

/** Uploads a file to Nextcloud Mail (its attachments), for a message it sends; the attachment's id */
export async function ncUpload(
  accountId: string,
  file: { name: string; type: string; data?: Uint8Array; key?: string; id?: string }
): Promise<number> {
  const content = file.data
    ? Buffer.from(file.data)
    : file.key && file.id
      ? keptAttachment(file.key, file.id).content
      : null
  if (!content) throw new Error(mt('polish2.mail.nothingToAttach'))
  if (content.length > MAX_SIZE) throw new Error(mt('polish2.mail.fileTooBig', { name: file.name }))
  const creds = getCredentials(accountId)
  const form = new FormData()
  form.append('attachment', new Blob([content], { type: file.type || 'application/octet-stream' }), file.name)
  const res = await accountSession(accountId).fetch(
    buildUrl(creds.serverUrl, '/index.php/apps/mail/api/attachments'),
    {
      method: 'POST',
      headers: authHeaders(creds),
      body: form,
      signal: AbortSignal.timeout(300_000)
    }
  )
  const json = (await res.json().catch(() => null)) as { id?: unknown; message?: string } | null
  if (!res.ok || typeof json?.id !== 'number') {
    throw new Error(json?.message || mt('polish2.mail.notAttached', { name: file.name, status: res.status }))
  }
  return json.id
}

/** A message's text and attachments resolved, so it can wait to be sent without what it came from */
export async function settle(accountId: string, written: OutgoingMail): Promise<OutgoingMail> {
  const mail = cleanOutgoing(written)
  const attachments: OutgoingAttachment[] = []
  for (const a of mail.attachments) {
    if (a.kind === 'file') attachments.push(a)
    else {
      const r = await attachment(accountId, a)
      attachments.push({
        kind: 'file',
        name: r.filename as string,
        type: (r.contentType as string) || 'application/octet-stream',
        data: new Uint8Array(r.content as Buffer)
      })
    }
  }
  return { ...mail, attachments }
}
