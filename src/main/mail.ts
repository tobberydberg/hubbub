import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import { promises as fs, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  isAddedMail,
  type MailBody,
  type MailQuery,
  type MailSource,
  type OutgoingMail,
  type SmtpSettings
} from '@shared/mail'
import { getAccount, getCredentials } from './accounts'
import { saveToDownloads } from './downloads'
import { safeFileName } from './file-name'
import { opensInApp } from './open-file'
import { openIn } from './open-with'
import { accountSession, authHeaders, buildUrl, davUpload, ocsRequest } from './http'
import { discover, parsePresetServer } from './mail-discover'
import {
  imapCopy,
  imapCreateFolder,
  imapDeleteFolder,
  imapEmpty,
  imapFind,
  imapFolders,
  imapList,
  imapMarkAllRead,
  imapMove,
  imapRemove,
  imapRenameFolder,
  imapSetFlags,
  imapThread
} from './mail-imap'
import {
  forgetLaterOf,
  schedule,
  scheduledAction,
  scheduledOf,
  snooze,
  snoozedOf,
  unsnooze
} from './mail-later'
import { getImapSettings, removeImapSettings } from './imap'
import { offlineClear } from './offline'
import {
  imapLabelCount,
  imapLabelRead,
  imapLabels,
  imapQuota,
  imapRelabel,
  imapSetLabelColors,
  ncMailTags
} from './mail-labels'
import {
  autocryptOffer,
  exportPublic,
  importKeys,
  keepAutocrypt,
  keepSigner,
  listKeys,
  removeKey,
  securityStatus,
  unlockKey,
  forgetPassphrases,
  setKeyProtection,
  keepFound,
  uploadToNextcloud
} from './mail-keys'
import { keepAttachments, keptAttachment, parseMessage, safeHtml } from './mail-parse'
import { keepFiles, outboxDrop, outboxKeep, outboxOpen, outboxSend, restoreFiles } from './mail-offline'
import { inspectSecure, senderOf } from './mail-protect'
import { lookupKey } from './mail-lookup'
import { fetchSignaturePicture } from './signature-pictures'
import { headerValue, parseHeaders, secureKindOf, splitMessage } from './mail-secure-mime'
import { convert } from 'html-to-text'
import {
  ncUpload,
  saveDraft,
  sendMail,
  sendReceipt,
  smtpMaxSize,
  sourceOf,
  testSmtp,
  unsubscribe
} from './mail-send'
import { mt } from './i18n'

// Mail's requests from the window. Messages are read here from the mail server, or from Nextcloud Mail as
// they came, so both are shown the same way; the window does the rest of Nextcloud Mail itself.

type Handle = <A extends unknown[], R>(channel: string, fn: (...args: A) => R | Promise<R>) => void

const uids = (list: unknown): number[] =>
  (Array.isArray(list) ? list : []).map(Number).filter((n) => Number.isInteger(n) && n > 0)

const str = (v: unknown, what: string): string => {
  if (typeof v !== 'string' || !v) throw new Error(`Missing ${what}`)
  return v
}

/** Only these flags are set from the window */
const flags = (list: unknown): string[] =>
  (Array.isArray(list) ? list : []).filter(
    (f): f is string =>
      typeof f === 'string' && /^(\\(Seen|Flagged|Answered|Deleted|Draft)|\$?[\w.-]{1,64})$/.test(f)
  )

/** A label's keyword from the window: an atom, as for flags (none of the server's own) */
const keyword = (v: unknown): string => {
  if (typeof v !== 'string' || !/^\$?[\w.-]{1,64}$/.test(v)) throw new Error('Not a label')
  return v
}

function source(v: unknown): MailSource {
  const s = v as MailSource
  if (
    s?.kind === 'imap' &&
    typeof s.folder === 'string' &&
    Number.isInteger(s.uid) &&
    (s.account === undefined || isAddedMail(s.account))
  )
    return s
  if (s?.kind === 'nextcloud' && Number.isInteger(s.id)) return s
  if (s?.kind === 'graph' && typeof s.ms === 'string' && typeof s.id === 'string' && s.id.length < 512)
    return s
  throw new Error(mt('polish2.common.unknownMessage'))
}

/** Saves into the user's Nextcloud files, as "name (1).ext" when the name is taken; the path */
async function saveToNextcloud(accountId: string, key: string, id: string, folder: string): Promise<string> {
  const a = keptAttachment(key, id)
  const account = getAccount(accountId)
  if (!account) throw new Error(mt('polish2.common.unknownAccount'))
  const name = safeFileName(a.name)
  const dot = name.lastIndexOf('.')
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
  const base = folder.replace(/\/+$/, '')
  for (let n = 0; n < 50; n++) {
    const path = `${base}/${n ? `${stem} (${n})${ext}` : name}`
    const data = a.content.buffer.slice(
      a.content.byteOffset,
      a.content.byteOffset + a.content.length
    ) as ArrayBuffer
    const r = await davUpload(getCredentials(accountId), account.userId, path, data, a.type)
    if (r.ok) return path
    if (r.status !== 412) throw new Error(r.error || `HTTP ${r.status}`)
  }
  throw new Error(mt('polish2.mail.tooManyNamesFolder'))
}

/** Where the copies of attachments opened from a message are, until Hubbub quits */
const openedDir = (): string => join(app.getPath('temp'), 'hubbub-mail')

/** Removes the copies of opened attachments: when Hubbub starts (after a crash) and when it quits */
export function clearOpenedAttachments(): void {
  try {
    rmSync(openedDir(), { recursive: true, force: true })
  } catch (err) {
    console.warn('[mail] opened attachments', err)
  }
}

/**
 * Opens an attachment in its app, from a copy in the temporary folder. Only documents, pictures, sound,
 * video, archives and plain text are; anything else (a program, a script, a shortcut) is to be saved.
 */
async function openAttachment(key: string, id: string, appId?: string): Promise<string | null> {
  const a = keptAttachment(key, id)
  const name = safeFileName(a.name)
  if (!opensInApp(name)) throw new Error(mt('polish2.mail.notOpenedHere'))
  const dir = join(openedDir(), randomUUID())
  await fs.mkdir(dir, { recursive: true, mode: 0o700 })
  const path = join(dir, name)
  await fs.writeFile(path, a.content, { mode: 0o600 })
  // In the app chosen when it's one the system lists for the kind, else the default app
  return openIn(path, typeof appId === 'string' ? appId : undefined)
}

/**
 * Reads a message: opened (decrypted, its signature checked) when it's signed or encrypted. Encrypted S/MIME
 * mail that the sender didn't sign may have been changed on the way, so nothing is loaded from the internet
 * for it.
 */
async function readMessage(
  accountId: string,
  src: MailSource,
  remote: boolean,
  smimeOnServer = false
): Promise<MailBody> {
  const raw = await sourceOf(accountId, src)
  if (smimeOnServer && src.kind === 'nextcloud') {
    const kind = secureKindOf(headerValue(parseHeaders(splitMessage(raw).head), 'content-type'))
    if (kind?.startsWith('smime')) {
      try {
        return await readOnServer(accountId, src.id, raw, remote)
      } catch (err) {
        console.warn('[mail] server S/MIME', err)
        // Read here instead, with the keys on this computer
      }
    }
  }
  const { inner, security } = await inspectSecure(raw)
  const unproven = security.encryption?.protocol === 'smime' && security.encryption.authenticated === false
  const body = await parseMessage(inner, { remote: remote && !unproven })
  if (security.signature || security.encryption) body.security = security
  const offer = await autocryptOffer(raw, senderOf(raw)).catch(() => null)
  if (offer) body.autocrypt = { email: offer.emails[0], fingerprint: offer.fingerprint }
  return body
}

/** Text as HTML paragraphs */
const textHtml = (text: string): string =>
  text
    .split(/\r?\n/)
    .map((l) =>
      l.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string)
    )
    .map((l) => `<div>${l || '<br>'}</div>`)
    .join('')

/**
 * An S/MIME message of a Nextcloud Mail account opened by Nextcloud Mail, with the certificates kept on the
 * server: its text and attachments as Nextcloud Mail gives them, and what it says of the signature
 */
async function readOnServer(accountId: string, id: number, raw: Buffer, remote: boolean): Promise<MailBody> {
  const creds = getCredentials(accountId)
  const res = await ocsRequest(creds, {
    accountId,
    method: 'GET',
    path: `/index.php/apps/mail/api/messages/${Math.round(id)}/body`,
    timeoutMs: 120_000
  })
  const d = res.data as {
    body?: string
    hasHtmlBody?: boolean
    attachments?: { id: string; fileName?: string | null; mime?: string; size?: number }[]
    smime?: { isSigned?: boolean; signatureIsValid?: boolean | null; isEncrypted?: boolean }
  } | null
  if (!res.ok || !d || typeof d.body !== 'string')
    throw new Error(res.error || mt('polish2.mail.ncCouldNotOpen'))
  const base = await parseMessage(raw, { remote: false })
  const files = new Map<string, { name: string; type: string; content: Buffer }>()
  const attachments: MailBody['attachments'] = []
  let total = 0
  for (const a of d.attachments ?? []) {
    const url = buildUrl(
      creds.serverUrl,
      `/index.php/apps/mail/api/messages/${Math.round(id)}/attachment/${encodeURIComponent(a.id)}`
    )
    const r = await accountSession(accountId).fetch(url, {
      headers: { ...authHeaders(creds), Accept: '*/*' }
    })
    if (!r.ok) continue
    const content = Buffer.from(await r.arrayBuffer())
    total += content.length
    if (total > 50 * 1024 * 1024) break
    const key = String(attachments.length)
    const name = a.fileName || `attachment-${attachments.length + 1}`
    const type = a.mime || 'application/octet-stream'
    files.set(key, { name, type, content })
    attachments.push({ id: key, name, type, size: content.length, inline: false })
  }
  const html = d.hasHtmlBody ? d.body : textHtml(d.body)
  const valid = d.smime?.signatureIsValid === true
  const safe = await safeHtml(html, remote && (!d.smime?.isEncrypted || valid))
  return {
    ...base,
    key: keepAttachments(files),
    html: safe.html,
    text: d.hasHtmlBody ? convert(d.body, { wordwrap: false }) : d.body,
    plain: !d.hasHtmlBody,
    attachments,
    remoteContent: safe.remote,
    calendar: [],
    security: {
      ...(d.smime?.isEncrypted
        ? {
            encryption: {
              protocol: 'smime' as const,
              status: 'decrypted' as const,
              byServer: true,
              authenticated: valid,
              message: mt('polish2.mail.decryptedByServer')
            }
          }
        : {}),
      ...(d.smime?.isSigned
        ? {
            signature: {
              protocol: 'smime' as const,
              status: valid ? ('valid' as const) : ('untrusted' as const),
              message: valid
                ? 'Nextcloud Mail checked the signature: it is correct and the certificate is trusted.'
                : 'Nextcloud Mail couldn’t confirm the signature: it doesn’t match, or the server doesn’t trust the certificate.'
            }
          }
        : {})
    }
  }
}

export function registerMailIpc(handle: Handle): void {
  handle('mail:folders', (accountId: string) => imapFolders(accountId))
  handle(
    'mail:list',
    (
      accountId: string,
      folder: string,
      opts: {
        offset: number
        before?: number
        after?: number
        oldest?: boolean
        limit: number
        query?: MailQuery
      }
    ) =>
      imapList(accountId, str(folder, 'folder'), {
        offset: Math.max(0, Number(opts?.offset) || 0),
        ...(Number(opts?.before) > 0 ? { before: Math.floor(Number(opts.before)) } : {}),
        ...(Number(opts?.after) > 0 ? { after: Math.floor(Number(opts.after)) } : {}),
        ...(opts?.oldest ? { oldest: true } : {}),
        limit: Math.min(200, Math.max(1, Number(opts?.limit) || 50)),
        query: opts?.query
      })
  )
  handle('mail:thread', (accountId: string, folder: string, uid: number) =>
    imapThread(accountId, str(folder, 'folder'), Number(uid))
  )
  handle(
    'mail:body',
    (accountId: string, src: MailSource, opts: { remote: boolean; smimeOnServer?: boolean }) =>
      readMessage(accountId, source(src), !!opts?.remote, !!opts?.smimeOnServer)
  )
  handle('mail:source', async (accountId: string, src: MailSource) => {
    const raw = await sourceOf(accountId, source(src))
    return raw.toString('utf8')
  })
  handle('mail:saveEml', async (accountId: string, src: MailSource, name: string) =>
    saveToDownloads(
      accountId,
      `${(name || 'message').slice(0, 120)}.eml`,
      await sourceOf(accountId, source(src))
    )
  )
  handle('mail:attachment', async (key: string, id: string, to: 'data' | 'downloads') => {
    const a = keptAttachment(key, id)
    if (to === 'downloads') return saveToDownloads('', a.name, a.content)
    return new Uint8Array(a.content)
  })
  handle('mail:openAttachment', (key: string, id: string, appId?: string) => openAttachment(key, id, appId))
  handle('mail:keepFiles', (accountId: string, bodyKey: string, key: string, ids: string[], date?: number) =>
    getAccount(accountId)
      ? keepFiles(
          accountId,
          str(bodyKey, 'message'),
          str(key, 'key'),
          Array.isArray(ids) ? ids.map(String) : [],
          Number(date) || undefined
        )
      : []
  )
  handle('mail:restoreFiles', (accountId: string, bodyKey: string, ids: string[]) =>
    restoreFiles(accountId, str(bodyKey, 'message'), Array.isArray(ids) ? ids.map(String) : [])
  )
  handle('mail:outboxKeep', (accountId: string, id: string, mail: OutgoingMail) => {
    // A server's, or an added mail account's (kept under its own id)
    if (!getAccount(accountId) && !(isAddedMail(accountId) && getImapSettings(accountId)))
      throw new Error(mt('polish2.common.unknownAccount'))
    return outboxKeep(accountId, str(id, 'message'), mail)
  })
  handle('mail:outboxSend', (accountId: string, id: string) => outboxSend(accountId, str(id, 'message')))
  handle('mail:outboxOpen', (accountId: string, id: string) => outboxOpen(accountId, str(id, 'message')))
  handle('mail:outboxDrop', (accountId: string, id: string) => outboxDrop(accountId, str(id, 'message')))
  handle(
    'mail:setFlags',
    (accountId: string, folder: string, list: number[], change: { add?: string[]; remove?: string[] }) =>
      imapSetFlags(accountId, str(folder, 'folder'), uids(list), {
        add: flags(change?.add),
        remove: flags(change?.remove)
      })
  )
  handle('mail:move', (accountId: string, folder: string, list: number[], to: string) =>
    imapMove(accountId, str(folder, 'folder'), uids(list), str(to, 'folder'))
  )
  handle('mail:copy', (accountId: string, folder: string, list: number[], to: string) =>
    imapCopy(accountId, str(folder, 'folder'), uids(list), str(to, 'folder'))
  )
  handle('mail:remove', (accountId: string, folder: string, list: number[]) =>
    imapRemove(accountId, str(folder, 'folder'), uids(list))
  )
  handle('mail:find', (accountId: string, folder: string, ids: string[]) =>
    imapFind(
      accountId,
      str(folder, 'folder'),
      (Array.isArray(ids) ? ids : []).filter((i) => typeof i === 'string')
    )
  )
  handle('mail:createFolder', (accountId: string, path: string) =>
    imapCreateFolder(accountId, str(path, 'name'))
  )
  handle('mail:renameFolder', (accountId: string, path: string, to: string) =>
    imapRenameFolder(accountId, str(path, 'folder'), str(to, 'name'))
  )
  handle('mail:deleteFolder', (accountId: string, path: string) =>
    imapDeleteFolder(accountId, str(path, 'folder'))
  )
  handle('mail:markAllRead', (accountId: string, folder: string) =>
    imapMarkAllRead(accountId, str(folder, 'folder'))
  )
  handle('mail:emptyFolder', (accountId: string, folder: string) =>
    imapEmpty(accountId, str(folder, 'folder'))
  )
  handle('mail:send', (accountId: string, mail: OutgoingMail) => sendMail(accountId, mail))
  handle(
    'mail:saveDraft',
    (accountId: string, mail: OutgoingMail, replaces?: { folder: string; uid: number }) =>
      saveDraft(accountId, mail, replaces)
  )
  handle('mail:schedule', (accountId: string, mail: OutgoingMail, sendAt: number) => {
    const at = Number(sendAt)
    if (!(at > Date.now() - 60_000) || at > Date.now() + 366 * 86_400_000)
      throw new Error(mt('polish2.mail.withinAYear'))
    return schedule(accountId, mail, at)
  })
  handle('mail:scheduled', (accountId: string) => scheduledOf(accountId))
  handle('mail:scheduledAction', (id: string, action: 'send' | 'cancel') =>
    scheduledAction(str(id, 'message'), action === 'send' ? 'send' : 'cancel')
  )
  handle('mail:snooze', (accountId: string, folder: string, list: number[], until: number) =>
    snooze(accountId, str(folder, 'folder'), uids(list), Number(until))
  )
  handle('mail:unsnooze', (accountId: string, list: number[]) => unsnooze(accountId, uids(list)))
  handle('mail:snoozed', (accountId: string) => snoozedOf(accountId))
  handle('mail:sendReceipt', (accountId: string, src: MailSource, from: { email: string; name?: string }) =>
    sendReceipt(accountId, source(src), from)
  )
  handle('mail:unsubscribe', (url: string) => unsubscribe(str(url, 'address')))
  handle('mail:signaturePicture', (url: string) => fetchSignaturePicture(str(url, 'address')))
  handle(
    'mail:ncUpload',
    (accountId: string, file: { name: string; type: string; data?: Uint8Array; key?: string; id?: string }) =>
      ncUpload(accountId, file)
  )
  handle('mail:saveToNextcloud', (accountId: string, key: string, id: string, folder: string) =>
    saveToNextcloud(accountId, key, id, typeof folder === 'string' ? folder : '/')
  )
  handle('mail:discover', (email: string) => discover(String(email)))
  // Only a development build tests against a local server (the app as shipped uses the providers' own)
  handle('mail:presetServer', () =>
    app.isPackaged ? null : parsePresetServer(process.env.HUBBUB_MAIL_PRESET_SERVER)
  )
  handle('mail:forgetAdded', (accountId: string) => {
    if (!isAddedMail(accountId)) throw new Error(mt('polish2.common.unknownAccount'))
    removeImapSettings(accountId)
    forgetLaterOf(accountId)
    offlineClear(accountId)
  })
  handle('mail:smtpSize', (accountId: string) => smtpMaxSize(String(accountId)))
  handle('mail:labels', (accountId: string) => imapLabels(accountId))
  handle(
    'mail:setLabelColors',
    (accountId: string, change: { set?: Record<string, string>; remove?: string[] }) =>
      imapSetLabelColors(accountId, {
        set: change?.set && typeof change.set === 'object' ? change.set : {},
        remove: Array.isArray(change?.remove) ? change.remove.map(String) : []
      })
  )
  handle('mail:labelCount', (accountId: string, label: string) => imapLabelCount(accountId, keyword(label)))
  handle('mail:relabel', (accountId: string, from: string, to: string | null, job: string) =>
    imapRelabel(accountId, keyword(from), to === null ? null : keyword(to), String(job))
  )
  handle('mail:labelRead', (accountId: string, label: string) => imapLabelRead(accountId, keyword(label)))
  handle('mail:quota', (accountId: string) => imapQuota(accountId))
  handle('mail:ncTags', (accountId: string) => ncMailTags(accountId))
  handle('mailKeys:list', () => listKeys())
  handle(
    'mailKeys:import',
    (
      files: { name: string; data: Uint8Array }[],
      password: string | undefined,
      mine: string[],
      keep?: boolean
    ) =>
      importKeys(
        files,
        typeof password === 'string' ? password : undefined,
        Array.isArray(mine) ? mine.map(String) : [],
        !!keep
      )
  )
  handle('mailKeys:unlock', (id: string, passphrase: string) =>
    unlockKey(str(id, 'key'), String(passphrase ?? ''))
  )
  handle('mailKeys:forgetPassphrases', () => forgetPassphrases())
  handle('mailKeys:setProtection', (id: string, passphrase: string, keep: boolean) =>
    setKeyProtection(str(id, 'key'), String(passphrase ?? ''), !!keep)
  )
  handle('mailKeys:lookup', (email: string, sources: string[]) =>
    lookupKey(str(email, 'address'), (Array.isArray(sources) ? sources : []).map(String).slice(0, 10))
  )
  handle('mailKeys:keepFound', (armored: string, email: string) =>
    keepFound(str(armored, 'key'), str(email, 'address'))
  )
  handle(
    'mailKeys:uploadToNextcloud',
    (
      accountId: string,
      from: { keyId: string } | { files: { name: string; data: Uint8Array }[]; password?: string }
    ) => uploadToNextcloud(accountId, from)
  )
  handle('mailKeys:remove', (id: string) => removeKey(str(id, 'key')))
  handle('mailKeys:exportPublic', (id: string) => exportPublic(str(id, 'key')))
  handle('mailKeys:status', (from: string, recipients: string[]) =>
    securityStatus(String(from ?? ''), (Array.isArray(recipients) ? recipients : []).map(String))
  )
  handle('mailKeys:keepSigner', (signerData: string, email: string) =>
    keepSigner(str(signerData, 'certificate'), str(email, 'address'))
  )
  handle('mailKeys:keepAutocrypt', async (accountId: string, src: MailSource) => {
    const raw = await sourceOf(accountId, source(src))
    const offer = await autocryptOffer(raw, senderOf(raw))
    if (!offer) throw new Error(mt('polish2.mail.noOfferedKey'))
    keepAutocrypt(offer)
  })
  handle('mail:testSmtp', (accountId: string, smtp: SmtpSettings, password?: string, mailUsername?: string) =>
    testSmtp(accountId, smtp, password, typeof mailUsername === 'string' ? mailUsername : undefined)
  )
}
