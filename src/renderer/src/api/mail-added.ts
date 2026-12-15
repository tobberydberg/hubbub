import type { MailIdentity, OutgoingAttachment } from '@shared/mail'
import { isAddedMail } from '@shared/mail'
import { t } from '@renderer/i18n'
import { addedFor } from '@renderer/lib/mail-added'
import { usePrefs } from '@renderer/store/prefs'
import { hubOf } from '@renderer/sync/microsoft'
import type { MailBackend, Sending } from './mail'

// Mail accounts added besides a server's own (see lib/mail-added.ts) as one more way to mail, beside
// Nextcloud Mail, the server's mail server and Microsoft: "added". Each account is a mail server of its
// own, read and sent with by the main process under the account's id (as a server's mail server is under
// the server's id); its mail account in Mail has that id too. Which show is asked each time.

/** The added accounts a server's Mail shows now (none in a Microsoft account's hub) */
export function addedShown(serverId: string): string[] {
  if (hubOf(serverId)) return []
  return addedFor(usePrefs.getState().mailAdded, serverId).map((a) => a.id)
}

/** Files from Nextcloud go from the server whose Mail it's sent in */
const withServerFiles = (serverId: string, mail: Sending): Sending => ({
  ...mail,
  attachments: mail.attachments.map((a): OutgoingAttachment =>
    a.kind === 'nextcloud' && !a.accountId ? { ...a, accountId: serverId } : a
  )
})

/** The added accounts a server's Mail shows, as one backend: each request goes to its account's */
export function addedMailBackend(
  serverId: string,
  shown: () => string[],
  of: (account: string) => MailBackend
): MailBackend {
  const each = (account: string): MailBackend => {
    if (!isAddedMail(account)) throw new Error(`Not an added mail account: ${account}`)
    return of(account)
  }
  const split = async <T extends { account: string }>(
    list: T[],
    fn: (b: MailBackend, part: T[]) => Promise<unknown>
  ): Promise<void> => {
    const groups = new Map<string, T[]>()
    for (const x of list) groups.set(x.account, [...(groups.get(x.account) ?? []), x])
    for (const [account, part] of groups) await fn(each(account), part)
  }
  return {
    kind: 'added',
    sends: { pgp: true, smime: true },
    securityStatus: (identity, recipients) => window.hubbub.mailKeys.status(identity.email, recipients),
    async accounts() {
      // One whose settings can't be read is left out, not the others with it
      const lists = await Promise.all(
        shown().map((id) =>
          each(id)
            .accounts()
            .catch(() => [])
        )
      )
      return lists.flat()
    },
    folders: (account) => each(account).folders(account),
    refresh: async () => undefined,
    list: (folder, cursor, query, order) => each(folder.account).list(folder, cursor, query, order),
    thread: (m) => each(m.account).thread(m),
    body: (m, remote) => each(m.account).body(m, remote),
    source: (m) => each(m.account).source(m),
    setFlags: (list, change) => split(list, (b, part) => b.setFlags(part, change)),
    setLabel: (list, keyword, on) => split(list, (b, part) => b.setLabel(part, keyword, on)),
    move: (list, to) => split(list, (b, part) => b.move(part, to)),
    copy: (list, to) => split(list, (b, part) => b.copy!(part, to)),
    remove: (list) => split(list, (b, part) => b.remove(part)),
    find: (folder, ids) => each(folder.account).find(folder, ids),
    ensureRole: (account, role) => each(account).ensureRole(account, role),
    createFolder: (account, path) => each(account).createFolder(account, path),
    renameFolder: (folder, path) => each(folder.account).renameFolder(folder, path),
    deleteFolder: (folder) => each(folder.account).deleteFolder(folder),
    markAllRead: (folder) => each(folder.account).markAllRead(folder),
    emptyFolder: (folder) => each(folder.account).emptyFolder(folder),
    send: (mail) => each(mail.account).send(withServerFiles(serverId, mail)),
    saveDraft: (mail, previous) => each(mail.account).saveDraft(withServerFiles(serverId, mail), previous),
    deleteDraft: async (ref) => {
      if (ref.kind === 'imap' && ref.account && isAddedMail(ref.account))
        await each(ref.account).deleteDraft(ref)
    },
    schedule: (mail, at) => each(mail.account).schedule(withServerFiles(serverId, mail), at),
    async scheduled() {
      const lists = await Promise.all(
        shown().map((id) =>
          each(id)
            .scheduled()
            .catch(() => [])
        )
      )
      return lists.flat()
    },
    scheduledAction: (item, action) => each(item.account).scheduledAction(item, action),
    snooze: (list, until) => split(list, (b, part) => b.snooze(part, until)),
    unsnooze: (list) => split(list, (b, part) => b.unsnooze(part)),
    sendReceipt: (m, from) => each(m.account).sendReceipt(m, from),
    // Labels and the mailbox's size, kept with each account (its own id, see imapLabelMethods)
    labels: (account) => call(each(account).labels, account),
    createLabel: (account, name, color) => call(each(account).createLabel, account, name, color),
    setLabelColor: (account, keyword, color) => call(each(account).setLabelColor, account, keyword, color),
    renameLabel: (account, keyword, name, color, job) =>
      call(each(account).renameLabel, account, keyword, name, color, job),
    deleteLabel: (account, keyword, job) => call(each(account).deleteLabel, account, keyword, job),
    labelCount: (account, keyword) => call(each(account).labelCount, account, keyword),
    labelRead: (account, keyword) => call(each(account).labelRead, account, keyword),
    quota: (account) => call(each(account).quota, account)
  }
}

/**
 * A server's mail with its added accounts besides: requests for an added account's mail go to `added`,
 * the rest to the server's own (with its Microsoft accounts). The server's own mail failing doesn't hide
 * the added accounts.
 */
export function withAddedMail(base: MailBackend, added: MailBackend, shown: () => string[]): MailBackend {
  const by = (account: string): MailBackend => (isAddedMail(account) ? added : base)
  /** The added accounts' addresses, as last read: signing and encrypting for them is done here */
  let theirAddresses = new Set<string>()
  const split = async <T extends { account: string }>(
    list: T[],
    fn: (b: MailBackend, part: T[]) => Promise<unknown>
  ): Promise<void> => {
    const theirs = list.filter((x) => isAddedMail(x.account))
    const ours = list.filter((x) => !isAddedMail(x.account))
    if (ours.length) await fn(base, ours)
    if (theirs.length) await fn(added, theirs)
  }
  const isTheirs = (identity: MailIdentity): boolean => theirAddresses.has(identity.email.toLowerCase())
  return {
    ...base,
    get kind() {
      return base.kind
    },
    get sends() {
      return base.sends
    },
    securityStatus: (identity, recipients) =>
      (isTheirs(identity) ? added : base).securityStatus(identity, recipients),
    async accounts() {
      const ids = shown()
      const theirs = ids.length
        ? (await added.accounts().catch(() => [])).filter((a) => ids.includes(a.id))
        : []
      theirAddresses = new Set(
        theirs.flatMap((a) => [a.email, ...a.identities.map((i) => i.email)]).map((e) => e.toLowerCase())
      )
      const own = await base.accounts().catch((err: unknown) => {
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
    ...(base.copy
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
    ...(base.storeDraft ? { storeDraft: (ref) => base.storeDraft!(ref) } : {}),
    deleteDraft: (ref) => (ref.kind === 'imap' && isAddedMail(ref.account) ? added : base).deleteDraft(ref),
    schedule: (mail, at) => by(mail.account).schedule(mail, at),
    async scheduled() {
      const own = await base.scheduled()
      if (!shown().length) return own
      return [...own, ...(await added.scheduled().catch(() => []))]
    },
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
