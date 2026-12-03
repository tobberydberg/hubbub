import type { MailAccountInfo, MailBody, MailFolder, MailSummary } from '@shared/mail'
import { mailBackend, type MailBackend, type MailBackendKind } from '@renderer/api/mail'
import { withMicrosoftMail } from '@renderer/api/mail-graph'
import { msAccountsOf, msShown } from './microsoft'
import { isConnectionError } from '@renderer/lib/connection'
import {
  addKept,
  bodyKey,
  keptThread,
  listKey,
  mergeKept,
  messageGone,
  OFFLINE_MAIL_DAYS,
  unreadWithPending,
  withPending,
  type KeptList
} from '@renderer/lib/mail-offline'
import { mailKey } from '@renderer/lib/mail-threads'
import type { ReplayOutcome } from '@renderer/lib/offline-queue'
import { useApp } from '@renderer/store/app'
import {
  cacheGet,
  cachePut,
  NeedsConnection,
  nowOrLater,
  pendingChanges,
  serverReachable,
  showingCached,
  type PendingChange
} from './offline'

// Mail without a connection, for Nextcloud Mail and the mail server alike: the backend Mail uses, which
// keeps the folders, lists and texts it reads on this computer and answers from there when the server
// can't be reached; read, star, move and delete are then kept to send later. Opening a message not kept,
// searching and sending say they need a connection. Attachments aren't kept: their names show, opening
// them needs the connection. Encrypted messages are never kept, since what's kept isn't encrypted.

const BODIES = 'mail-body'
const LISTS = 'mail-list'
const STATE = 'mail-state'

/** Since when the mail server couldn't be reached, per server (Nextcloud Mail follows Nextcloud) */
const down = new Map<string, number>()
/** After this, a mail server that couldn't be reached is asked again (else answers come from here) */
const RETRY_MS = 30_000

const downKey = (accountId: string, kind: MailBackendKind): string => `${accountId}/${kind}`

/** Whether the mail can be asked for now (as far as known) */
export function mailReachable(accountId: string, kind: MailBackendKind): boolean {
  if (!navigator.onLine) return false
  if (kind === 'nextcloud') return serverReachable(accountId)
  return !down.has(downKey(accountId, kind))
}

/** Whether to try the server for reading: also now and then while it couldn't be reached */
function worthTrying(accountId: string, kind: MailBackendKind): boolean {
  if (!navigator.onLine) return false
  if (kind === 'nextcloud') return useApp.getState().accounts[accountId]?.status !== 'offline'
  const since = down.get(downKey(accountId, kind))
  return since === undefined || Date.now() - since > RETRY_MS
}

function reached(accountId: string, kind: MailBackendKind): void {
  down.delete(downKey(accountId, kind))
  showingCached(accountId, 'mail', false)
}

function unreached(accountId: string, kind: MailBackendKind): void {
  if (!down.has(downKey(accountId, kind))) down.set(downKey(accountId, kind), Date.now())
  showingCached(accountId, 'mail', true)
}

const NOT_KEPT = 'This message isn’t kept on this computer. It opens when you’re back online.'

const needs = (what: string): NeedsConnection =>
  new NeedsConnection(`You’re offline: ${what} needs a connection. Try again when you’re back online.`)

const mailChanges = (accountId: string, kind: MailBackendKind): PendingChange[] =>
  pendingChanges(accountId).filter(
    (c) => c.kind.startsWith('mail.') && (c.data as MailChange).backend === kind
  )

export interface MailChange {
  backend: MailBackendKind
  messages: MailSummary[]
  change?: Partial<Record<'seen' | 'flagged' | 'answered' | 'forwarded' | 'junk' | 'mdnSent', boolean>>
  to?: MailFolder
}

/** Only what's needed to find a message again (the queue is kept small) */
const slim = (ms: MailSummary[]): MailSummary[] => ms.map(({ preview: _p, ...m }) => m)

const plural = (n: number, one: string): string => `${n} ${n === 1 ? one : `${one}s`}`

const wrapped = new Map<string, MailBackend>()

/**
 * Mail's backend for a server and kind, kept on this computer to work offline; with the server's
 * Microsoft accounts' mail besides, when it has any
 */
export function offlineMail(accountId: string, kind: MailBackendKind): MailBackend {
  const own = offlineOf(accountId, kind)
  if (kind === 'graph' || !msAccountsOf(accountId, 'mail').length) return own
  const key = `${accountId}/${kind}+graph`
  let b = wrapped.get(key)
  if (!b) {
    b = withMicrosoftMail(own, offlineOf(accountId, 'graph'), () => msShown(accountId, 'mail'))
    wrapped.set(key, b)
  }
  return b
}

function offlineOf(accountId: string, kind: MailBackendKind): MailBackend {
  const key = `${accountId}/${kind}`
  let b = wrapped.get(key)
  if (!b) {
    b = withOffline(accountId, kind, mailBackend(accountId, kind))
    wrapped.set(key, b)
  }
  return b
}

function withOffline(accountId: string, kind: MailBackendKind, inner: MailBackend): MailBackend {
  /** Reads from the server, kept here; from here when the server can't be reached */
  const read = async <T>(
    what: string,
    ask: () => Promise<T>,
    keep: (value: T) => Promise<void> | void,
    kept: () => Promise<T | null>
  ): Promise<T> => {
    if (worthTrying(accountId, kind)) {
      try {
        const value = await ask()
        reached(accountId, kind)
        void keep(value)
        return value
      } catch (err) {
        if (!isConnectionError(err)) throw err
        unreached(accountId, kind)
        const value = await kept()
        if (value === null) throw err
        return value
      }
    }
    const value = await kept()
    if (value === null) throw needs(what)
    showingCached(accountId, 'mail', true)
    return value
  }

  /** Something that only the server can do: it says so when there's no connection */
  const online =
    <A extends unknown[], R>(what: string, fn: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      if (!navigator.onLine) throw needs(what)
      try {
        const r = await fn(...args)
        reached(accountId, kind)
        return r
      } catch (err) {
        if (!isConnectionError(err)) throw err
        unreached(accountId, kind)
        throw needs(what)
      }
    }

  /** A change made now, or kept for later; the kept folder lists show it at once */
  const change = async (
    ms: MailSummary[],
    kindOf: 'mail.flags' | 'mail.move' | 'mail.remove',
    label: string,
    data: Omit<MailChange, 'backend' | 'messages'>,
    attempt: () => Promise<void>
  ): Promise<void> => {
    const later = await nowOrLater(
      accountId,
      mailReachable(accountId, kind),
      async () => {
        try {
          await attempt()
          reached(accountId, kind)
        } catch (err) {
          if (isConnectionError(err)) unreached(accountId, kind)
          throw err
        }
      },
      {
        target: `mail:${ms.map(mailKey).sort().join(',')}`,
        kind: kindOf,
        op: kindOf === 'mail.flags' ? 'flag' : 'move',
        label,
        data: { backend: kind, messages: slim(ms), ...data } satisfies MailChange,
        lane: kind === 'imap' ? 'mail-server' : kind === 'graph' ? 'microsoft' : undefined
      }
    )
    if (later) await applyToKept(ms)
  }

  /** The kept lists with the changes waiting applied, so they show so after a restart too */
  const applyToKept = async (ms: MailSummary[]): Promise<void> => {
    const pending = mailChanges(accountId, kind)
    const folders = new Map<string, MailSummary>()
    for (const m of ms) folders.set(`${m.account}/${m.folder}`, m)
    for (const m of folders.values()) {
      const k = listKey(kind, { account: m.account, id: m.folder })
      const kept = await cacheGet<KeptList>(accountId, LISTS, k)
      if (kept)
        await cachePut(accountId, LISTS, k, { ...kept, messages: withPending(kept.messages, pending) })
    }
  }

  const keptList = async (folder: MailFolder): Promise<MailSummary[] | null> => {
    const kept = await cacheGet<KeptList>(accountId, LISTS, listKey(kind, folder))
    return kept ? withPending(kept.messages, mailChanges(accountId, kind)) : null
  }

  return {
    ...inner,
    accounts: () =>
      read(
        'Reading mail',
        () => inner.accounts(),
        (list) => cachePut(accountId, STATE, `${kind}/accounts`, list),
        () => cacheGet<MailAccountInfo[]>(accountId, STATE, `${kind}/accounts`)
      ),
    folders: (account) =>
      read(
        'Reading the folders',
        () => inner.folders(account),
        (list) => cachePut(accountId, STATE, `${kind}/folders/${account}`, list),
        async () => {
          const list = await cacheGet<MailFolder[]>(accountId, STATE, `${kind}/folders/${account}`)
          const pending = mailChanges(accountId, kind)
          return list?.map((f) => ({ ...f, unread: unreadWithPending(f, pending) })) ?? null
        }
      ),
    async refresh(folder) {
      if (!worthTrying(accountId, kind)) return
      await inner.refresh(folder).catch((err: unknown) => {
        if (!isConnectionError(err)) throw err
      })
    },
    async list(folder, cursor, query) {
      // Searching asks the server
      if (query) return online('Searching mail', () => inner.list(folder, cursor, query))()
      return read(
        'Reading this folder',
        () => inner.list(folder, cursor, query),
        async (r) => {
          const k = listKey(kind, folder)
          const kept = await cacheGet<KeptList>(accountId, LISTS, k)
          // A later page adds to what's kept; the first one stands for the newest messages
          const messages = cursor
            ? addKept(kept?.messages ?? [], r.messages, Date.now())
            : mergeKept(kept?.messages ?? [], r.messages, r.next === undefined, Date.now())
          await cachePut(accountId, LISTS, k, { messages, at: Date.now() } satisfies KeptList)
        },
        // The kept messages all at once: no later pages
        async () => {
          if (cursor) return { messages: [] }
          const messages = await keptList(folder)
          return messages ? { messages, total: messages.length } : null
        }
      )
    },
    thread: (m) =>
      read(
        'Reading the conversation',
        () => inner.thread(m),
        () => undefined,
        async () => keptThread(m, (await keptList({ account: m.account, id: m.folder } as MailFolder)) ?? [])
      ),
    async body(m, remote) {
      const k = bodyKey(kind, m)
      const fromHere = async (): Promise<MailBody | null> => {
        const kept = await cacheGet<{ body: MailBody; messageId?: string }>(accountId, BODIES, k)
        // A mail server can give a folder's messages new numbers: the message has to be the same one
        if (!kept || (kept.messageId && m.messageId && kept.messageId !== m.messageId)) return null
        return kept.body
      }
      try {
        return await read(
          'Opening this message',
          () => inner.body(m, remote),
          (body) => (remote ? undefined : keepBody(accountId, kind, m, body)),
          fromHere
        )
      } catch (err) {
        if (err instanceof NeedsConnection || isConnectionError(err)) throw new NeedsConnection(NOT_KEPT)
        throw err
      }
    },
    setFlags: (ms, flags) =>
      change(ms, 'mail.flags', flagLabel(ms.length, flags), { change: flags }, () =>
        inner.setFlags(ms, flags)
      ),
    move: (ms, to) =>
      change(
        ms,
        'mail.move',
        `Moved ${plural(ms.length, 'message')} to ${to.path.split(to.delimiter).pop() ?? to.path}`,
        { to },
        () => inner.move(ms, to)
      ),
    remove: (ms) =>
      change(ms, 'mail.remove', `Deleted ${plural(ms.length, 'message')}`, {}, () => inner.remove(ms)),
    async ensureRole(account, role) {
      try {
        return await online('Making the folder', () => inner.ensureRole(account, role))()
      } catch (err) {
        if (!(err instanceof NeedsConnection)) throw err
        // Offline: the folder as kept, when there is one
        const folders = await cacheGet<MailFolder[]>(accountId, STATE, `${kind}/folders/${account}`)
        const kept = folders?.find((f) => f.role === role)
        if (kept) return kept
        throw err
      }
    },
    find: online('Undo', inner.find),
    ...(inner.copy ? { copy: online('Copying', inner.copy) } : {}),
    setLabel: online('Labelling', inner.setLabel),
    createFolder: online('Making a folder', inner.createFolder),
    renameFolder: online('Renaming a folder', inner.renameFolder),
    deleteFolder: online('Deleting a folder', inner.deleteFolder),
    markAllRead: online('Marking a folder read', inner.markAllRead),
    emptyFolder: online('Emptying a folder', inner.emptyFolder),
    send: online('Sending mail', inner.send),
    saveDraft: online('Saving the draft', inner.saveDraft),
    deleteDraft: online('Deleting the draft', inner.deleteDraft),
    schedule: online('Sending later', inner.schedule),
    scheduled: online('Listing the messages to send later', inner.scheduled),
    scheduledAction: online('That', inner.scheduledAction),
    snooze: online('Snoozing', inner.snooze),
    unsnooze: online('Bringing it back', inner.unsnooze),
    sendReceipt: online('Sending the read receipt', inner.sendReceipt)
  }
}

function flagLabel(n: number, flags: MailChange['change'] & object): string {
  const what = plural(n, 'message')
  if (flags.seen !== undefined) return `Marked ${what} as ${flags.seen ? 'read' : 'unread'}`
  if (flags.flagged !== undefined) return `${flags.flagged ? 'Starred' : 'Unstarred'} ${what}`
  if (flags.junk !== undefined) return `Marked ${what} as ${flags.junk ? 'junk' : 'not junk'}`
  return `Changed ${what}`
}

/** Keeps a message's text, unless it was encrypted (what's kept here isn't) */
async function keepBody(
  accountId: string,
  kind: MailBackendKind,
  m: MailSummary,
  body: MailBody
): Promise<void> {
  if (m.encrypted || body.security?.encryption) return
  await cachePut(accountId, BODIES, bodyKey(kind, m), { body, messageId: m.messageId }, m.date)
}

/** Sends a mail change made offline: a message gone meanwhile is fine (it was moved or deleted elsewhere) */
export async function replayMail(accountId: string, change: PendingChange): Promise<ReplayOutcome> {
  const data = change.data as MailChange
  const inner = mailBackend(accountId, data.backend)
  try {
    if (change.kind === 'mail.flags' && data.change) await inner.setFlags(data.messages, data.change)
    else if (change.kind === 'mail.move' && data.to) await inner.move(data.messages, data.to)
    else if (change.kind === 'mail.remove') await inner.remove(data.messages)
    else return { failed: 'Hubbub can’t send this change' }
    reached(accountId, data.backend)
    return 'done'
  } catch (err) {
    if (isConnectionError(err)) {
      unreached(accountId, data.backend)
      throw err
    }
    if (messageGone(err)) return 'gone'
    return { failed: err instanceof Error ? err.message : String(err) }
  }
}

// Kept ahead: the last 30 days of each folder, with their texts

const SKIP_ROLES = new Set(['junk', 'trash'])
const MAX_FOLDERS = 40
const MAX_PAGES = 15
const EVERY_MS = 3 * 3_600_000

const runs = new Map<string, number>()

/**
 * Keeps the last 30 days of mail of every folder (but Junk and Trash) on this computer, with their texts,
 * a little at a time in the background, every few hours while Mail is used. Reading never marks
 * anything read. `still` says whether to go on (Mail still shows this kind of mail for the server).
 */
export async function keepMailAhead(
  accountId: string,
  kind: MailBackendKind,
  accounts: MailAccountInfo[],
  folders: Record<string, MailFolder[]>,
  still: () => boolean,
  force = false
): Promise<void> {
  const key = `${accountId}/${kind}`
  const last = await cacheGet<number>(accountId, STATE, `${kind}/ahead`)
  if (!force && last && Date.now() - last < EVERY_MS) return
  if (runs.has(key)) return
  const run = Date.now()
  runs.set(key, run)
  const inner = mailBackend(accountId, kind)
  const since = Date.now() - OFFLINE_MAIL_DAYS * 86_400_000
  const going = (): boolean => runs.get(key) === run && still() && mailReachable(accountId, kind)
  try {
    const have = new Set(await window.hubbub.offline.keys(accountId, BODIES).catch(() => [] as string[]))
    const order = (f: MailFolder): number => (f.role === 'inbox' ? 0 : f.role === 'sent' ? 1 : 2)
    const chosen = accounts
      .flatMap((a) => folders[a.id] ?? [])
      .filter((f) => f.selectable && !SKIP_ROLES.has(f.role ?? ''))
      .sort((a, b) => order(a) - order(b))
      .slice(0, MAX_FOLDERS)
    for (const folder of chosen) {
      if (!going()) return
      await inner.refresh(folder).catch(() => undefined)
      const recent: MailSummary[] = []
      let cursor: string | undefined
      let complete = false
      for (let page = 0; page < MAX_PAGES && going(); page++) {
        const r = await inner.list(folder, cursor, null)
        recent.push(...r.messages)
        cursor = r.next
        if (!cursor) complete = true
        if (!cursor || !r.messages.length || r.messages[r.messages.length - 1].date < since) break
      }
      const k = listKey(kind, folder)
      const kept = await cacheGet<KeptList>(accountId, LISTS, k)
      await cachePut(accountId, LISTS, k, {
        messages: mergeKept(kept?.messages ?? [], recent, complete, Date.now()),
        at: Date.now()
      } satisfies KeptList)
      for (const m of recent) {
        if (m.date < since || m.encrypted || have.has(bodyKey(kind, m))) continue
        if (!going()) return
        try {
          await keepBody(accountId, kind, m, await inner.body(m, false))
          have.add(bodyKey(kind, m))
        } catch (err) {
          if (isConnectionError(err)) return
          // That one isn't kept: the others still are
        }
        // Gently: Mail stays quick meanwhile
        await new Promise((r) => setTimeout(r, 150))
      }
    }
    await window.hubbub.offline.prune(accountId, BODIES, since).catch(() => 0)
    await cachePut(accountId, STATE, `${kind}/ahead`, Date.now())
  } catch (err) {
    if (!isConnectionError(err)) console.warn('[mail] keeping mail ahead', err)
  } finally {
    if (runs.get(key) === run) runs.delete(key)
  }
}
