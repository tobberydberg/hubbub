import { app } from 'electron'
import { ImapFlow, type MessageStructureObject } from 'imapflow'
import { isAddedMail, type SmtpSettings } from '@shared/mail'
import {
  MAX_INVITATION_FOLDERS,
  sameImapServer,
  type ImapConfig,
  type ImapInvitation,
  type ImapSettings,
  type ImapTestResult,
  type MailSender
} from '@shared/ipc'
import { sameMailDomain } from './mail-hosts'
import { decryptSecret, encryptSecret, readJson, writeJson, type SecretKeeper } from './storage'
import { mt } from './i18n'

// The mail server (IMAP) Hubbub reads, for those who don't use Nextcloud Mail: its settings, and meeting
// invitations and suggested contacts read from it. For those, the mailbox is opened read-only (EXAMINE),
// so nothing in it changes: mails stay unread. Mail (mail-imap.ts) uses the same settings, with SMTP to
// send. The passwords are kept like the app passwords, encrypted with the system's keychain, and never go
// to the window.

const FILE = 'imap.json'

type Secret = { value: string; encrypted: boolean }

interface Stored extends ImapSettings {
  password?: Secret
  /** Sending's own password, when it has one */
  smtpPassword?: Secret
  /**
   * The server for sending ("host:port") the mail password is also used for although it's in another
   * domain than the mail server: the one saved while the mail password was typed. Not there at all in
   * settings saved before this was kept, whose server for sending stays as it was.
   */
  smtpReuse?: string
  /** Before more folders could be chosen: the one folder */
  folder?: string
}

const load = (): Record<string, Stored> => {
  const all = readJson<Record<string, Stored>>(FILE, {})
  for (const s of Object.values(all)) {
    if (!Array.isArray(s.folders)) s.folders = [s.folder || 'INBOX']
    delete s.folder
  }
  return all
}

export function getImapSettings(accountId: string): ImapConfig | null {
  const s = load()[accountId]
  if (!s) return null
  const { password, smtpPassword, smtpReuse: _, ...settings } = s
  return { ...settings, hasPassword: !!password, hasSmtpPassword: !!smtpPassword }
}

/**
 * Saves the settings; `password` undefined keeps the stored one, for the same server only, and so does
 * `smtpPassword` for sending
 */
export async function setImapSettings(
  accountId: string,
  settings: ImapSettings,
  password?: string,
  smtpPassword?: string
): Promise<void> {
  // Encrypted before the file is read: nothing changes it between here and writing it
  const typed = password !== undefined ? await encryptSecret(password) : undefined
  const typedSmtp = smtpPassword !== undefined ? await encryptSecret(smtpPassword) : undefined
  const all = load()
  const next = clean(settings)
  const before = all[accountId]
  const smtpKept =
    before?.smtpPassword && before.smtp && next.smtp && sameSmtpServer(before.smtp, next.smtp)
      ? before.smtpPassword
      : undefined
  const smtpReuse = reuseFor(before, next, password !== undefined)
  if (next.smtp && !next.smtp.ownPassword && !sameMailDomain(next, next.smtp.host) && !smtpReuse)
    throw new Error(mt('polish2.imap.reuseRefused'))
  all[accountId] = {
    ...next,
    smtpReuse,
    password: typed ?? stored(accountId, next),
    smtpPassword: !next.smtp?.ownPassword ? undefined : (typedSmtp ?? smtpKept)
  }
  if (next.smtp?.ownPassword && !all[accountId].smtpPassword)
    throw new Error(mt('polish2.imap.enterSendingPassword'))
  writeJson(FILE, all)
  changedListeners.forEach((fn) => fn(accountId))
}

/** The mail servers' passwords, read at startup */
export const imapSecrets: SecretKeeper = {
  secrets: () => encryptedIn(load()).map((p) => p.value),
  replace(old, fresh) {
    const all = load()
    const found = encryptedIn(all).filter((p) => p.value === old)
    if (!found.length) return
    for (const p of found) p.value = fresh
    writeJson(FILE, all)
  }
}

const encryptedIn = (all: Record<string, Stored>): Secret[] =>
  Object.values(all)
    .flatMap((s) => [s.password, s.smtpPassword])
    .filter((p): p is Secret => !!p?.encrypted)

const changedListeners: ((accountId: string) => void)[] = []

/** Calls back when an account's mail server settings change (so open connections are made again) */
export function onImapSettingsChanged(fn: (accountId: string) => void): void {
  changedListeners.push(fn)
}

const sameSmtpServer = (a: SmtpSettings, b: SmtpSettings): boolean =>
  a.host.trim().toLowerCase() === b.host.trim().toLowerCase() &&
  Number(a.port) === Number(b.port) &&
  a.security === b.security &&
  a.username.trim() === b.username.trim()

const smtpKey = (s: SmtpSettings): string => `${s.host.trim().toLowerCase()}:${Number(s.port)}`

/**
 * The server for sending in another domain that the mail password may go to: the one being saved while
 * the mail password is typed, or the one this was settled for before ('' for none)
 */
function reuseFor(before: Stored | undefined, next: ImapSettings, typed: boolean): string {
  if (!next.smtp || next.smtp.ownPassword) return ''
  const key = smtpKey(next.smtp)
  if (typed) return key
  if (!before?.password || !sameImapServer(before, next)) return ''
  if (before.smtpReuse === key) return key
  // Saved before this was kept: its server for sending stays as it was
  if (before.smtpReuse === undefined && before.smtp && smtpKey(before.smtp) === key) return key
  return ''
}

/** Whether the stored mail password may be used for this server for sending without being typed again */
function mayReuse(s: Stored, smtp: SmtpSettings): boolean {
  if (sameMailDomain(s, smtp.host)) return true
  const key = smtpKey(smtp)
  if (s.smtpReuse !== undefined) return s.smtpReuse === key
  return !!s.smtp && smtpKey(s.smtp) === key
}

/** The stored password, when these settings are where it was given for */
function stored(accountId: string, settings: ImapSettings): Secret {
  const s = load()[accountId]
  if (!s?.password) throw new Error(mt('polish2.common.enterPassword'))
  if (!sameImapServer(s, settings)) throw new Error(mt('polish2.common.enterPasswordAgain'))
  return s.password
}

/** The mail accounts added in Hubbub (see ADDED_MAIL) that have settings */
export const addedMailKeys = (): string[] => Object.keys(load()).filter((id) => isAddedMail(id))

export function removeImapSettings(accountId: string): void {
  const all = load()
  delete all[accountId]
  writeJson(FILE, all)
  changedListeners.forEach((fn) => fn(accountId))
}

function clean(s: ImapSettings): ImapSettings {
  const port = Math.round(Number(s.port))
  if (!s.host.trim() || /[\s/]/.test(s.host.trim())) throw new Error(mt('polish2.imap.invalidHost'))
  if (!(port > 0 && port < 65536)) throw new Error(mt('polish2.common.invalidPort'))
  if (!['tls', 'starttls', 'none'].includes(s.security)) throw new Error(mt('polish2.imap.invalidSecurity'))
  const email = s.email?.trim()
  if (email && !/^[^\s@]+@[^\s@]+$/.test(email)) throw new Error(mt('polish2.imap.invalidEmail'))
  return {
    host: s.host.trim(),
    port,
    security: s.security,
    username: s.username.trim(),
    folders: cleanFolders(s.folders),
    ...(email ? { email } : {}),
    ...(s.name?.trim() ? { name: s.name.trim() } : {}),
    // A server for sending without a name is none: the form keeps its other fields when the name is cleared
    ...(s.smtp?.host?.trim() ? { smtp: cleanSmtp(s.smtp) } : {}),
    ...(s.saveSent === false ? { saveSent: false } : {})
  }
}

function cleanSmtp(s: SmtpSettings): SmtpSettings {
  const port = Math.round(Number(s.port))
  if (!s.host.trim() || /[\s/]/.test(s.host.trim())) throw new Error(mt('polish2.imap.invalidHostSending'))
  if (!(port > 0 && port < 65536)) throw new Error(mt('polish2.imap.invalidPortSending'))
  if (!['tls', 'starttls', 'none'].includes(s.security))
    throw new Error(mt('polish2.imap.invalidSecuritySending'))
  return {
    host: s.host.trim(),
    port,
    security: s.security,
    username: (s.username ?? '').trim(),
    ownPassword: !!s.ownPassword
  }
}

function cleanFolders(folders: unknown): string[] {
  const list = Array.isArray(folders) ? folders : []
  const clean = [...new Set(list.filter((f): f is string => typeof f === 'string').map((f) => f.trim()))]
    .filter(Boolean)
    .slice(0, MAX_INVITATION_FOLDERS)
  return clean.length ? clean : ['INBOX']
}

/**
 * How a message is remembered as looked at: its folder's UIDVALIDITY and its UID, with the folder in front for
 * any but INBOX (INBOX's were the only ones before, without it)
 */
const messageId = (folder: string, validity: string, uid: number): string =>
  `${folder.toUpperCase() === 'INBOX' ? '' : `${folder}/`}${validity}:${uid}`

/** Why a connection dropped, which says more than the command it failed ("Connection not available") */
export const dropped = new WeakMap<ImapFlow, Error>()

export function imapClient(s: ImapSettings, password: string): ImapFlow {
  const c = new ImapFlow({
    host: s.host,
    port: s.port,
    secure: s.security === 'tls',
    // Plain connections only when chosen; STARTTLS is required then, not just tried
    doSTARTTLS: s.security === 'starttls' ? true : s.security === 'none' ? false : undefined,
    auth: { user: s.username, pass: password },
    tls: { rejectUnauthorized: true, servername: s.host },
    // Who is connecting, for the mail server's log: Hubbub, not the library it uses (the default)
    clientInfo: { name: 'Hubbub', version: app.getVersion(), vendor: false, 'support-url': false },
    logger: false,
    disableAutoIdle: true,
    connectionTimeout: 20_000,
    greetingTimeout: 15_000,
    socketTimeout: 60_000
  })
  // A dropped or timed-out connection fails the command in progress, which reports it. The client also
  // emits it as an event, which must be listened to: unheard, Node treats it as an uncaught exception
  // and the app shows an error dialog.
  c.on('error', (err: Error) => {
    dropped.set(c, err)
    console.warn('[imap]', err.message)
  })
  return c
}

function credentials(accountId: string): { settings: ImapSettings; password: string } {
  const s = load()[accountId]
  if (!s?.password) throw new Error(mt('polish2.imap.notSetUp'))
  const { password, smtpPassword: _, ...settings } = s
  return { settings, password: decrypt(password) }
}

/**
 * Where and how to send mail: the SMTP settings, with the user name and password to sign in with.
 * Settings being tried come with the password typed for them and the mail server's user name in the form
 * (`mailUsername`): while mail is first set up nothing is stored yet, and both come from the form only.
 */
export function smtpCredentials(
  accountId: string,
  smtp?: SmtpSettings,
  newPassword?: string,
  mailUsername?: string
): { smtp: SmtpSettings; username: string; password: string } {
  const s = load()[accountId]
  const kept = s?.password ? s : undefined
  if (!kept && newPassword === undefined) throw new Error(mt('polish2.imap.notSetUp'))
  const settings = smtp ?? kept?.smtp
  if (!settings) throw new Error(mt('polish2.imap.sendingNotSetUp'))
  let password: string
  if (newPassword !== undefined) password = newPassword
  else if (!kept) throw new Error(mt('polish2.imap.notSetUp'))
  else if (settings.ownPassword) {
    if (kept.smtpPassword && kept.smtp && sameSmtpServer(kept.smtp, settings))
      password = decrypt(kept.smtpPassword)
    else throw new Error(mt('polish2.imap.enterSendingPassword'))
  }
  // The mail password goes only to the mail server's own domain, or to the server for sending it was
  // typed for: never to one the window just names
  else if (mayReuse(kept, settings)) password = decrypt(kept.password as Secret)
  else throw new Error(mt('polish2.imap.reuseRefused'))
  // The user name in the form counts with the password typed for it; a stored password keeps its own
  const typedFor = newPassword !== undefined ? mailUsername?.trim() : undefined
  return { smtp: settings, username: settings.username || typedFor || kept?.username || '', password }
}

/** The mail server's settings and password, for the filter server (ManageSieve) with the same login */
export const imapCredentials = credentials

const decrypt = (s: Secret): string => decryptSecret(s.value, s.encrypted)

/** A mail server's error in words; `sending`: the server for sending's (SMTP) */
export const describeImapError = (err: unknown, sending = false): string => describe(err, sending)

const describe = (err: unknown, sending = false): string => {
  const e = err as { authenticationFailed?: boolean; code?: string; responseText?: string; message?: string }
  const said = (key: 'notFound' | 'refused' | 'noAnswer' | 'stopped' | 'certificate'): string =>
    mt(`polish2.imap.${key}${sending ? 'Sending' : ''}`)
  if (e?.authenticationFailed) return mt('polish2.imap.authFailed')
  if (e?.code === 'ENOTFOUND') return said('notFound')
  if (e?.code === 'ECONNREFUSED') return said('refused')
  if (e?.code === 'ETIMEDOUT' || e?.code === 'CONNECT_TIMEOUT') return said('noAnswer')
  if (e?.code === 'ETIMEOUT') return said('stopped')
  if (e?.code && /CERT|SELF_SIGNED|UNABLE_TO_VERIFY/.test(e.code)) return said('certificate')
  return e?.responseText || e?.message || String(err)
}

/**
 * Tries the settings (with a new password, or the stored one): connects, signs in and opens the
 * folders read-only. Lists the folders for choosing.
 */
export async function testImap(
  accountId: string,
  settings: ImapSettings,
  password?: string
): Promise<ImapTestResult> {
  let s: ImapSettings
  try {
    s = clean(settings)
  } catch (err) {
    return { ok: false, error: describe(err) }
  }
  let pass: string
  try {
    pass = password ?? decrypt(stored(accountId, s))
  } catch (err) {
    return { ok: false, error: describe(err) }
  }
  const c = imapClient(s, pass)
  try {
    await c.connect()
    const list = (await c.list()).filter((f) => !f.flags?.has('\\Noselect'))
    const folders = list.map((f) => f.path)
    const delimiter = list.find((f) => f.delimiter)?.delimiter
    for (const folder of s.folders) {
      try {
        const lock = await c.getMailboxLock(folder, { readOnly: true })
        lock.release()
      } catch (err) {
        return { ok: false, folders, delimiter, error: `${folder}: ${describe(dropped.get(c) ?? err)}` }
      }
    }
    return { ok: true, folders, delimiter }
  } catch (err) {
    return { ok: false, error: describe(dropped.get(c) ?? err) }
  } finally {
    await c.logout().catch(() => c.close())
  }
}

/** The calendar parts of a message: text/calendar and .ics attachments, also in forwarded mails */
function calendarParts(
  node: MessageStructureObject | undefined,
  out: { part: string; method?: string }[] = []
) {
  if (!node) return out
  const type = node.type?.toLowerCase() ?? ''
  const name = String(node.parameters?.name ?? node.dispositionParameters?.filename ?? '').toLowerCase()
  if (
    type === 'text/calendar' ||
    type === 'application/ics' ||
    (type === 'application/octet-stream' && name.endsWith('.ics'))
  ) {
    out.push({ part: node.part || '1', method: node.parameters?.method })
  }
  for (const child of node.childNodes ?? []) calendarParts(child, out)
  return out
}

const lower = (list: { address?: string }[] | undefined): string[] =>
  (list ?? []).map((a) => a.address?.toLowerCase()).filter((a): a is string => !!a)

/** The values of a header in the header lines fetched, in the order they're in the message */
export function headerValues(headers: Buffer | undefined, name: string): string[] {
  if (!headers) return []
  const lines = headers.toString('utf8').replace(/\r?\n[ \t]+/g, ' ')
  const out: string[] = []
  for (const line of lines.split(/\r?\n/)) {
    const at = line.indexOf(':')
    if (at > 0 && line.slice(0, at).trim().toLowerCase() === name) out.push(line.slice(at + 1).trim())
  }
  return out
}

async function text(stream: NodeJS.ReadableStream | undefined): Promise<string> {
  if (!stream) return ''
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * Invitations in the chosen folders from the last days, leaving out the messages already handled (`skip`, as
 * returned in `id`). At most `limit` messages are read per folder and check.
 */
export async function imapInvitations(
  accountId: string,
  opts: { sinceDays: number; skip: string[]; limit?: number }
): Promise<ImapInvitation[]> {
  const { settings, password } = credentials(accountId)
  const c = imapClient(settings, password)
  const found: ImapInvitation[] = []
  const skip = new Set(opts.skip)
  try {
    await c.connect()
    for (const folder of settings.folders) {
      const lock = await c.getMailboxLock(folder, { readOnly: true })
      try {
        const mailbox = c.mailbox
        const validity = mailbox && typeof mailbox === 'object' ? String(mailbox.uidValidity) : '0'
        const since = new Date(Date.now() - opts.sinceDays * 86_400_000)
        const uids = ((await c.search({ since }, { uid: true })) || [])
          .filter((uid) => !skip.has(messageId(folder, validity, uid)))
          .sort((a, b) => b - a)
          .slice(0, opts.limit ?? 300)
        if (!uids.length) continue

        // First find the messages with calendar parts, then read those parts (one command at a time)
        const candidates: {
          uid: number
          to: string[]
          from: string[]
          sender?: string
          auth: string[]
          subject?: string
          date?: number
          parts: { part: string; method?: string }[]
        }[] = []
        for await (const msg of c.fetch(
          uids.join(','),
          { uid: true, bodyStructure: true, envelope: true, headers: ['authentication-results'] },
          { uid: true }
        )) {
          const from = lower(msg.envelope?.from)
          const sender = lower(msg.envelope?.sender)[0]
          candidates.push({
            uid: msg.uid,
            from,
            // Mail servers fill Sender in with From when there is none
            ...(sender && !from.includes(sender) ? { sender } : {}),
            auth: headerValues(msg.headers, 'authentication-results'),
            to: [...(msg.envelope?.to ?? []), ...(msg.envelope?.cc ?? [])]
              .map((a) => a.address?.toLowerCase())
              .filter((a): a is string => !!a),
            subject: msg.envelope?.subject,
            date: msg.envelope?.date ? new Date(msg.envelope.date).getTime() : undefined,
            parts: calendarParts(msg.bodyStructure)
          })
        }
        for (const m of candidates) {
          const parts = []
          for (const p of m.parts) {
            const { content } = await c.download(String(m.uid), p.part, { uid: true })
            const ics = await text(content)
            const method = (p.method ?? /^METHOD:(\w+)/im.exec(ics)?.[1] ?? '').toUpperCase()
            parts.push({ method, ics })
          }
          found.push({
            id: messageId(folder, validity, m.uid),
            folder,
            subject: m.subject,
            date: m.date,
            to: m.to,
            from: m.from,
            ...(m.sender ? { sender: m.sender } : {}),
            auth: m.auth,
            parts
          })
        }
      } finally {
        lock.release()
      }
    }
    // Oldest first, so that a later update or cancellation has the last word (also across folders)
    return found.sort((a, b) => (a.date ?? 0) - (b.date ?? 0))
  } catch (err) {
    throw new Error(describe(dropped.get(c) ?? err))
  } finally {
    await c.logout().catch(() => c.close())
  }
}

/**
 * Who sent you mail lately, from the inbox: each address with its name and how many mails it sent, the
 * most mails first. Only the senders are read (the envelope), and nothing in the mailbox changes.
 */
export async function imapSenders(
  accountId: string,
  opts: { sinceDays: number; limit?: number }
): Promise<MailSender[]> {
  const { settings, password } = credentials(accountId)
  const c = imapClient(settings, password)
  const senders = new Map<string, MailSender>()
  try {
    await c.connect()
    const lock = await c.getMailboxLock('INBOX', { readOnly: true })
    try {
      const since = new Date(Date.now() - opts.sinceDays * 86_400_000)
      const uids = ((await c.search({ since }, { uid: true })) || [])
        .sort((a, b) => b - a)
        .slice(0, opts.limit ?? 3000)
      if (uids.length) {
        for await (const msg of c.fetch(uids.join(','), { uid: true, envelope: true }, { uid: true })) {
          const from = msg.envelope?.from?.[0]
          const address = from?.address?.toLowerCase()
          if (!address) continue
          const when = msg.envelope?.date ? new Date(msg.envelope.date).getTime() : 0
          const known = senders.get(address)
          if (known) {
            known.count++
            if (when > known.last) {
              known.last = when
              if (from?.name) known.name = from.name
            }
          } else senders.set(address, { address, name: from?.name || undefined, count: 1, last: when })
        }
      }
    } finally {
      lock.release()
    }
    return [...senders.values()].sort((a, b) => b.count - a.count || b.last - a.last)
  } catch (err) {
    throw new Error(describe(dropped.get(c) ?? err))
  } finally {
    await c.logout().catch(() => c.close())
  }
}
