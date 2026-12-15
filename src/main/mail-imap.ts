import type { FetchMessageObject, ImapFlow, MessageEnvelopeObject, SearchObject } from 'imapflow'
import type { MailAddress, MailFolder, MailFolderRole, MailQuery, MailSummary } from '@shared/mail'
import { describeImapError, dropped, imapClient, imapCredentials, onImapSettingsChanged } from './imap'
import { pageOfUids } from './mail-paging'
import {
  decodePreview,
  isEncrypted,
  hasAttachments,
  hasCalendar,
  labelsOf,
  previewPart,
  type StructurePart
} from './mail-preview'
import { mt } from './i18n'

// Mail straight from the mail server (IMAP): folders, messages and changing them. One connection per
// account is kept open while Mail is used (closed after a few idle minutes, or when the settings change),
// and commands on it take turns. Reading a list never marks anything read: folders are opened read-only
// for that.

interface Pooled {
  client: ImapFlow
  key: string
  ready: Promise<void>
  idle?: ReturnType<typeof setTimeout>
}

const pool = new Map<string, Pooled>()
const IDLE_MS = 5 * 60_000

function close(accountId: string): void {
  const p = pool.get(accountId)
  if (!p) return
  pool.delete(accountId)
  if (p.idle) clearTimeout(p.idle)
  void p.client.logout().catch(() => p.client.close())
}

onImapSettingsChanged((accountId) => {
  close(accountId)
  folderCache.delete(accountId)
})

async function connection(accountId: string): Promise<ImapFlow> {
  const { settings, password } = imapCredentials(accountId)
  const key = JSON.stringify([settings.host, settings.port, settings.security, settings.username, password])
  let p = pool.get(accountId)
  if (p && p.key !== key) {
    close(accountId)
    p = undefined
  }
  if (p) {
    // Ready, or broken: one that failed or dropped is made again
    try {
      await p.ready
    } catch {
      // Made again below
    }
    if (!p.client.usable) {
      close(accountId)
      p = undefined
    }
  }
  if (!p) {
    const client = imapClient(settings, password)
    const made: Pooled = { client, key, ready: client.connect() }
    pool.set(accountId, made)
    client.on('close', () => {
      if (pool.get(accountId) !== made) return
      if (made.idle) clearTimeout(made.idle)
      pool.delete(accountId)
    })
    try {
      await made.ready
    } catch (err) {
      if (pool.get(accountId) === made) pool.delete(accountId)
      throw new Error(describeImapError(dropped.get(client) ?? err))
    }
    p = made
  }
  const current = p
  if (current.idle) clearTimeout(current.idle)
  current.idle = setTimeout(() => close(accountId), IDLE_MS)
  return current.client
}

/** Runs commands on the account's connection; once more on a new one when the old one had dropped */
export async function run<T>(accountId: string, fn: (c: ImapFlow) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const c = await connection(accountId)
    try {
      return await fn(c)
    } catch (err) {
      const gone = !c.usable
      if (gone) close(accountId)
      if (gone && attempt === 0) continue
      throw new Error(describeImapError(dropped.get(c) ?? err))
    }
  }
}

/** Runs commands in a folder (opened read-only for only reading) */
export function inFolder<T>(
  accountId: string,
  path: string,
  fn: (c: ImapFlow) => Promise<T>,
  readOnly = false
): Promise<T> {
  return run(accountId, async (c) => {
    const lock = await c.getMailboxLock(path, { readOnly })
    try {
      return await fn(c)
    } finally {
      lock.release()
    }
  })
}

const ROLES: Record<string, MailFolderRole> = {
  '\\Inbox': 'inbox',
  '\\Sent': 'sent',
  '\\Drafts': 'drafts',
  '\\Trash': 'trash',
  '\\Junk': 'junk',
  '\\Archive': 'archive'
}

const folderCache = new Map<string, { at: number; folders: MailFolder[] }>()

/** The folders, with how many messages are unread in each */
export async function imapFolders(accountId: string): Promise<MailFolder[]> {
  const { list, others } = await run(accountId, async (c) => ({
    list: await c.list({ statusQuery: { unseen: true, messages: true } }),
    // Where other people's folders and public ones start, as the server names them (such as "Shared/")
    others: [...(c.namespaces?.other || []), ...(c.namespaces?.shared || [])]
      .map((n) => n.prefix ?? '')
      .filter((prefix) => prefix !== '')
  }))
  const folders = list
    .filter((f) => !f.flags.has('\\NonExistent'))
    .map((f): MailFolder => {
      const shared = others.some((prefix) => f.path.startsWith(prefix) || f.path === prefix.slice(0, -1))
      const role = shared
        ? undefined
        : (f.specialUse && ROLES[f.specialUse]) ||
          (f.path.toUpperCase() === 'INBOX' ? 'inbox' : /^snoozed$/i.test(f.name) ? 'snoozed' : undefined)
      return {
        id: f.path,
        account: accountId,
        path: f.path,
        delimiter: f.delimiter || '/',
        ...(role ? { role } : {}),
        ...(shared ? { shared } : {}),
        unread: f.status?.unseen ?? 0,
        total: f.status?.messages,
        selectable: !f.flags.has('\\Noselect')
      }
    })
  folderCache.set(accountId, { at: Date.now(), folders })
  return folders
}

/** The folder for a role (Sent, Drafts, …), from the list read lately */
export async function folderFor(accountId: string, role: MailFolderRole): Promise<MailFolder | undefined> {
  const cached = folderCache.get(accountId)
  const folders = cached && Date.now() - cached.at < 120_000 ? cached.folders : await imapFolders(accountId)
  return folders.find((f) => f.role === role)
}

/** The folder for a role, made (with the usual name) when the server has none */
export async function ensureFolder(accountId: string, role: MailFolderRole, name: string): Promise<string> {
  const found = await folderFor(accountId, role)
  if (found) return found.path
  const folders = folderCache.get(accountId)?.folders ?? []
  const same = folders.find((f) => f.path.toLowerCase() === name.toLowerCase())
  if (same) return same.path
  // Under INBOX on servers that keep everything there
  const inbox = folders.find((f) => f.role === 'inbox')
  const underInbox = folders.some((f) => f.path.toUpperCase().startsWith(`INBOX${f.delimiter}`))
  const path = underInbox && inbox ? `${inbox.path}${inbox.delimiter}${name}` : name
  await run(accountId, (c) => c.mailboxCreate(path))
  folderCache.delete(accountId)
  return path
}

const address = (a: { name?: string; address?: string }[] | undefined): MailAddress[] =>
  (a ?? [])
    .filter((x) => !!x.address)
    .map((x) => ({ email: x.address as string, ...(x.name ? { name: x.name } : {}) }))

const references = (headers: Buffer | undefined): string[] => {
  const text = headers?.toString('utf8').replace(/\r?\n[ \t]+/g, ' ') ?? ''
  const line = /^references:(.*)$/im.exec(text)?.[1] ?? ''
  return line.match(/<[^>\s]+>/g) ?? []
}

function summary(accountId: string, folder: string, m: FetchMessageObject): MailSummary {
  const env: MessageEnvelopeObject = m.envelope ?? {}
  const flags = m.flags ?? new Set<string>()
  const lower = new Set([...flags].map((f) => f.toLowerCase()))
  const date = env.date
    ? new Date(env.date).getTime()
    : m.internalDate
      ? new Date(m.internalDate).getTime()
      : 0
  return {
    id: String(m.uid),
    folder,
    account: accountId,
    ...(env.messageId ? { messageId: env.messageId } : {}),
    ...(env.inReplyTo ? { inReplyTo: env.inReplyTo } : {}),
    references: references(m.headers),
    subject: env.subject ?? '',
    from: address(env.from),
    to: address(env.to),
    cc: address(env.cc),
    date: Number.isFinite(date) ? date : 0,
    seen: lower.has('\\seen'),
    flagged: lower.has('\\flagged'),
    answered: lower.has('\\answered'),
    forwarded: lower.has('$forwarded'),
    draft: lower.has('\\draft'),
    hasAttachments: hasAttachments(m.bodyStructure as StructurePart | undefined),
    ...(isEncrypted(m.bodyStructure as StructurePart | undefined) ? { encrypted: true } : {}),
    ...(hasCalendar(m.bodyStructure as StructurePart | undefined) ? { invitation: true } : {}),
    labels: labelsOf(flags),
    mdnSent: lower.has('$mdnsent')
  }
}

/** What the search box asks for, as an IMAP search */
export function searchFor(q: MailQuery | undefined): SearchObject {
  if (!q) return { all: true }
  const s: SearchObject = {}
  if (q.from) s.from = q.from
  if (q.to) s.to = q.to
  if (q.cc) s.cc = q.cc
  if (q.subject) s.subject = q.subject
  if (q.body) s.body = q.body
  if (q.unread !== undefined) s.seen = !q.unread
  if (q.starred !== undefined) s.flagged = q.starred
  if (q.answered !== undefined) s.answered = q.answered
  // A keyword has no spaces: label:"Project Y" is Project_Y (see labelKeyword)
  if (q.label) s.keyword = q.label.trim().replace(/\s+/g, '_')
  if (q.before) s.before = new Date(q.before)
  if (q.after) s.since = new Date(q.after)
  if (q.hasAttachment) s.header = { 'content-type': 'multipart/mixed' }
  // Each word in the sender, recipients or subject; one of your addresses in To or Cc (to:me). IMAP ANDs
  // criteria side by side, but takes one OR per level here, so each further one goes a level down (NOT NOT,
  // the same criteria). Invitations can't be searched for reliably (a calendar part's text isn't searched
  // by every server): the list looks at each message's structure instead
  const ors: SearchObject[][] = q.text.map((word) => [
    { from: word },
    { to: word },
    { cc: word },
    { subject: word }
  ])
  if (q.toAny?.length) ors.push(q.toAny.flatMap((a) => [{ to: a }, { cc: a }]))
  let nested: SearchObject | undefined
  for (const or of ors.reverse()) nested = nested ? { or, not: { not: nested } } : { or }
  const out = nested ? { ...s, ...nested } : s
  return Object.keys(out).length ? out : { all: true }
}

/** UIDs found, newest first, for paging through a search */
const found = new Map<string, { at: number; uids: number[] }>()

/** Messages in a folder, the newest first */
export async function imapList(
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
): Promise<{ messages: MailSummary[]; total: number; next?: number }> {
  return inFolder(
    accountId,
    folder,
    async (c) => {
      const box = c.mailbox
      const validity = box && typeof box === 'object' ? String(box.uidValidity) : ''
      const key = JSON.stringify([accountId, folder, validity, opts.query ?? null])
      let uids = opts.offset > 0 || opts.before || opts.after ? found.get(key) : undefined
      if (!uids || Date.now() - uids.at > 5 * 60_000) {
        const result = (await c.search(searchFor(opts.query), { uid: true })) || []
        uids = { at: Date.now(), uids: [...result].sort((a, b) => b - a) }
        found.set(key, uids)
        while (found.size > 20) found.delete(found.keys().next().value as string)
      }
      // On from the last message read, not from how many were read: see mail-paging.ts
      // Oldest on top: from the lowest UID up
      const { page, next } = pageOfUids(opts.oldest ? uids.uids.slice().reverse() : uids.uids, opts)
      if (!page.length) return { messages: [], total: uids.uids.length }
      const messages: MailSummary[] = []
      const structures = new Map<number, StructurePart | undefined>()
      for await (const m of c.fetch(
        page.join(','),
        {
          uid: true,
          flags: true,
          envelope: true,
          bodyStructure: true,
          internalDate: true,
          headers: ['references']
        },
        { uid: true }
      )) {
        messages.push(summary(accountId, folder, m))
        structures.set(m.uid, m.bodyStructure as StructurePart | undefined)
      }
      await addPreviews(c, messages, structures)
      messages.sort((a, b) => (opts.oldest ? 1 : -1) * (Number(a.id) - Number(b.id)))
      return { messages, total: uids.uids.length, ...(next ? { next } : {}) }
    },
    true
  )
}

/** The first words of each message, from the start of its text part (one fetch per kind of part) */
async function addPreviews(
  c: ImapFlow,
  messages: MailSummary[],
  structures: Map<number, StructurePart | undefined>
): Promise<void> {
  const byPart = new Map<string, { uid: number; part: StructurePart }[]>()
  for (const m of messages) {
    const part = previewPart(structures.get(Number(m.id)))
    if (!part) continue
    const key = part.part ?? '1'
    byPart.set(key, [...(byPart.get(key) ?? []), { uid: Number(m.id), part }])
  }
  const previews = new Map<number, string>()
  for (const [key, list] of byPart) {
    try {
      const parts = new Map(list.map((x) => [x.uid, x.part]))
      for await (const m of c.fetch(
        list.map((x) => x.uid).join(','),
        { uid: true, bodyParts: [{ key, start: 0, maxLength: 2048 }] },
        { uid: true }
      )) {
        const data = m.bodyParts?.get(key)
        const part = parts.get(m.uid)
        if (data && part) previews.set(m.uid, decodePreview(data, part, m.binaryParts?.has(key)))
      }
    } catch {
      // Without previews
    }
  }
  for (const m of messages) {
    const p = previews.get(Number(m.id))
    if (p) m.preview = p
  }
}

/** The messages of a conversation: by Message-ID and References in the folder, the inbox and Sent */
export async function imapThread(accountId: string, folder: string, uid: number): Promise<MailSummary[]> {
  const first = await inFolder(
    accountId,
    folder,
    async (c) => {
      const m = await c.fetchOne(
        String(uid),
        { uid: true, flags: true, envelope: true, bodyStructure: true, headers: ['references'] },
        { uid: true }
      )
      return m ? summary(accountId, folder, m) : null
    },
    true
  )
  if (!first) return []
  const ids = [
    ...new Set([...(first.references ?? []), first.inReplyTo, first.messageId].filter(Boolean))
  ].slice(-20) as string[]
  if (!ids.length) return [first]
  const sent = await folderFor(accountId, 'sent')
  const inbox = await folderFor(accountId, 'inbox')
  const places = [...new Set([folder, inbox?.path, sent?.path].filter((p): p is string => !!p))]
  const all = new Map<string, MailSummary>()
  for (const place of places) {
    const criteria: SearchObject = {
      or: [
        ...ids.map((id) => ({ header: { 'message-id': id } })),
        ...ids.map((id) => ({ header: { references: id } })),
        ...ids.map((id) => ({ header: { 'in-reply-to': id } }))
      ]
    }
    try {
      await inFolder(
        accountId,
        place,
        async (c) => {
          const uids = (await c.search(criteria, { uid: true })) || []
          if (!uids.length) return
          for await (const m of c.fetch(
            uids.slice(-50).join(','),
            { uid: true, flags: true, envelope: true, bodyStructure: true, headers: ['references'] },
            { uid: true }
          )) {
            const s = summary(accountId, place, m)
            const k = s.messageId ?? `${place}/${s.id}`
            // The copy in the folder looked at wins over one in Sent
            if (!all.has(k) || place === folder) all.set(k, s)
          }
        },
        true
      )
    } catch {
      // A folder that can't be searched is left out
    }
  }
  if (!all.size) return [first]
  return [...all.values()].sort((a, b) => a.date - b.date)
}

/** The message as it came */
export function imapSource(accountId: string, folder: string, uid: number): Promise<Buffer> {
  return inFolder(
    accountId,
    folder,
    async (c) => {
      const m = await c.fetchOne(String(uid), { uid: true, source: true }, { uid: true })
      if (!m || !m.source) throw new Error(mt('polish2.common.messageGone'))
      return m.source
    },
    true
  )
}

const uidSet = (uids: number[]): string => {
  const list = uids.filter((u) => Number.isInteger(u) && u > 0)
  if (!list.length) throw new Error(mt('polish2.mail.noMessages'))
  return list.join(',')
}

export function imapSetFlags(
  accountId: string,
  folder: string,
  uids: number[],
  change: { add?: string[]; remove?: string[] }
): Promise<void> {
  return inFolder(accountId, folder, async (c) => {
    if (change.add?.length) await c.messageFlagsAdd(uidSet(uids), change.add, { uid: true })
    if (change.remove?.length) await c.messageFlagsRemove(uidSet(uids), change.remove, { uid: true })
  })
}

export function imapMove(
  accountId: string,
  folder: string,
  uids: number[],
  to: string
): Promise<Record<number, number>> {
  return inFolder(accountId, folder, async (c) => {
    const result = await c.messageMove(uidSet(uids), to, { uid: true })
    const map: Record<number, number> = {}
    if (result && result.uidMap) for (const [from, next] of result.uidMap) map[from] = next
    return map
  })
}

export function imapCopy(accountId: string, folder: string, uids: number[], to: string): Promise<void> {
  return inFolder(accountId, folder, async (c) => {
    await c.messageCopy(uidSet(uids), to, { uid: true })
  })
}

export function imapRemove(accountId: string, folder: string, uids: number[]): Promise<void> {
  return inFolder(accountId, folder, async (c) => {
    await c.messageDelete(uidSet(uids), { uid: true })
  })
}

/** The UIDs of messages with these Message-IDs */
export function imapFind(accountId: string, folder: string, messageIds: string[]): Promise<number[]> {
  const ids = messageIds.filter(Boolean).slice(0, 100)
  if (!ids.length) return Promise.resolve([])
  return inFolder(
    accountId,
    folder,
    async (c) => {
      const criteria: SearchObject =
        ids.length === 1
          ? { header: { 'message-id': ids[0] } }
          : { or: ids.map((id) => ({ header: { 'message-id': id } })) }
      return [...((await c.search(criteria, { uid: true })) || [])]
    },
    true
  )
}

/** Adds a message to a folder; its UID there, when the server says */
export function imapAppend(
  accountId: string,
  folder: string,
  raw: Buffer,
  flags: string[]
): Promise<number | null> {
  return run(accountId, async (c) => {
    const r = await c.append(folder, raw, flags, new Date())
    return r && r.uid ? r.uid : null
  })
}

export async function imapCreateFolder(accountId: string, path: string): Promise<void> {
  await run(accountId, (c) => c.mailboxCreate(path))
  folderCache.delete(accountId)
}

export async function imapRenameFolder(accountId: string, path: string, to: string): Promise<void> {
  await run(accountId, (c) => c.mailboxRename(path, to))
  folderCache.delete(accountId)
}

export async function imapDeleteFolder(accountId: string, path: string): Promise<void> {
  await run(accountId, (c) => c.mailboxDelete(path))
  folderCache.delete(accountId)
}

export function imapMarkAllRead(accountId: string, folder: string): Promise<void> {
  return inFolder(accountId, folder, async (c) => {
    const uids = (await c.search({ seen: false }, { uid: true })) || []
    if (uids.length) await c.messageFlagsAdd(uids.join(','), ['\\Seen'], { uid: true })
  })
}

export function imapEmpty(accountId: string, folder: string): Promise<void> {
  return inFolder(accountId, folder, async (c) => {
    const box = c.mailbox
    if (box && typeof box === 'object' && box.exists > 0) await c.messageDelete('1:*')
  })
}

/** The Message-IDs (and subjects) of messages */
export function imapEnvelopes(
  accountId: string,
  folder: string,
  uids: number[]
): Promise<{ uid: number; messageId?: string; subject?: string }[]> {
  return inFolder(
    accountId,
    folder,
    async (c) => {
      const out: { uid: number; messageId?: string; subject?: string }[] = []
      for await (const m of c.fetch(uidSet(uids), { uid: true, envelope: true }, { uid: true })) {
        out.push({ uid: m.uid, messageId: m.envelope?.messageId, subject: m.envelope?.subject })
      }
      return out
    },
    true
  )
}
