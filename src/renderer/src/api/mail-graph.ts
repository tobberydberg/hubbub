import { t } from '@renderer/i18n'
import type { MailFolder, MailFolderRole, MailSummary, OutgoingMail } from '@shared/mail'
import {
  graphFlagPatch,
  graphFolders,
  graphMailQuery,
  graphMessage,
  MESSAGE_EXPAND,
  MESSAGE_FIELDS,
  WELL_KNOWN,
  type GraphFolder,
  type GraphMessage
} from '@renderer/lib/graph-map'
import { OLDEST_CAP, oldestFirst, type ReadThrough } from '@renderer/lib/mail-list-view'
import { cleanColor, fromOutlookColor, labelKey, toOutlookColor } from '@renderer/lib/mail-labels'
import { setLabelProgress } from '@renderer/store/mail-labels'
import { usePrefs } from '@renderer/store/prefs'
import {
  graph,
  graphAll,
  GraphError,
  graphGet,
  msAccount,
  msAccountsOf,
  msErrorText
} from '@renderer/sync/microsoft'
import type { MailBackend, Sending } from './mail'

// Microsoft mail as a third way to mail, beside Nextcloud Mail and the mail server: through Microsoft
// Graph. Messages are read as they came (MIME) and shown like any other; sending puts the message
// together here and hands it to Graph, which keeps it in Sent Items. A server's Microsoft accounts are one
// backend ("graph"), each account's mail a mail account ("ms:<account>") in it.

export const MS_MAIL = 'ms:'
export const isMsMail = (account: string): boolean => account.startsWith(MS_MAIL)
const msOf = (account: string): string => account.slice(MS_MAIL.length)

/** Whether a mail account is a Microsoft account's that has been removed from Hubbub since */
export const msMailGone = (account: string): boolean => isMsMail(account) && !msAccount(msOf(account))

const PAGE = 50
/** Searches read through for oldest on top (see oldestFirst) */
const readThrough = new Map<string, ReadThrough>()

const unsupported = (message: string): Error => new Error(message)

/** The way a message is found again */
const messagePath = (m: { id: string }): string => `/me/messages/${encodeURIComponent(m.id)}`

/** One Microsoft account's mail */
function accountBackend(serverId: string, ms: string): MailBackend {
  const account = `${MS_MAIL}${ms}`
  let roles: Map<string, MailFolderRole> | null = null
  let folders: MailFolder[] = []

  const readRoles = async (): Promise<Map<string, MailFolderRole>> => {
    if (roles) return roles
    const found = new Map<string, MailFolderRole>()
    await Promise.all(
      WELL_KNOWN.map(async ([role, name]) => {
        const f = await graphGet<{ id: string }>(ms, `/me/mailFolders/${name}`, { $select: 'id' }).catch(
          () => null
        )
        if (f?.id) found.set(f.id, role)
      })
    )
    // Kept once the inbox is known (a failed look is asked again next time)
    if ([...found.values()].includes('inbox')) roles = found
    return found
  }

  const readFolders = async (): Promise<MailFolder[]> => {
    const [known, top] = await Promise.all([
      readRoles(),
      graphAll<GraphFolder>(ms, '/me/mailFolders', { $top: 100 }, 1000)
    ])
    const all = [...top]
    // Folders in folders, a few levels down
    let level = top
    for (let depth = 0; depth < 4 && level.length; depth++) {
      const children = await Promise.all(
        level
          .filter((f) => (f.childFolderCount ?? 0) > 0)
          .map((f) =>
            graphAll<GraphFolder>(ms, `/me/mailFolders/${encodeURIComponent(f.id)}/childFolders`, {
              $top: 100
            }).catch(() => [])
          )
      )
      level = children.flat()
      all.push(...level)
    }
    folders = graphFolders(all, known, account)
    return folders
  }

  const strip = (mail: Sending): OutgoingMail => ({
    from: { email: mail.identity.email, ...(mail.identity.name ? { name: mail.identity.name } : {}) },
    ...(mail.identity.replyTo ? { replyTo: mail.identity.replyTo } : {}),
    to: mail.to,
    cc: mail.cc,
    bcc: mail.bcc,
    subject: mail.subject,
    ...(mail.html ? { html: mail.html } : {}),
    text: mail.text,
    ...(mail.inReplyTo ? { inReplyTo: mail.inReplyTo } : {}),
    ...(mail.references ? { references: mail.references } : {}),
    attachments: mail.attachments,
    ...(mail.receipt ? { receipt: true } : {}),
    ...(mail.security && (mail.security.sign || mail.security.encrypt) ? { security: mail.security } : {})
  })

  const each = async (ms_: MailSummary[], fn: (m: MailSummary) => Promise<unknown>): Promise<void> => {
    for (const m of ms_) await fn(m)
  }

  const moveTo = (m: MailSummary, folder: string): Promise<unknown> =>
    graph(ms, { method: 'POST', path: `${messagePath(m)}/move`, body: { destinationId: folder } })

  const roleFolder = async (role: MailFolderRole): Promise<MailFolder> => {
    const list = folders.length ? folders : await readFolders()
    const found = list.find((f) => f.role === role)
    if (found) return found
    const name = {
      inbox: 'Inbox',
      drafts: 'Drafts',
      sent: 'Sent Items',
      trash: 'Deleted Items',
      junk: 'Junk Email',
      archive: 'Archive',
      snoozed: 'Snoozed'
    }[role]
    const made = await graph<GraphFolder>(ms, {
      method: 'POST',
      path: '/me/mailFolders',
      body: { displayName: name }
    })
    await readFolders()
    return { id: made.id, account, path: name, delimiter: '/', role, unread: 0, selectable: true }
  }

  const backend: MailBackend = {
    kind: 'graph',
    sends: { pgp: true, smime: true },
    securityStatus: (identity, recipients) => window.hubbub.mailKeys.status(identity.email, recipients),
    async accounts() {
      const a = msAccount(ms)
      if (!a) return []
      const extra = usePrefs.getState().mailIdentities[account] ?? []
      const own = extra.find((i) => i.id === 'account')
      return [
        {
          id: account,
          email: a.email,
          name: a.name,
          identities: [{ ...own, id: 'account', name: a.name, email: a.email }]
        }
      ]
    },
    folders: () => readFolders(),
    refresh: async () => undefined,
    async list(folder, cursor, query, order) {
      const q = query ? graphMailQuery(query) : null
      const oldest = order === 'oldest'
      const read = async (from: string | undefined) => {
        const page = await graphGet<{ value?: GraphMessage[]; '@odata.nextLink'?: string }>(
          ms,
          from ?? `/me/mailFolders/${encodeURIComponent(folder.id)}/messages`,
          from
            ? undefined
            : {
                $top: PAGE,
                $select: MESSAGE_FIELDS,
                $expand: MESSAGE_EXPAND,
                ...(q?.search
                  ? { $search: q.search }
                  : { $orderby: `receivedDateTime ${oldest ? 'asc' : 'desc'}` }),
                ...(q?.filter ? { $filter: q.filter } : {})
              }
        )
        const messages = (page.value ?? [])
          .map((m) => graphMessage(m, account))
          .map((m) => ({ ...m, folder: m.folder || folder.id }))
          .filter((m) => !q || q.keep(m))
        const next = page['@odata.nextLink']
        return {
          messages,
          ...(next ? { next } : {}),
          ...(!query && folder.total !== undefined ? { total: folder.total } : {})
        }
      }
      // A search comes newest first only: oldest on top reads it through
      if (oldest && q?.search)
        return oldestFirst(readThrough, `${ms}|${folder.id}|${q.search}`, cursor, read, {
          page: PAGE,
          cap: OLDEST_CAP
        })
      return read(cursor)
    },
    async thread(m) {
      if (!m.threadRoot) return [m]
      const list = await graphAll<GraphMessage>(
        ms,
        '/me/messages',
        {
          $filter: `conversationId eq '${m.threadRoot.replace(/'/g, "''")}'`,
          $select: MESSAGE_FIELDS,
          $expand: MESSAGE_EXPAND,
          $top: 50
        },
        200
      )
      return list.map((x) => graphMessage(x, account)).sort((a, b) => a.date - b.date)
    },
    body: (m, remote) => window.hubbub.mail.body(serverId, { kind: 'graph', ms, id: m.id }, { remote }),
    source: (m) => ({ kind: 'graph', ms, id: m.id }),
    async setFlags(list, change) {
      const patch = graphFlagPatch(change)
      if (patch) await each(list, (m) => graph(ms, { method: 'PATCH', path: messagePath(m), body: patch }))
      if (change.junk !== undefined) {
        const to = await roleFolder(change.junk ? 'junk' : 'inbox')
        await each(list, (m) => moveTo(m, to.id))
      }
    },
    async setLabel(list, keyword, on) {
      await each(list, (m) =>
        graph(ms, {
          method: 'PATCH',
          path: messagePath(m),
          body: {
            categories: on ? [...new Set([...m.labels, keyword])] : m.labels.filter((l) => l !== keyword)
          }
        })
      )
    },
    async move(list, to) {
      await each(list, (m) => moveTo(m, to.id))
    },
    async copy(list, to) {
      await each(list, (m) =>
        graph(ms, { method: 'POST', path: `${messagePath(m)}/copy`, body: { destinationId: to.id } })
      )
    },
    async remove(list) {
      await each(list, (m) =>
        graph(ms, { method: 'POST', path: `${messagePath(m)}/permanentDelete` }).catch((err: unknown) => {
          // Not every account has permanentDelete: deleted the usual way
          if ((err as { status?: number }).status === 404) throw err
          return graph(ms, { method: 'DELETE', path: messagePath(m) })
        })
      )
    },
    async find(folder, messageIds) {
      const found: MailSummary[] = []
      for (const id of messageIds.slice(0, 50)) {
        const r = await graphGet<{ value?: GraphMessage[] }>(
          ms,
          `/me/mailFolders/${encodeURIComponent(folder.id)}/messages`,
          { $filter: `internetMessageId eq '${id.replace(/'/g, "''")}'`, $select: MESSAGE_FIELDS }
        )
        found.push(...(r.value ?? []).map((m) => graphMessage(m, account)))
      }
      return found
    },
    ensureRole: (_account, role) => roleFolder(role),
    async createFolder(_account, path) {
      const parts = path.split('/')
      const name = parts.pop()!
      const parent = parts.length ? folders.find((f) => f.path === parts.join('/')) : undefined
      await graph(ms, {
        method: 'POST',
        path: parent ? `/me/mailFolders/${encodeURIComponent(parent.id)}/childFolders` : '/me/mailFolders',
        body: { displayName: name }
      })
    },
    async renameFolder(folder, path) {
      await graph(ms, {
        method: 'PATCH',
        path: `/me/mailFolders/${encodeURIComponent(folder.id)}`,
        body: { displayName: path.split('/').pop() }
      })
    },
    async deleteFolder(folder) {
      await graph(ms, { method: 'DELETE', path: `/me/mailFolders/${encodeURIComponent(folder.id)}` })
    },
    async markAllRead(folder) {
      const unread = await graphAll<{ id: string }>(
        ms,
        `/me/mailFolders/${encodeURIComponent(folder.id)}/messages`,
        { $filter: 'isRead eq false', $select: 'id', $top: 100 },
        2000
      )
      for (const m of unread)
        await graph(ms, { method: 'PATCH', path: messagePath(m), body: { isRead: true } })
    },
    async emptyFolder(folder) {
      const all = await graphAll<{ id: string }>(
        ms,
        `/me/mailFolders/${encodeURIComponent(folder.id)}/messages`,
        { $select: 'id', $top: 100 },
        5000
      )
      for (const m of all) await graph(ms, { method: 'POST', path: `${messagePath(m)}/permanentDelete` })
    },
    async send(mail) {
      await window.hubbub.microsoft.sendMail(ms, serverId, strip(mail)).catch((err: unknown) => {
        throw new Error(msErrorText(err))
      })
      if (mail.draft) await backend.deleteDraft(mail.draft)
    },
    async saveDraft(mail, previous) {
      const id = await window.hubbub.microsoft
        .saveDraft(ms, serverId, strip(mail), previous?.kind === 'graph' ? previous.id : undefined)
        .catch((err: unknown) => {
          throw new Error(msErrorText(err))
        })
      return id ? { kind: 'graph', account, id } : null
    },
    async deleteDraft(ref) {
      if (ref.kind === 'graph')
        await graph(ms, { method: 'DELETE', path: messagePath(ref) }).catch(() => undefined)
    },
    schedule: async () => {
      throw unsupported(t('notices:graph.noSendLater'))
    },
    scheduled: async () => [],
    scheduledAction: async () => null,
    snooze: async () => {
      throw unsupported(t('notices:graph.noSnooze'))
    },
    unsnooze: async () => undefined,
    sendReceipt: async () => {
      throw unsupported(t('notices:graph.noReceipts'))
    },
    ...categoryMethods(ms)
  }
  return backend
}

/** An Outlook category: Outlook's labels, kept with their colours in the mailbox's settings */
interface Category {
  id: string
  displayName: string
  color?: string
}

/** A search for messages with a category (a quote in its name doubled, as OData wants) */
const withCategory = (name: string): string => `categories/any(c:c eq '${name.replace(/'/g, "''")}')`

/**
 * Labels as Outlook's categories: the list and colours from the mailbox's categories (which needs the
 * mailbox settings permission: an account signed in before Hubbub asked for it can't, and says so), counts
 * by a counting search. Microsoft's mailboxes don't say how full they are (not without an administrator's
 * reports), so there's no quota.
 */
function categoryMethods(ms: string): Partial<MailBackend> {
  const categories = (): Promise<Category[]> =>
    graphAll<Category>(ms, '/me/outlook/masterCategories', undefined, 500)
  const find = async (name: string): Promise<Category | undefined> =>
    (await categories()).find((c) => labelKey(c.displayName) === labelKey(name))
  const count = async (name: string): Promise<number | null> => {
    const r = await graphGet<{ '@odata.count'?: number }>(
      ms,
      '/me/messages',
      { $filter: withCategory(name), $count: 'true', $top: 1, $select: 'id' },
      { ConsistencyLevel: 'eventual' }
    ).catch(() => null)
    return typeof r?.['@odata.count'] === 'number' ? r['@odata.count'] : null
  }
  /** Changes the categories of every message with one (in all folders), telling how far it is */
  const recategorize = async (from: string, to: string | null, job: string): Promise<void> => {
    const list = await graphAll<{ id: string; categories?: string[] }>(
      ms,
      '/me/messages',
      { $filter: withCategory(from), $select: 'id,categories', $top: 100 },
      20_000
    )
    setLabelProgress({ job, done: 0, total: list.length })
    let done = 0
    for (const m of list) {
      const now = (m.categories ?? []).filter((c) => c !== from)
      await graph(ms, {
        method: 'PATCH',
        path: messagePath(m),
        body: { categories: to ? [...new Set([...now, to])] : now }
      })
      setLabelProgress({ job, done: ++done, total: list.length })
    }
  }
  const make = (name: string, color: string): Promise<Category> =>
    graph<Category>(ms, {
      method: 'POST',
      path: '/me/outlook/masterCategories',
      body: { displayName: name, color: toOutlookColor(color) }
    })
  return {
    async labels() {
      let list: Category[]
      try {
        list = await categories()
      } catch (err) {
        // Signed in before Hubbub asked to read the mailbox's settings: the labels on messages only
        if (err instanceof GraphError && (err.status === 403 || err.status === 401))
          return { labels: [], colors: 'none', counted: false }
        throw err
      }
      const counts = await Promise.all(list.map((c) => count(c.displayName)))
      return {
        labels: list.map((c, i) => ({
          keyword: c.displayName,
          ...(fromOutlookColor(c.color) ? { color: fromOutlookColor(c.color) } : {}),
          ...(counts[i] !== null ? { count: counts[i] as number } : {})
        })),
        colors: 'server',
        counted: counts.every((n) => n !== null)
      }
    },
    async createLabel(_account, name, color) {
      return (await find(name))?.displayName ?? (await make(name, color)).displayName
    },
    async setLabelColor(_account, keyword, color) {
      const c = await find(keyword)
      if (!c) {
        await make(keyword, color)
        return
      }
      await graph(ms, {
        method: 'PATCH',
        path: `/me/outlook/masterCategories/${encodeURIComponent(c.id)}`,
        body: { color: toOutlookColor(color) }
      })
    },
    async renameLabel(_account, keyword, name, color, job) {
      // A category's name can't be changed: a new one, the messages moved over, the old one taken away
      if (name === keyword) return keyword
      const old = await find(keyword)
      const same = labelKey(name) === labelKey(keyword)
      const made = same ? undefined : await find(name)
      const to =
        made?.displayName ?? (same ? name : (await make(name, cleanColor(color) ?? color)).displayName)
      if (same && old) {
        // Only the case changes: Outlook takes it as the same name
        await graph(ms, {
          method: 'DELETE',
          path: `/me/outlook/masterCategories/${encodeURIComponent(old.id)}`
        })
        await make(name, color)
        await recategorize(keyword, to, job)
        return to
      }
      await recategorize(keyword, to, job)
      if (old)
        await graph(ms, {
          method: 'DELETE',
          path: `/me/outlook/masterCategories/${encodeURIComponent(old.id)}`
        })
      return to
    },
    async deleteLabel(_account, keyword, job) {
      await recategorize(keyword, null, job)
      const c = await find(keyword).catch(() => undefined)
      if (c)
        await graph(ms, {
          method: 'DELETE',
          path: `/me/outlook/masterCategories/${encodeURIComponent(c.id)}`
        })
    },
    labelCount: (_account, keyword) => count(keyword),
    async labelRead(_account, keyword) {
      const list = await graphAll<{ id: string }>(
        ms,
        '/me/messages',
        { $filter: `${withCategory(keyword)} and isRead eq false`, $select: 'id', $top: 100 },
        20_000
      )
      for (const m of list) await graph(ms, { method: 'PATCH', path: messagePath(m), body: { isRead: true } })
    },
    quota: async () => null
  }
}

/** The mail of a server's Microsoft accounts, each a mail account of its own ("ms:<account>") */
export function graphMailBackend(serverId: string): MailBackend {
  const each = new Map<string, MailBackend>()
  const of = (account: string): MailBackend => {
    const ms = msOf(account)
    let b = each.get(ms)
    if (!b) each.set(ms, (b = accountBackend(serverId, ms)))
    return b
  }
  const split = async <T extends { account: string }>(
    list: T[],
    fn: (b: MailBackend, part: T[]) => Promise<unknown>
  ): Promise<void> => {
    const groups = new Map<string, T[]>()
    for (const x of list) groups.set(x.account, [...(groups.get(x.account) ?? []), x])
    for (const [account, part] of groups) await fn(of(account), part)
  }
  return {
    kind: 'graph',
    sends: { pgp: true, smime: true },
    securityStatus: (identity, recipients) => window.hubbub.mailKeys.status(identity.email, recipients),
    async accounts() {
      const lists = await Promise.all(
        msAccountsOf(serverId, 'mail').map((a) => of(`${MS_MAIL}${a.id}`).accounts())
      )
      return lists.flat()
    },
    folders: (account) => of(account).folders(account),
    refresh: async () => undefined,
    list: (folder, cursor, query, order) => of(folder.account).list(folder, cursor, query, order),
    thread: (m) => of(m.account).thread(m),
    body: (m, remote) => of(m.account).body(m, remote),
    source: (m) => of(m.account).source(m),
    setFlags: (list, change) => split(list, (b, part) => b.setFlags(part, change)),
    setLabel: (list, keyword, on) => split(list, (b, part) => b.setLabel(part, keyword, on)),
    move: (list, to) => split(list, (b, part) => b.move(part, to)),
    copy: (list, to) => split(list, (b, part) => b.copy!(part, to)),
    remove: (list) => split(list, (b, part) => b.remove(part)),
    find: (folder, ids) => of(folder.account).find(folder, ids),
    ensureRole: (account, role) => of(account).ensureRole(account, role),
    createFolder: (account, path) => of(account).createFolder(account, path),
    renameFolder: (folder, path) => of(folder.account).renameFolder(folder, path),
    deleteFolder: (folder) => of(folder.account).deleteFolder(folder),
    markAllRead: (folder) => of(folder.account).markAllRead(folder),
    emptyFolder: (folder) => of(folder.account).emptyFolder(folder),
    send: (mail) => of(mail.account).send(mail),
    saveDraft: (mail, previous) => of(mail.account).saveDraft(mail, previous),
    deleteDraft: async (ref) => {
      if (ref.kind === 'graph') await of(ref.account).deleteDraft(ref)
    },
    schedule: (mail, at) => of(mail.account).schedule(mail, at),
    scheduled: async () => [],
    scheduledAction: async () => null,
    snooze: (list, until) => split(list, (b, part) => b.snooze(part, until)),
    unsnooze: async () => undefined,
    sendReceipt: (m, from) => of(m.account).sendReceipt(m, from),
    labels: (account) => of(account).labels!(account),
    createLabel: (account, name, color) => of(account).createLabel!(account, name, color),
    setLabelColor: (account, keyword, color) => of(account).setLabelColor!(account, keyword, color),
    renameLabel: (account, keyword, name, color, job) =>
      of(account).renameLabel!(account, keyword, name, color, job),
    deleteLabel: (account, keyword, job) => of(account).deleteLabel!(account, keyword, job),
    labelCount: (account, keyword) => of(account).labelCount!(account, keyword),
    labelRead: (account, keyword) => of(account).labelRead!(account, keyword),
    quota: (account) => of(account).quota!(account)
  }
}

/**
 * Mail with a server's Microsoft accounts besides: its own accounts (Nextcloud Mail or the mail server)
 * and the Microsoft ones, each request going to the one the account, folder or message is of. Which show
 * is asked each time: in a Microsoft account's hub only its account, elsewhere those shown with the server.
 */
export function withMicrosoftMail(
  primary: MailBackend,
  ms: MailBackend,
  shown: () => { accounts: string[]; onlyMs: boolean }
): MailBackend {
  const by = (account: string): MailBackend => (isMsMail(account) ? ms : primary)
  const split = async <T extends { account: string }>(
    list: T[],
    fn: (b: MailBackend, part: T[]) => Promise<unknown>
  ): Promise<void> => {
    const theirs = list.filter((x) => isMsMail(x.account))
    const ours = list.filter((x) => !isMsMail(x.account))
    if (ours.length) await fn(primary, ours)
    if (theirs.length) await fn(ms, theirs)
  }
  return {
    ...primary,
    get kind() {
      return shown().onlyMs ? 'graph' : primary.kind
    },
    get sends() {
      return shown().onlyMs ? ms.sends : primary.sends
    },
    // Signing and encrypting for a Microsoft address is done here, as for a mail server
    securityStatus: (identity, recipients) =>
      (shown().accounts.some((id) => msAccount(id)?.email.toLowerCase() === identity.email.toLowerCase())
        ? ms
        : primary
      ).securityStatus(identity, recipients),
    async accounts() {
      const { accounts, onlyMs } = shown()
      const theirs = (await ms.accounts()).filter((a) => accounts.includes(msOf(a.id)))
      if (onlyMs) return theirs
      // The server's own mail failing doesn't hide the Microsoft accounts
      const own = await primary.accounts().catch((err: unknown) => {
        if (!theirs.length) throw err
        return []
      })
      return [...own, ...theirs]
    },
    folders: (account) => by(account).folders(account),
    refresh: (folder) => by(folder.account).refresh(folder),
    list: (folder, cursor, query, order) => by(folder.account).list(folder, cursor, query, order),
    thread: (m) => by(m.account).thread(m),
    body: (m, remote) => by(m.account).body(m, remote),
    source: (m) => by(m.account).source(m),
    setFlags: (list, change) => split(list, (b, part) => b.setFlags(part, change)),
    setLabel: (list, keyword, on) => split(list, (b, part) => b.setLabel(part, keyword, on)),
    move: (list, to) => split(list, (b, part) => b.move(part, to)),
    ...(primary.copy
      ? { copy: (list, to) => split(list, (b, part) => b.copy?.(part, to) ?? Promise.resolve()) }
      : {}),
    remove: (list) => split(list, (b, part) => b.remove(part)),
    find: (folder, ids) => by(folder.account).find(folder, ids),
    ensureRole: (account, role) => by(account).ensureRole(account, role),
    createFolder: (account, path) => by(account).createFolder(account, path),
    renameFolder: (folder, path) => by(folder.account).renameFolder(folder, path),
    deleteFolder: (folder) => by(folder.account).deleteFolder(folder),
    markAllRead: (folder) => by(folder.account).markAllRead(folder),
    emptyFolder: (folder) => by(folder.account).emptyFolder(folder),
    send: (mail) => by(mail.account).send(mail),
    saveDraft: (mail, previous) => by(mail.account).saveDraft(mail, previous),
    ...(primary.storeDraft ? { storeDraft: (ref) => primary.storeDraft!(ref) } : {}),
    deleteDraft: (ref) => (ref.kind === 'graph' ? ms : primary).deleteDraft(ref),
    schedule: (mail, at) => by(mail.account).schedule(mail, at),
    scheduled: () => (shown().onlyMs ? Promise.resolve([]) : primary.scheduled()),
    scheduledAction: (item, action) => by(item.account).scheduledAction(item, action),
    snooze: (list, until) => split(list, (b, part) => b.snooze(part, until)),
    unsnooze: (list) => split(list, (b, part) => b.unsnooze(part)),
    sendReceipt: (m, from) => by(m.account).sendReceipt(m, from),
    // Labels and quotas of the account's own kind, where it has them
    labels: (account) => call(by(account).labels, account),
    createLabel: (account, name, color) => call(by(account).createLabel, account, name, color),
    setLabelColor: (account, keyword, color) => call(by(account).setLabelColor, account, keyword, color),
    renameLabel: (account, keyword, name, color, job) =>
      call(by(account).renameLabel, account, keyword, name, color, job),
    deleteLabel: (account, keyword, job) => call(by(account).deleteLabel, account, keyword, job),
    labelCount: (account, keyword) => call(by(account).labelCount, account, keyword),
    labelRead: (account, keyword) => call(by(account).labelRead, account, keyword),
    quota: (account) => call(by(account).quota, account)
  }
}

/** A backend's own method, which it may not have */
function call<A extends unknown[], R>(fn: ((...args: A) => Promise<R>) | undefined, ...args: A): Promise<R> {
  if (!fn) return Promise.reject(new Error(t('notices:mailApi.notAvailable')))
  return fn(...args)
}
