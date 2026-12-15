import { t } from '@renderer/i18n'
import type { QueryValue } from '@shared/ipc'
import {
  isAddedMail,
  type MailAccountInfo,
  type MailAddress,
  type MailBody,
  type MailFolder,
  type MailFolderRole,
  type MailIdentity,
  type MailLabelSet,
  type MailQuery,
  type MailQuota,
  type MailSource,
  type MailSummary,
  type OutgoingAttachment,
  type OutgoingMail,
  type SecurityStatus
} from '@shared/mail'
import { nextcloudFilter } from '@renderer/lib/mail-query'
import { labelKeyword } from '@renderer/lib/mail-folders'
import { cleanColor } from '@renderer/lib/mail-labels'
import { oldestFirst, OLDEST_CAP, type MailListOrder, type ReadThrough } from '@renderer/lib/mail-list-view'
import { usePrefs } from '@renderer/store/prefs'
import { useMail } from '@renderer/store/mail'
import { graphMailBackend } from './mail-graph'
import { addedMailBackend, addedShown } from './mail-added'
import { mailboxChanged, syncMailbox } from './mail-sync'

// Mail's ways to the mail: Nextcloud Mail (its web API on the user's server), the mail server itself
// (IMAP and SMTP, done by the main process), Microsoft accounts (Graph, see mail-graph) and mail accounts
// added in Hubbub (each a mail server of its own, see mail-added). All look the same to the rest of Hubbub.

export type MailBackendKind = 'nextcloud' | 'imap' | 'graph' | 'added'

/** Mail read and sent by the main process (the server's mail server, or an added account's) */
export const onMailServer = (kind: MailBackendKind): boolean => kind === 'imap' || kind === 'added'

/** Where a draft is kept: in Nextcloud Mail (before it goes to Drafts), or in the Drafts folder */
export type DraftRef =
  | { kind: 'nextcloud'; id: number }
  /** `account`: an added mail account's Drafts */
  | { kind: 'imap'; folder: string; uid: number; account?: string }
  /** In a Microsoft account's Drafts: the mail account ("ms:<account>") and the message */
  | { kind: 'graph'; account: string; id: string }

/** A message to send, with what Nextcloud Mail needs besides */
export interface Sending extends OutgoingMail {
  /** The account and address to send from */
  account: string
  identity: MailIdentity
  /** The draft it was written in, which goes away when it's sent */
  draft?: DraftRef
}

export interface ScheduledItem {
  id: string
  account: string
  subject: string
  to: MailAddress[]
  sendAt: number
  error?: string
  /** Why it hasn't been sent yet, while Hubbub keeps trying by itself */
  waiting?: string
  retryAt?: number
}

export interface MailBackend {
  kind: MailBackendKind
  accounts(): Promise<MailAccountInfo[]>
  folders(account: string): Promise<MailFolder[]>
  /** Brings the server's copy of a folder up to date (Nextcloud Mail keeps one) */
  refresh(folder: MailFolder): Promise<void>
  /** Newest first, or (`order`) oldest first */
  list(
    folder: MailFolder,
    cursor: string | undefined,
    query: MailQuery | null,
    order?: MailListOrder
  ): Promise<{
    messages: MailSummary[]
    next?: string
    total?: number
    /** Found among the mail kept on this computer (searching offline) */
    kept?: boolean
  }>
  thread(m: MailSummary): Promise<MailSummary[]>
  body(m: MailSummary, remote: boolean): Promise<MailBody>
  source(m: MailSummary): MailSource
  setFlags(
    ms: MailSummary[],
    change: Partial<Record<'seen' | 'flagged' | 'answered' | 'forwarded' | 'junk' | 'mdnSent', boolean>>
  ): Promise<void>
  setLabel(ms: MailSummary[], keyword: string, on: boolean): Promise<void>
  move(ms: MailSummary[], to: MailFolder): Promise<void>
  /** Copies (mail server accounts only) */
  copy?(ms: MailSummary[], to: MailFolder): Promise<void>
  /** Deletes for good */
  remove(ms: MailSummary[]): Promise<void>
  /** Messages in a folder with these Message-IDs (to take a move back) */
  find(folder: MailFolder, messageIds: string[]): Promise<MailSummary[]>
  /** The folder for a role, made when the account has none */
  ensureRole(account: string, role: MailFolderRole): Promise<MailFolder>
  createFolder(account: string, path: string): Promise<void>
  renameFolder(folder: MailFolder, path: string): Promise<void>
  deleteFolder(folder: MailFolder): Promise<void>
  markAllRead(folder: MailFolder): Promise<void>
  emptyFolder(folder: MailFolder): Promise<void>
  send(mail: Sending): Promise<void>
  saveDraft(mail: Sending, previous?: DraftRef): Promise<DraftRef | null>
  /** Nextcloud Mail keeps drafts to itself until this puts them in Drafts */
  storeDraft?(ref: DraftRef): Promise<void>
  deleteDraft(ref: DraftRef): Promise<void>
  schedule(mail: Sending, at: number): Promise<void>
  scheduled(): Promise<ScheduledItem[]>
  /** Sends a scheduled message now, or takes it back to edit */
  scheduledAction(item: ScheduledItem, action: 'send' | 'cancel'): Promise<OutgoingMail | null>
  snooze(ms: MailSummary[], until: number): Promise<void>
  unsnooze(ms: MailSummary[]): Promise<void>
  sendReceipt(m: MailSummary, from: MailAddress): Promise<void>
  /** Suggestions for an address being typed, besides the contacts */
  suggest?(term: string): Promise<MailAddress[]>
  /** What signing and encrypting can use for a message from this address to these people */
  securityStatus(identity: MailIdentity, recipients: string[]): Promise<SecurityStatus>
  /** Which kinds of protection it can send: both locally, or S/MIME through Nextcloud Mail */
  sends: { pgp: boolean; smime: boolean }
  // Labels, managed (see sync/mail-labels.ts), and how full the mailbox is
  /** A mail account's labels, with their colours, and counts where they're cheap to know */
  labels?(account: string): Promise<MailLabelSet>
  /** Makes a label, before any message has it; its keyword */
  createLabel?(account: string, name: string, color: string): Promise<string>
  setLabelColor?(account: string, keyword: string, color: string): Promise<void>
  /** Renames a label, on its messages too (`job` tells how far it is); its keyword now */
  renameLabel?(account: string, keyword: string, name: string, color: string, job: string): Promise<string>
  /** Takes a label away, from its messages too */
  deleteLabel?(account: string, keyword: string, job: string): Promise<void>
  /** How many messages have a label; null when the server can't say cheaply */
  labelCount?(account: string, keyword: string): Promise<number | null>
  /** Marks all mail with a label read */
  labelRead?(account: string, keyword: string): Promise<void>
  /** How full the mailbox is; null when the server doesn't say */
  quota?(account: string): Promise<MailQuota | null>
}

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** A message to send as the mail server takes it: from the address chosen, without what's Hubbub's own */
export const toOutgoing = (mail: Sending): OutgoingMail => ({
  from: { email: mail.identity.email, ...(mail.identity.name ? { name: mail.identity.name } : {}) },
  ...(mail.identity.replyTo ? { replyTo: mail.identity.replyTo } : {}),
  to: mail.to,
  cc: mail.cc,
  bcc: mail.bcc,
  subject: mail.subject,
  ...(mail.html ? { html: mail.html } : {}),
  text: mail.text,
  ...(mail.messageId ? { messageId: mail.messageId } : {}),
  ...(mail.inReplyTo ? { inReplyTo: mail.inReplyTo } : {}),
  ...(mail.references ? { references: mail.references } : {}),
  attachments: mail.attachments,
  ...(mail.receipt ? { receipt: true } : {}),
  ...(mail.security && (mail.security.sign || mail.security.encrypt) ? { security: mail.security } : {})
})

// Nextcloud Mail

interface NcMessage {
  databaseId: number
  uid?: number
  subject?: string
  dateInt?: number
  flags?: Record<string, boolean>
  /** A list, or (once tagged) an object of them by id */
  tags?: NcTag[] | Record<string, NcTag>
  from?: { label?: string; email?: string }[]
  to?: { label?: string; email?: string }[]
  cc?: { label?: string; email?: string }[]
  mailboxId: number
  messageId?: string
  inReplyTo?: string | null
  references?: string[] | string | null
  threadRootId?: string | null
  previewText?: string | null
  /** Has a calendar invitation (iMIP) in it */
  imipMessage?: boolean
}

/** Folders read through for oldest on top (see oldestFirst) */
const readThrough = new Map<string, ReadThrough>()

interface NcTag {
  id?: number
  imapLabel: string
  displayName?: string
  color?: string
}

const tagsOf = (m: NcMessage): NcTag[] =>
  Array.isArray(m.tags) ? m.tags : m.tags && typeof m.tags === 'object' ? Object.values(m.tags) : []

interface NcAccount {
  id: number
  name: string
  emailAddress: string
  signature?: string | null
  smimeCertificateId?: number | null
  draftsMailboxId?: number | null
  sentMailboxId?: number | null
  trashMailboxId?: number | null
  archiveMailboxId?: number | null
  snoozeMailboxId?: number | null
  junkMailboxId?: number | null
  aliases?: {
    id: number
    name?: string | null
    alias: string
    signature?: string | null
    smimeCertificateId?: number | null
  }[]
}

interface NcMailbox {
  databaseId: number
  name: string
  delimiter?: string | null
  specialUse?: string[]
  attributes?: string[]
  unread?: number
  /** Someone else's mailbox, or a public one (Nextcloud Mail reads it from the server's namespaces) */
  shared?: boolean
  mailboxes?: NcMailbox[]
}

const MAIL = '/index.php/apps/mail/api'

class NcError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
  }
}

async function nc<T>(
  accountId: string,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  opts: { query?: Record<string, QueryValue>; body?: Record<string, unknown>; timeoutMs?: number } = {}
): Promise<T> {
  const res = await window.hubbub.ocs<T>({ accountId, method, path: `${MAIL}${path}`, ...opts })
  if (!res.ok) {
    const data = res.data as { message?: string; data?: { message?: string } } | null
    const why = data?.message || data?.data?.message || res.error || `HTTP ${res.status}`
    throw new NcError(res.status === 404 ? t('notices:mailApi.notAvailable') : why, res.status)
  }
  return res.data as T
}

/** Nextcloud Mail answers some requests as {status, data} */
const unwrap = <T>(r: unknown): T => {
  const x = r as { data?: T } | null
  return (x && typeof x === 'object' && 'data' in x ? x.data : r) as T
}

const ncAddress = (list: { label?: string; email?: string }[] | undefined): MailAddress[] =>
  (list ?? [])
    .filter((a) => !!a.email)
    .map((a) => ({ email: a.email as string, ...(a.label && a.label !== a.email ? { name: a.label } : {}) }))

/** Nextcloud Mail's previews of encoded mail can come out as quoted-printable runs: left out then */
const cleanPreview = (p: string | null | undefined): string | undefined => {
  if (!p) return undefined
  const text = p.replace(/\s+/g, ' ').trim()
  return (text.match(/=[0-9A-F]{2}/g)?.length ?? 0) > text.length / 12 ? undefined : text.slice(0, 200)
}

function ncSummary(m: NcMessage, account: string): MailSummary {
  const f = m.flags ?? {}
  const refs = Array.isArray(m.references)
    ? m.references
    : typeof m.references === 'string'
      ? (m.references.match(/<[^>\s]+>/g) ?? [])
      : []
  return {
    id: String(m.databaseId),
    folder: String(m.mailboxId),
    account,
    ...(m.messageId ? { messageId: m.messageId } : {}),
    ...(m.inReplyTo ? { inReplyTo: m.inReplyTo } : {}),
    references: refs,
    ...(m.threadRootId ? { threadRoot: m.threadRootId } : {}),
    subject: m.subject ?? '',
    from: ncAddress(m.from),
    to: ncAddress(m.to),
    cc: ncAddress(m.cc),
    date: (m.dateInt ?? 0) * 1000,
    seen: !!f.seen,
    flagged: !!f.flagged,
    answered: !!f.answered,
    forwarded: !!f.forwarded,
    draft: !!f.draft,
    hasAttachments: !!f.hasAttachments,
    ...(cleanPreview(m.previewText) ? { preview: cleanPreview(m.previewText) } : {}),
    labels: tagsOf(m).map((t) => t.imapLabel),
    mdnSent: !!f.$mdnsent,
    important: !!f.important,
    ...(m.imipMessage ? { invitation: true } : {})
  }
}

const NC_TAGS = {
  $label1: 'important',
  $label2: 'work',
  $label3: 'personal',
  $label4: 'toDo',
  $label5: 'later'
} as const

/** Nextcloud Mail's tags by keyword, as seen on messages: their names, in the language shown */
const learnedTags = new Map<string, string>()
export const ncTagNames = {
  keys: (): string[] => [...new Set([...Object.keys(NC_TAGS), ...learnedTags.keys()])],
  has: (label: string): boolean => learnedTags.has(label) || Object.hasOwn(NC_TAGS, label),
  /** As the server names it, when it was seen on a message; else Nextcloud Mail's usual name for it */
  get: (label: string): string | undefined =>
    learnedTags.get(label) ??
    (Object.hasOwn(NC_TAGS, label)
      ? t(`notices:mailApi.tags.${NC_TAGS[label as keyof typeof NC_TAGS]}`)
      : undefined),
  set: (label: string, name: string): void => void learnedTags.set(label, name)
}

/** Nextcloud Mail's tags as seen (on messages or its page), by keyword: their ids and colours */
const ncTagInfo = new Map<string, { id?: number; color?: string }>()
const learnTag = (tag: NcTag): void => {
  if (tag.displayName) ncTagNames.set(tag.imapLabel, tag.displayName)
  const known = ncTagInfo.get(tag.imapLabel)
  ncTagInfo.set(tag.imapLabel, {
    id: tag.id ?? known?.id,
    color: tag.color ?? known?.color
  })
}

const ROLE_FIELDS: [MailFolderRole, keyof NcAccount][] = [
  ['drafts', 'draftsMailboxId'],
  ['sent', 'sentMailboxId'],
  ['trash', 'trashMailboxId'],
  ['archive', 'archiveMailboxId'],
  ['snoozed', 'snoozeMailboxId'],
  ['junk', 'junkMailboxId']
]

const ROLE_FOLDER_NAMES: Record<MailFolderRole, string> = {
  inbox: 'INBOX',
  drafts: 'Drafts',
  sent: 'Sent',
  trash: 'Trash',
  archive: 'Archive',
  snoozed: 'Snoozed',
  junk: 'Junk'
}

const hasRecipients = (m: OutgoingMail): boolean => m.to.length + m.cc.length + m.bcc.length > 0

/** A search with a label, as Nextcloud Mail takes it: by the tag's id */
const withTag = (filter: string, label: string | undefined): string => {
  const id = label ? ncTagInfo.get(label)?.id : undefined
  return id ? [filter, `tags:${id}`].filter(Boolean).join(' ') : filter
}

function nextcloudBackend(accountId: string): MailBackend {
  let accounts: NcAccount[] = []
  const folderLists = new Map<string, MailFolder[]>()
  const accountOf = (id: string): NcAccount | undefined => accounts.find((a) => String(a.id) === id)

  const loadAccounts = async (): Promise<NcAccount[]> => {
    accounts = await nc<NcAccount[]>(accountId, 'GET', '/accounts')
    return accounts
  }

  const folders = async (account: string): Promise<MailFolder[]> => {
    if (!accounts.length) await loadAccounts()
    const acc = accountOf(account)
    const data = await nc<{ mailboxes: NcMailbox[] }>(accountId, 'GET', '/mailboxes', {
      query: { accountId: Number(account) }
    })
    const flat: NcMailbox[] = []
    const walk = (list: NcMailbox[]): void => {
      for (const m of list) {
        flat.push(m)
        if (m.mailboxes?.length) walk(m.mailboxes)
      }
    }
    walk(data.mailboxes ?? [])
    const roles = new Map<number, MailFolderRole>()
    for (const [role, field] of ROLE_FIELDS) {
      const id = acc?.[field]
      if (typeof id === 'number') roles.set(id, role)
    }
    const list = flat.map((m): MailFolder => {
      const special = (m.specialUse ?? []).map((s) => s.toLowerCase())
      const shared = m.shared === true
      // Someone else's Inbox or Sent isn't yours, whatever the server marks it
      const role =
        roles.get(m.databaseId) ??
        (shared
          ? undefined
          : special.includes('inbox') || m.name.toUpperCase() === 'INBOX'
            ? 'inbox'
            : (['sent', 'drafts', 'trash', 'junk', 'archive'] as MailFolderRole[]).find((r) =>
                special.includes(r)
              ))
      return {
        id: String(m.databaseId),
        account,
        path: m.name,
        delimiter: m.delimiter || '.',
        ...(role ? { role } : {}),
        ...(shared ? { shared } : {}),
        unread: m.unread ?? 0,
        selectable: !(m.attributes ?? []).some((a) => a.toLowerCase() === '\\noselect')
      }
    })
    folderLists.set(account, list)
    return list
  }

  const sync = async (folder: MailFolder, init = false): Promise<void> => {
    // With what's already known, shared with the other parts that ask, and a folder Mail hasn't copied
    // yet copied first: see api/mail-sync.ts
    const r = await syncMailbox(accountId, Number(folder.id), { init })
    if (!r.ok)
      throw new NcError(
        r.status === 404 ? t('notices:mailApi.notAvailable') : r.error || `HTTP ${r.status}`,
        r.status
      )
  }

  const each = async (ms: MailSummary[], fn: (m: MailSummary) => Promise<unknown>): Promise<void> => {
    const failed: string[] = []
    let next = 0
    await Promise.all(
      Array.from({ length: Math.min(4, ms.length) }, async () => {
        while (next < ms.length) {
          const m = ms[next++]
          try {
            await fn(m)
          } catch (err) {
            failed.push(errorText(err))
          }
        }
      })
    )
    if (failed.length) throw new Error(failed[0])
  }

  /** A tag's id in Nextcloud Mail, read from its page when it hasn't been seen yet */
  const tagId = async (keyword: string): Promise<number> => {
    let id = ncTagInfo.get(keyword)?.id
    if (!id) {
      for (const tag of (await window.hubbub.mail.ncTags(accountId).catch(() => null)) ?? []) learnTag(tag)
      id = ncTagInfo.get(keyword)?.id
    }
    if (!id) throw new Error(t('notices:mailApi.notAvailable'))
    return id
  }

  /** Attachments as Nextcloud Mail takes them: uploaded ones by id, files by path, messages by id */
  const attachments = async (list: OutgoingAttachment[]): Promise<Record<string, unknown>[]> => {
    const out: Record<string, unknown>[] = []
    // Files go up to Nextcloud Mail one by one: the composer counts them
    const uploads = list.filter((a) => a.kind === 'file' || a.kind === 'cached').length
    let done = 0
    const counted = (): void => {
      if (!uploads) return
      useMail.setState((s) => {
        if (s.compose?.sending) s.compose.progress = { sent: done, total: uploads, files: true }
      })
    }
    counted()
    for (const a of list) {
      if (a.kind === 'file' || a.kind === 'cached') {
        done++
        counted()
      }
      if (a.kind === 'nextcloud') out.push({ type: 'cloud', fileName: a.path })
      else if (a.kind === 'message' && a.source.kind === 'nextcloud')
        out.push({ type: 'message', id: a.source.id })
      else if (a.kind === 'file')
        out.push({ type: 'local', id: await window.hubbub.mail.ncUpload(accountId, a) })
      else if (a.kind === 'cached')
        out.push({
          type: 'local',
          id: await window.hubbub.mail.ncUpload(accountId, {
            name: a.name,
            type: a.type,
            key: a.key,
            id: a.id
          })
        })
    }
    return out
  }

  const message = async (mail: Sending): Promise<Record<string, unknown>> => {
    const sec = mail.security
    if (sec?.protocol === 'pgp' && (sec.sign || sec.encrypt)) throw new Error(t('notices:mailApi.noPgp'))
    const smime = sec?.protocol === 'smime'
    if (smime && sec.sign && !mail.identity.ncSmimeCertificateId)
      throw new Error(t('notices:mailApi.noSmimeCertificate', { email: mail.identity.email }))
    return {
      accountId: Number(mail.account),
      ...(mail.identity.aliasId ? { aliasId: mail.identity.aliasId } : {}),
      subject: mail.subject,
      bodyPlain: mail.text,
      bodyHtml: mail.html ?? null,
      editorBody: mail.html ?? mail.text,
      isHtml: !!mail.html,
      smimeSign: !!(smime && sec.sign),
      smimeEncrypt: !!(smime && sec.encrypt),
      ...(smime && mail.identity.ncSmimeCertificateId
        ? { smimeCertificateId: mail.identity.ncSmimeCertificateId }
        : {}),
      isPgpMime: false,
      to: mail.to.map((a) => ({ label: a.name ?? a.email, email: a.email })),
      cc: mail.cc.map((a) => ({ label: a.name ?? a.email, email: a.email })),
      bcc: mail.bcc.map((a) => ({ label: a.name ?? a.email, email: a.email })),
      attachments: await attachments(mail.attachments),
      ...(mail.inReplyTo ? { inReplyToMessageId: mail.inReplyTo } : {}),
      requestMdn: !!mail.receipt
    }
  }

  const outbox = async (mail: Sending, sendAt?: number): Promise<number> => {
    const body = await message(mail)
    const created = unwrap<{ id?: number }>(
      await nc(accountId, 'POST', '/outbox', {
        body: {
          ...body,
          ...(mail.draft?.kind === 'nextcloud' ? { draftId: mail.draft.id } : {}),
          ...(sendAt ? { sendAt: Math.floor(sendAt / 1000) } : {})
        },
        timeoutMs: 120_000
      })
    )
    if (typeof created?.id !== 'number') throw new Error(t('notices:mailApi.notTaken'))
    return created.id
  }

  const backend: MailBackend = {
    kind: 'nextcloud',
    sends: { pgp: false, smime: true },
    async securityStatus(identity, recipients) {
      // Nextcloud Mail signs and encrypts with the certificates kept on the server
      const certs = unwrap<{ emailAddress?: string; hasKey?: boolean }[]>(
        await nc(accountId, 'GET', '/smime/certificates').catch(() => [])
      )
      const known = new Set(
        (Array.isArray(certs) ? certs : []).map((c) => (c.emailAddress ?? '').toLowerCase())
      )
      const sign = !!identity.ncSmimeCertificateId
      return {
        sign: { pgp: false, smime: sign },
        drafts: { pgp: false, smime: sign },
        recipients: recipients.map((email) => ({ email, pgp: false, smime: known.has(email.toLowerCase()) }))
      }
    },
    async accounts() {
      return (await loadAccounts()).map((a) => ({
        id: String(a.id),
        email: a.emailAddress,
        name: a.name,
        identities: [
          {
            id: 'account',
            name: a.name,
            email: a.emailAddress,
            ...(a.signature ? { signature: a.signature } : {}),
            ...(a.smimeCertificateId ? { ncSmimeCertificateId: a.smimeCertificateId } : {})
          },
          ...(a.aliases ?? []).map((al) => ({
            id: String(al.id),
            name: al.name || a.name,
            email: al.alias,
            aliasId: al.id,
            ...(al.signature ? { signature: al.signature } : {}),
            ...(al.smimeCertificateId ? { ncSmimeCertificateId: al.smimeCertificateId } : {})
          }))
        ]
      }))
    },
    folders,
    refresh: (folder) => sync(folder),
    async list(folder, cursor, query, order) {
      const page = async (from: string | undefined, limit: number) => {
        const ask = (): Promise<NcMessage[]> =>
          nc<NcMessage[]>(accountId, 'GET', '/messages', {
            query: {
              mailboxId: Number(folder.id),
              limit,
              view: 'singleton',
              ...(from ? { cursor: Number(from) } : {}),
              ...(query ? { filter: withTag(nextcloudFilter(query), query.label) } : {})
            },
            timeoutMs: 60_000
          })
        let list: NcMessage[]
        try {
          list = await ask()
        } catch (err) {
          if (!(err instanceof NcError) || ![409, 412, 428].includes(err.status)) throw err
          await sync(folder, true)
          list = await ask()
        }
        for (const m of list) for (const tag of tagsOf(m)) learnTag(tag)
        const messages = list.map((m) => ncSummary(m, folder.account))
        const last = list[list.length - 1]
        return { messages, ...(list.length >= limit && last?.dateInt ? { next: String(last.dateInt) } : {}) }
      }
      // Nextcloud Mail lists newest first only (its own setting decides): oldest on top reads it through
      if (order === 'oldest')
        return oldestFirst(
          readThrough,
          `${accountId}|${folder.id}|${nextcloudFilter(query)}`,
          cursor,
          (c) => page(c, 100),
          {
            page: 40,
            cap: OLDEST_CAP
          }
        )
      return page(cursor, 40)
    },
    async thread(m) {
      const list = await nc<NcMessage[]>(accountId, 'GET', `/messages/${m.id}/thread`)
      return list.map((x) => ncSummary(x, m.account)).sort((a, b) => a.date - b.date)
    },
    body: (m, remote) =>
      window.hubbub.mail.body(
        accountId,
        { kind: 'nextcloud', id: Number(m.id) },
        { remote, smimeOnServer: usePrefs.getState().mailSmimeWhere[accountId] === 'server' }
      ),
    source: (m) => ({ kind: 'nextcloud', id: Number(m.id) }),
    async setFlags(ms, change) {
      const flags: Record<string, boolean> = {}
      if (change.seen !== undefined) flags.seen = change.seen
      if (change.flagged !== undefined) flags.flagged = change.flagged
      if (change.answered !== undefined) flags.answered = change.answered
      if (change.forwarded !== undefined) flags.forwarded = change.forwarded
      if (change.junk !== undefined) {
        flags.$junk = change.junk
        flags.$notjunk = !change.junk
      }
      if (change.mdnSent !== undefined) flags.$mdnsent = change.mdnSent
      await each(ms, (m) => nc(accountId, 'PUT', `/messages/${m.id}/flags`, { body: { flags } }))
    },
    async setLabel(ms, keyword, on) {
      if (!ms.length) return
      /** A label made in Nextcloud Mail, which gives it its keyword */
      const make = async (name: string): Promise<string> => {
        const tag = unwrap<{ imapLabel?: string; displayName?: string }>(
          await nc(accountId, 'POST', '/tags', { body: { displayName: name, color: '#5c7fbd' } })
        )
        if (!tag?.imapLabel) throw new Error(t('notices:mailApi.labelNotMade'))
        ncTagNames.set(tag.imapLabel, tag.displayName ?? name)
        return tag.imapLabel
      }
      let label = on && !ncTagNames.has(keyword) ? await make(keyword) : keyword
      const change = (m: MailSummary): Promise<unknown> =>
        nc(accountId, on ? 'PUT' : 'DELETE', `/messages/${m.id}/tags/${encodeURIComponent(label)}`)
      try {
        await change(ms[0])
      } catch (err) {
        // Nextcloud Mail makes its usual labels the first time its page opens: until then, here
        if (!on || !(err instanceof NcError) || err.status !== 403) throw err
        label = await make(ncTagNames.get(keyword) ?? keyword)
        await change(ms[0])
      }
      await each(ms.slice(1), change)
    },
    async move(ms, to) {
      try {
        await each(ms, (m) =>
          nc(accountId, 'POST', `/messages/${m.id}/move`, { body: { destFolderId: Number(to.id) } })
        )
      } finally {
        mailboxChanged(accountId, Number(to.id))
      }
    },
    async remove(ms) {
      await each(ms, (m) => nc(accountId, 'DELETE', `/messages/${m.id}`))
    },
    async find(folder, messageIds) {
      await sync(folder).catch(() => undefined)
      const ids = new Set(messageIds)
      const list = await nc<NcMessage[]>(accountId, 'GET', '/messages', {
        query: { mailboxId: Number(folder.id), limit: 100, view: 'singleton' }
      })
      return list.filter((m) => m.messageId && ids.has(m.messageId)).map((m) => ncSummary(m, folder.account))
    },
    async ensureRole(account, role) {
      const list = folderLists.get(account) ?? (await folders(account))
      const found = list.find((f) => f.role === role)
      if (found) return found
      const name = ROLE_FOLDER_NAMES[role]
      let folder = list.find((f) => f.path.toLowerCase() === name.toLowerCase())
      if (!folder) {
        await nc(accountId, 'POST', '/mailboxes', { body: { accountId: Number(account), name } })
        folder = (await folders(account)).find((f) => f.path.toLowerCase() === name.toLowerCase())
      }
      if (!folder) throw new Error(t('notices:mailApi.folderNotMade', { name }))
      const field = ROLE_FIELDS.find(([r]) => r === role)?.[1]
      if (field) {
        await nc(accountId, 'PATCH', `/accounts/${account}`, { body: { [field]: Number(folder.id) } })
        await loadAccounts()
      }
      return { ...folder, role }
    },
    async createFolder(account, path) {
      await nc(accountId, 'POST', '/mailboxes', { body: { accountId: Number(account), name: path } })
    },
    async renameFolder(folder, path) {
      await nc(accountId, 'PATCH', `/mailboxes/${folder.id}`, { body: { name: path } })
    },
    async deleteFolder(folder) {
      await nc(accountId, 'DELETE', `/mailboxes/${folder.id}`)
    },
    async markAllRead(folder) {
      await nc(accountId, 'POST', `/mailboxes/${folder.id}/read`)
    },
    async emptyFolder(folder) {
      await nc(accountId, 'POST', `/mailboxes/${folder.id}/clear`, { timeoutMs: 120_000 })
    },
    async send(mail) {
      if (!hasRecipients(mail)) throw new Error(t('notices:mailApi.noRecipients'))
      const id = await outbox(mail)
      const r = await window.hubbub.ocs<{ message?: string; data?: { status?: number }[] }>({
        accountId,
        method: 'POST',
        path: `${MAIL}/outbox/${id}`,
        timeoutMs: 120_000
      })
      if (!r.ok) {
        throw new Error(
          t('notices:mailApi.waitsInOutbox', {
            reason: r.data?.message || r.error || t('notices:mailApi.notSent')
          })
        )
      }
    },
    async saveDraft(mail, previous) {
      const body = await message(mail)
      if (previous?.kind === 'nextcloud') {
        await nc(accountId, 'PUT', `/drafts/${previous.id}`, { body: { ...body, id: previous.id } })
        return previous
      }
      const made = unwrap<{ id?: number }>(await nc(accountId, 'POST', '/drafts', { body }))
      return typeof made?.id === 'number' ? { kind: 'nextcloud', id: made.id } : null
    },
    async storeDraft(ref) {
      if (ref.kind === 'nextcloud') await nc(accountId, 'POST', `/drafts/move/${ref.id}`)
    },
    async deleteDraft(ref) {
      if (ref.kind === 'nextcloud') await nc(accountId, 'DELETE', `/drafts/${ref.id}`).catch(() => undefined)
    },
    async schedule(mail, at) {
      if (!hasRecipients(mail)) throw new Error(t('notices:mailApi.noRecipients'))
      await outbox(mail, at)
    },
    async scheduled() {
      const mine = new Set(accounts.map((a) => a.id))
      const list = unwrap<
        {
          id: number
          accountId: number
          subject?: string
          sendAt?: number | null
          to?: { label?: string; email?: string }[]
          failed?: boolean
        }[]
      >(await nc(accountId, 'GET', '/outbox'))
      return (Array.isArray(list) ? list : [])
        .filter((m) => mine.has(m.accountId))
        .map((m) => ({
          id: String(m.id),
          account: String(m.accountId),
          subject: m.subject ?? '',
          to: ncAddress(m.to),
          sendAt: (m.sendAt ?? 0) * 1000,
          ...(m.failed ? { error: t('notices:mailApi.couldNotSend') } : {})
        }))
    },
    async scheduledAction(item, action) {
      if (action === 'send') {
        await nc(accountId, 'POST', `/outbox/${item.id}`, { timeoutMs: 120_000 })
        return null
      }
      const m = unwrap<{
        subject?: string
        bodyPlain?: string | null
        bodyHtml?: string | null
        isHtml?: boolean
        to?: { label?: string; email?: string }[]
        cc?: { label?: string; email?: string }[]
        bcc?: { label?: string; email?: string }[]
        inReplyToMessageId?: string | null
        smimeSign?: boolean
        smimeEncrypt?: boolean
        requestMdn?: boolean
      }>(await nc(accountId, 'GET', `/outbox/${item.id}`))
      await nc(accountId, 'DELETE', `/outbox/${item.id}`)
      return {
        from: { email: '' },
        to: ncAddress(m.to),
        cc: ncAddress(m.cc),
        bcc: ncAddress(m.bcc),
        subject: m.subject ?? '',
        text: m.bodyPlain ?? '',
        ...(m.isHtml && m.bodyHtml ? { html: m.bodyHtml } : {}),
        // What it answers, and how it was to be signed and encrypted, as Nextcloud Mail kept them
        ...(m.inReplyToMessageId ? { inReplyTo: m.inReplyToMessageId } : {}),
        ...(m.smimeSign || m.smimeEncrypt
          ? { security: { protocol: 'smime' as const, sign: !!m.smimeSign, encrypt: !!m.smimeEncrypt } }
          : {}),
        ...(m.requestMdn ? { receipt: true } : {}),
        attachments: []
      }
    },
    async snooze(ms, until) {
      if (!ms.length) return
      const box = await backend.ensureRole(ms[0].account, 'snoozed')
      await each(ms, (m) =>
        nc(accountId, 'POST', `/messages/${m.id}/snooze`, {
          body: { unixTimestamp: Math.floor(until / 1000), destMailboxId: Number(box.id) }
        })
      )
    },
    async unsnooze(ms) {
      await each(ms, (m) => nc(accountId, 'POST', `/messages/${m.id}/unsnooze`))
    },
    async sendReceipt(m) {
      await nc(accountId, 'POST', `/messages/${m.id}/mdn`)
    },
    async labels() {
      const page = await window.hubbub.mail.ncTags(accountId).catch(() => null)
      for (const tag of page ?? []) learnTag(tag)
      // Without its page: Nextcloud Mail's usual ones and those seen on messages
      const keywords = page ? page.map((x) => x.imapLabel) : ncTagNames.keys()
      return {
        labels: keywords.map((keyword) => ({
          keyword,
          ...(ncTagNames.get(keyword) ? { name: ncTagNames.get(keyword) } : {}),
          ...(cleanColor(ncTagInfo.get(keyword)?.color)
            ? { color: cleanColor(ncTagInfo.get(keyword)?.color) }
            : {})
        })),
        colors: 'server',
        counted: false
      }
    },
    async createLabel(_account, name, color) {
      const tag = unwrap<NcTag>(await nc(accountId, 'POST', '/tags', { body: { displayName: name, color } }))
      if (!tag?.imapLabel) throw new Error(t('notices:mailApi.labelNotMade'))
      learnTag({ ...tag, displayName: tag.displayName ?? name, color: tag.color ?? color })
      return tag.imapLabel
    },
    async setLabelColor(_account, keyword, color) {
      const id = await tagId(keyword)
      const tag = unwrap<NcTag>(
        await nc(accountId, 'PUT', `/tags/${id}`, {
          body: { displayName: ncTagNames.get(keyword) ?? keyword, color }
        })
      )
      learnTag({ ...tag, imapLabel: keyword, color })
    },
    async renameLabel(_account, keyword, name, color) {
      // Nextcloud Mail keeps a tag's keyword: only its name changes, the messages stay as they are
      const id = await tagId(keyword)
      await nc(accountId, 'PUT', `/tags/${id}`, { body: { displayName: name, color } })
      learnTag({ id, imapLabel: keyword, displayName: name, color })
      return keyword
    },
    async deleteLabel(account, keyword) {
      // Off every message of every account of yours, and gone from the list
      const id = await tagId(keyword)
      await nc(accountId, 'DELETE', `/tags/${Number(account)}/delete/${id}`)
      ncTagInfo.delete(keyword)
    },
    labelCount: async () => null,
    async labelRead(account, keyword) {
      const id = await tagId(keyword)
      for (const folder of folderLists.get(account) ?? (await folders(account))) {
        if (!folder.selectable || !folder.unread) continue
        const list = await nc<NcMessage[]>(accountId, 'GET', '/messages', {
          query: { mailboxId: Number(folder.id), limit: 200, filter: `tags:${id} is:unread` }
        }).catch(() => [] as NcMessage[])
        await each(
          list.filter((m) => !m.flags?.seen).map((m) => ncSummary(m, account)),
          (m) => nc(accountId, 'PUT', `/messages/${m.id}/flags`, { body: { flags: { seen: true } } })
        )
      }
    },
    async quota(account) {
      try {
        const q = unwrap<{ usage?: number; limit?: number }>(
          await nc(accountId, 'GET', `/accounts/${Number(account)}/quota`)
        )
        return q && Number(q.limit) > 0 ? { used: Number(q.usage) || 0, limit: Number(q.limit) } : null
      } catch (err) {
        // 501: the mail server doesn't say
        if (err instanceof NcError && (err.status === 501 || err.status === 404)) return null
        throw err
      }
    },
    async suggest(term) {
      const list = await nc<{ label?: string; email?: string | string[] }[]>(
        accountId,
        'GET',
        '/autoComplete',
        {
          query: { term }
        }
      ).catch(() => [])
      return list.flatMap((x) =>
        (Array.isArray(x.email) ? x.email : x.email ? [x.email] : []).map((email) => ({
          email,
          ...(x.label && x.label !== email ? { name: x.label } : {})
        }))
      )
    }
  }
  return backend
}

// The mail server (IMAP and SMTP, in the main process)

const IMAP_FLAGS: Record<string, string> = {
  seen: '\\Seen',
  flagged: '\\Flagged',
  answered: '\\Answered',
  forwarded: '$Forwarded',
  junk: '$Junk',
  mdnSent: '$MDNSent'
}

function imapBackend(accountId: string): MailBackend {
  const api = window.hubbub.mail
  // An added mail account's messages say whose they are (the main process reads them under its id)
  const tag = isAddedMail(accountId) ? { account: accountId } : {}
  const byFolder = (ms: MailSummary[]): Map<string, number[]> => {
    const map = new Map<string, number[]>()
    for (const m of ms) map.set(m.folder, [...(map.get(m.folder) ?? []), Number(m.id)])
    return map
  }
  const cached = new Map<string, MailFolder[]>()
  const folders = async (): Promise<MailFolder[]> => {
    const list = await api.folders(accountId)
    cached.set(accountId, list)
    return list
  }
  const strip = toOutgoing
  const backend: MailBackend = {
    kind: 'imap',
    sends: { pgp: true, smime: true },
    securityStatus: (identity, recipients) => window.hubbub.mailKeys.status(identity.email, recipients),
    async accounts() {
      const cfg = await window.hubbub.imap.get(accountId)
      if (!cfg) return []
      const email = cfg.email || (cfg.username.includes('@') ? cfg.username : '')
      const name = cfg.name || ''
      const extra = usePrefs.getState().mailIdentities[accountId] ?? []
      const own = extra.find((i) => i.id === 'account')
      return [
        {
          id: accountId,
          email,
          name,
          identities: [
            { ...own, id: 'account', name, email },
            ...extra.filter((i) => i.id !== 'account' && i.email)
          ]
        }
      ]
    },
    folders: () => folders(),
    refresh: async () => undefined,
    async list(folder, cursor, query, order) {
      // On from the last message read ("u<UID>"; oldest on top "a<UID>"), not from how many were read: counting skips
      // messages when some were deleted or moved away meanwhile
      const before = Number(/^u(\d+)$/.exec(cursor ?? '')?.[1]) || 0
      const after = Number(/^a(\d+)$/.exec(cursor ?? '')?.[1]) || 0
      const oldest = order === 'oldest'
      const r = await api.list(accountId, folder.id, {
        offset: 0,
        ...(before && !oldest ? { before } : {}),
        ...(after && oldest ? { after } : {}),
        ...(oldest ? { oldest } : {}),
        limit: 50,
        ...(query ? { query } : {})
      })
      return {
        messages: r.messages,
        total: r.total,
        ...(r.next ? { next: `${oldest ? 'a' : 'u'}${r.next}` } : {})
      }
    },
    thread: (m) => api.thread(accountId, m.folder, Number(m.id)),
    body: (m, remote) =>
      api.body(accountId, { kind: 'imap', folder: m.folder, uid: Number(m.id), ...tag }, { remote }),
    source: (m) => ({ kind: 'imap', folder: m.folder, uid: Number(m.id), ...tag }),
    async setFlags(ms, change) {
      const add: string[] = []
      const remove: string[] = []
      for (const [k, v] of Object.entries(change)) {
        if (v === undefined) continue
        ;(v ? add : remove).push(IMAP_FLAGS[k])
        if (k === 'junk') (v ? remove : add).push('$NotJunk')
      }
      for (const [folder, uids] of byFolder(ms)) await api.setFlags(accountId, folder, uids, { add, remove })
    },
    async setLabel(ms, keyword, on) {
      for (const [folder, uids] of byFolder(ms))
        await api.setFlags(accountId, folder, uids, on ? { add: [keyword] } : { remove: [keyword] })
    },
    async move(ms, to) {
      for (const [folder, uids] of byFolder(ms)) await api.move(accountId, folder, uids, to.id)
    },
    async copy(ms, to) {
      for (const [folder, uids] of byFolder(ms)) await api.copy(accountId, folder, uids, to.id)
    },
    async remove(ms) {
      for (const [folder, uids] of byFolder(ms)) await api.remove(accountId, folder, uids)
    },
    async find(folder, messageIds) {
      const uids = await api.find(accountId, folder.id, messageIds)
      return uids.map((uid) => ({
        id: String(uid),
        folder: folder.id,
        account: accountId,
        subject: '',
        from: [],
        to: [],
        cc: [],
        date: 0,
        seen: true,
        flagged: false,
        answered: false,
        forwarded: false,
        draft: false,
        hasAttachments: false,
        labels: []
      }))
    },
    async ensureRole(_account, role) {
      const list = cached.get(accountId) ?? (await folders())
      const found = list.find((f) => f.role === role)
      if (found) return found
      const name = ROLE_FOLDER_NAMES[role]
      const same = list.find((f) => f.path.toLowerCase() === name.toLowerCase())
      if (same) return { ...same, role }
      await api.createFolder(accountId, name)
      const made = (await folders()).find((f) => f.path.toLowerCase() === name.toLowerCase())
      if (!made) throw new Error(t('notices:mailApi.folderNotMade', { name }))
      return { ...made, role }
    },
    createFolder: (_account, path) => api.createFolder(accountId, path),
    renameFolder: (folder, path) => api.renameFolder(accountId, folder.id, path),
    deleteFolder: (folder) => api.deleteFolder(accountId, folder.id),
    markAllRead: (folder) => api.markAllRead(accountId, folder.id),
    emptyFolder: (folder) => api.emptyFolder(accountId, folder.id),
    async send(mail) {
      await api.send(accountId, strip(mail))
      if (mail.draft) await backend.deleteDraft(mail.draft)
    },
    async saveDraft(mail, previous) {
      const r = await api.saveDraft(accountId, strip(mail), previous?.kind === 'imap' ? previous : undefined)
      return r ? { kind: 'imap', ...r, ...tag } : null
    },
    async deleteDraft(ref) {
      if (ref.kind === 'imap') await api.remove(accountId, ref.folder, [ref.uid]).catch(() => undefined)
    },
    async schedule(mail, at) {
      await api.schedule(accountId, strip(mail), at)
      if (mail.draft) await backend.deleteDraft(mail.draft)
    },
    async scheduled() {
      return (await api.scheduled(accountId)).map((s) => ({
        id: s.id,
        account: accountId,
        subject: s.subject,
        to: s.to,
        sendAt: s.sendAt,
        ...(s.error ? { error: s.error } : {}),
        ...(s.waiting ? { waiting: s.waiting, retryAt: s.retryAt } : {})
      }))
    },
    scheduledAction: (item, action) => api.scheduledAction(item.id, action),
    async snooze(ms, until) {
      for (const [folder, uids] of byFolder(ms)) await api.snooze(accountId, folder, uids, until)
    },
    async unsnooze(ms) {
      await api.unsnooze(
        accountId,
        ms.map((m) => Number(m.id))
      )
    },
    sendReceipt: (m, from) =>
      api.sendReceipt(accountId, { kind: 'imap', folder: m.folder, uid: Number(m.id), ...tag }, from),
    ...imapLabelMethods(accountId)
  }
  return backend
}

/**
 * Labels on the mail server: those on messages, read from its folders, with those made here (kept as
 * `mailLabels`, so one not used yet stays); colours on the server where it can keep them (METADATA), else
 * on this computer (`mailLabelColors`)
 */
function imapLabelMethods(accountId: string): Partial<MailBackend> {
  const api = window.hubbub.mail
  const prefs = usePrefs.getState
  const known = (): string[] => prefs().mailLabels[accountId] ?? []
  const keep = (list: string[]): void => {
    const now = known()
    if (list.length !== now.length || list.some((k, i) => k !== now[i]))
      prefs().set({ mailLabels: { ...prefs().mailLabels, [accountId]: list } })
  }
  const localColors = (): Record<string, string> => prefs().mailLabelColors[accountId] ?? {}
  const keepLocal = (change: { set?: Record<string, string>; remove?: string[] }): void => {
    const next = { ...localColors(), ...change.set }
    for (const k of change.remove ?? []) delete next[k]
    prefs().set({ mailLabelColors: { ...prefs().mailLabelColors, [accountId]: next } })
  }
  /** On the server when it keeps colours, else here */
  const colors = async (change: { set?: Record<string, string>; remove?: string[] }): Promise<void> => {
    if (!(await api.setLabelColors(accountId, change))) keepLocal(change)
  }
  return {
    async labels() {
      const scan = await api.labels(accountId)
      const counts = new Map(scan.labels.map((l) => [l.keyword, l.count]))
      const kept = scan.colors ?? localColors()
      // On a server that keeps colours, a label not on any message lives on there; else only here
      const list = [
        ...new Set([
          ...known().filter((k) => counts.has(k) || !scan.colors || k in scan.colors),
          ...scan.labels.map((l) => l.keyword),
          ...Object.keys(scan.colors ?? {})
        ])
      ]
      keep(list)
      return {
        labels: list.map((keyword) => ({
          keyword,
          count: counts.get(keyword) ?? 0,
          ...(kept[keyword] ? { color: kept[keyword] } : {})
        })),
        colors: scan.colors ? 'server' : 'local',
        counted: true
      }
    },
    async createLabel(_account, name, color) {
      const keyword = labelKeyword(name)
      if (!keyword) throw new Error(t('notices:mailApi.labelNotMade'))
      if (!known().includes(keyword)) keep([...known(), keyword])
      await colors({ set: { [keyword]: color } })
      return keyword
    },
    setLabelColor: (_account, keyword, color) => colors({ set: { [keyword]: color } }),
    async renameLabel(_account, keyword, name, color, job) {
      const to = labelKeyword(name)
      if (!to) throw new Error(t('notices:mailApi.labelNotMade'))
      if (to !== keyword) await api.relabel(accountId, keyword, to, job)
      await colors({ set: { [to]: color }, ...(to !== keyword ? { remove: [keyword] } : {}) })
      keep([
        ...new Set(
          known()
            .map((k) => (k === keyword ? to : k))
            .concat(to)
        )
      ])
      return to
    },
    async deleteLabel(_account, keyword, job) {
      await api.relabel(accountId, keyword, null, job)
      await colors({ remove: [keyword] })
      keep(known().filter((k) => k !== keyword))
    },
    labelCount: (_account, keyword) => api.labelCount(accountId, keyword),
    async labelRead(_account, keyword) {
      await api.labelRead(accountId, keyword)
    },
    quota: () => api.quota(accountId)
  }
}

const backends = new Map<string, MailBackend>()

/** The way to a server's mail, as chosen in Settings → Mail */
export function mailBackend(accountId: string, kind: MailBackendKind): MailBackend {
  const key = `${accountId}/${kind}`
  let b = backends.get(key)
  if (!b) {
    b =
      kind === 'nextcloud'
        ? nextcloudBackend(accountId)
        : kind === 'graph'
          ? graphMailBackend(accountId)
          : kind === 'added'
            ? addedMailBackend(
                accountId,
                () => addedShown(accountId),
                (id) => mailBackend(id, 'imap')
              )
            : imapBackend(accountId)
    backends.set(key, b)
  }
  return b
}
