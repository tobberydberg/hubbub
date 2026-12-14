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
import { usePrefs } from '@renderer/store/prefs'
import { graph, graphAll, graphGet, msAccount, msAccountsOf, msErrorText } from '@renderer/sync/microsoft'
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
    }
  }
  return backend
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
    sendReceipt: (m, from) => of(m.account).sendReceipt(m, from)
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
    sendReceipt: (m, from) => by(m.account).sendReceipt(m, from)
  }
}
