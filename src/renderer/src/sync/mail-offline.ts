import type { MailAccountInfo, MailBody, MailFolder, MailQuery, MailSummary } from '@shared/mail'
import { t } from '@renderer/i18n'
import { mailBackend, onMailServer, type MailBackend, type MailBackendKind } from '@renderer/api/mail'
import { withMicrosoftMail } from '@renderer/api/mail-graph'
import { addedShown, withAddedMail } from '@renderer/api/mail-added'
import { msAccountsOf, msShown } from './microsoft'
import { isConnectionError } from '@renderer/lib/connection'
import {
  addKept,
  bodyKey,
  bodyWords,
  keepDays,
  offlineLimits,
  keptThread,
  listKey,
  mailTarget,
  mergeKept,
  messageGone,
  original,
  pendingMoves,
  placeFlagChange,
  projectFolder,
  sameMessages,
  searchKept,
  unreadWithPending,
  withoutMoves,
  withPending,
  type KeptList
} from '@renderer/lib/mail-offline'
import { SEND_KIND, sendOutcome } from '@renderer/lib/mail-outbox'
import { mailKey } from '@renderer/lib/mail-threads'
import { addChange, changeId, type ReplayOutcome } from '@renderer/lib/offline-queue'
import { useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { replayOutbox } from './mail-outbox'
import { shouldRetry } from '@renderer/lib/replay-status'
import { queueLane } from '@renderer/lib/mail-outbox'
import {
  cacheGet,
  cachePut,
  editQueue,
  NeedsConnection,
  nowOrLater,
  pendingChanges,
  queueChange,
  serverReachable,
  showingCached,
  type PendingChange
} from './offline'
import { inOrder } from '@renderer/lib/mail-list-view'

// Mail without a connection, for Nextcloud Mail and the mail server alike: the backend Mail uses, which
// keeps the folders, lists, texts and small attachments it reads on this computer (as many days as chosen
// in Settings → Mail) and answers from there when the server can't be reached; read, star, move and
// delete are then kept to send later, and a message moved shows in its new folder at once. Searching
// looks through what's kept. Opening a message not kept says it needs a connection, and so do larger
// attachments. Encrypted messages are never kept, since what's kept isn't encrypted. Sending goes
// through the Outbox (sync/mail-outbox.ts).

const BODIES = 'mail-body'
const FILES = 'mail-file'
const LISTS = 'mail-list'
const STATE = 'mail-state'
/** Attachments up to this size are kept with their message */
const KEEP_FILE_MAX = 2 * 1024 * 1024

/** The days of mail kept to read offline, as chosen in Settings (Infinity: all; 0: none) */
export const offlineDays = (): number => keepDays(usePrefs.getState().mailOfflineKeep)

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

/** Mail is a change of mail (not a message sent from the Outbox) */
const isMailChange = (c: PendingChange): boolean => c.kind.startsWith('mail.') && c.kind !== SEND_KIND

/** What needs a connection, for "You’re offline: … needs a connection" */
type Doing =
  | 'readMail'
  | 'readFolders'
  | 'readFolder'
  | 'readConversation'
  | 'openMessage'
  | 'makeRoleFolder'
  | 'undo'
  | 'copy'
  | 'label'
  | 'makeFolder'
  | 'renameFolder'
  | 'deleteFolder'
  | 'markFolderRead'
  | 'emptyFolder'
  | 'send'
  | 'saveDraft'
  | 'deleteDraft'
  | 'sendLater'
  | 'listScheduled'
  | 'that'
  | 'snooze'
  | 'unsnooze'
  | 'sendReceipt'

const needs = (what: Doing): NeedsConnection =>
  new NeedsConnection(t('notices:mailOffline.needs', { what: t(`notices:mailOffline.doing.${what}`) }))

const mailChanges = (accountId: string, kind: MailBackendKind): PendingChange[] =>
  pendingChanges(accountId).filter((c) => isMailChange(c) && (c.data as MailChange).backend === kind)

/** Whether a move of these messages to this folder waits to be made (it was made offline) */
export function queuedMove(
  accountId: string,
  kind: MailBackendKind,
  ms: MailSummary[],
  to: Pick<MailFolder, 'account' | 'id'>
): boolean {
  const moves = pendingMoves(mailChanges(accountId, kind))
  return ms.map(original).some((m) => {
    const dest = (moves.get(mailKey(m))?.data as MailChange | undefined)?.to
    return !!dest && dest.id === to.id && dest.account === to.account
  })
}

export interface MailChange {
  backend: MailBackendKind
  messages: MailSummary[]
  change?: Partial<Record<'seen' | 'flagged' | 'answered' | 'forwarded' | 'junk' | 'mdnSent', boolean>>
  to?: MailFolder
}

/** Only what's needed to find a message again (the queue is kept small) */
const slim = (ms: MailSummary[]): MailSummary[] => ms.map(({ preview: _p, ...m }) => m)

const wrapped = new Map<string, MailBackend>()

/**
 * Mail's backend for a server and kind, kept on this computer to work offline; with the server's
 * Microsoft accounts' mail besides, when it has any, and the mail accounts added in Hubbub
 */
export function offlineMail(accountId: string, kind: MailBackendKind): MailBackend {
  const own = offlineOf(accountId, kind)
  if (kind === 'graph' || kind === 'added') return own
  const ms = msAccountsOf(accountId, 'mail').length > 0
  let key = `${accountId}/${kind}+graph`
  let b = ms ? wrapped.get(key) : own
  if (!b) {
    b = withMicrosoftMail(own, offlineOf(accountId, 'graph'), () => msShown(accountId, 'mail'))
    wrapped.set(key, b)
  }
  if (!usePrefs.getState().mailAdded.length) return b
  key = `${accountId}/${kind}${ms ? '+graph' : ''}+added`
  let all = wrapped.get(key)
  if (!all) {
    all = withAddedMail(b, offlineOf(accountId, 'added'), () => addedShown(accountId))
    wrapped.set(key, all)
  }
  return all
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
    what: Doing,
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
    <A extends unknown[], R>(what: Doing, fn: (...args: A) => Promise<R>) =>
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
        target: mailTarget(ms),
        kind: kindOf,
        op: kindOf === 'mail.flags' ? 'flag' : 'move',
        label,
        data: { backend: kind, messages: slim(ms), ...data } satisfies MailChange,
        lane: queueLane(kind)
      }
    )
    if (later) await applyToKept(ms)
  }

  /**
   * The kept lists with the flags waiting applied, so they show so after a restart too (moves are shown
   * as the lists are read, so taking one back shows the message where it was again)
   */
  const applyToKept = async (ms: MailSummary[]): Promise<void> => {
    const pending = mailChanges(accountId, kind).filter((c) => c.kind === 'mail.flags')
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
    const pending = mailChanges(accountId, kind)
    // Messages moved here offline show even in a folder not kept
    if (!kept && !pending.some((c) => c.kind === 'mail.move')) return null
    return projectFolder(folder, kept?.messages ?? [], pending)
  }

  /** Looks through the kept messages of a folder (offline): sender, recipients, subject and text */
  const searchHere = async (
    folder: MailFolder,
    query: MailQuery
  ): Promise<Awaited<ReturnType<MailBackend['list']>>> => {
    const messages = (await keptList(folder)) ?? []
    const words = bodyWords(query)
    const byBody = new Map(messages.map((m) => [bodyKey(kind, original(m)), mailKey(m)]))
    const found: Record<string, string[]> = {}
    if (words.length) {
      const hits = await window.hubbub.offline
        .find(accountId, BODIES, [...byBody.keys()], words, 'body.text')
        .catch(() => ({}) as Record<string, string[]>)
      for (const [k, w] of Object.entries(hits)) {
        const key = byBody.get(k)
        if (key) found[key] = w
      }
    }
    showingCached(accountId, 'mail', true)
    const list = searchKept(messages, query, found)
    return { messages: list, total: list.length, kept: true }
  }

  /** Messages a move waits for are moved again, or back, by changing that move rather than adding one */
  const moveAgain = async (ms: MailSummary[], to: MailFolder | null): Promise<boolean> => {
    const originals = ms.map(original)
    const moves = pendingMoves(mailChanges(accountId, kind))
    const keys = new Set(originals.map(mailKey).filter((k) => moves.has(k)))
    if (!keys.size && !ms.some((m) => m.movedFrom)) return false
    await editQueue(accountId, (q) => withoutMoves(q, keys))
    if (!to) return false
    const going = originals.filter((m) => m.folder !== to.id || m.account !== to.account)
    if (going.length)
      await queueChange(accountId, {
        target: mailTarget(going),
        kind: 'mail.move',
        op: 'move',
        label: t('notices:mailOffline.moved', {
          count: going.length,
          folder: to.path.split(to.delimiter).pop() ?? to.path
        }),
        data: { backend: kind, messages: slim(going), to } satisfies MailChange,
        lane: queueLane(kind)
      })
    return true
  }

  return {
    ...inner,
    accounts: () =>
      read(
        'readMail',
        () => inner.accounts(),
        (list) => cachePut(accountId, STATE, `${kind}/accounts`, list),
        () => cacheGet<MailAccountInfo[]>(accountId, STATE, `${kind}/accounts`)
      ),
    folders: (account) =>
      read(
        'readFolders',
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
    async list(folder, cursor, query, order) {
      // Searching (or oldest on top) asks the server; offline, what's kept here is looked through
      if (query || order === 'oldest') {
        const here = async (): Promise<Awaited<ReturnType<MailBackend['list']>>> => {
          if (cursor) return { messages: [] }
          const r = query ? await searchHere(folder, query) : { messages: (await keptList(folder)) ?? [] }
          return order === 'oldest' ? { ...r, messages: inOrder(r.messages, 'oldest') } : r
        }
        if (!worthTrying(accountId, kind)) return here()
        try {
          const r = await inner.list(folder, cursor, query, order)
          reached(accountId, kind)
          return r
        } catch (err) {
          if (!isConnectionError(err)) throw err
          unreached(accountId, kind)
          return here()
        }
      }
      return read(
        'readFolder',
        () => inner.list(folder, cursor, query),
        async (r) => {
          const days = offlineDays()
          if (!days) return
          const k = listKey(kind, folder)
          const kept = await cacheGet<KeptList>(accountId, LISTS, k)
          // A later page adds to what's kept; the first one stands for the newest messages
          const messages = cursor
            ? addKept(kept?.messages ?? [], r.messages, Date.now(), days)
            : mergeKept(kept?.messages ?? [], r.messages, r.next === undefined, Date.now(), days)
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
        'readConversation',
        () => inner.thread(original(m)),
        () => undefined,
        async () => keptThread(m, (await keptList({ account: m.account, id: m.folder } as MailFolder)) ?? [])
      ),
    async body(shown, remote) {
      const m = original(shown)
      const k = bodyKey(kind, m)
      const fromHere = async (): Promise<MailBody | null> => {
        const kept = await cacheGet<{ body: MailBody; messageId?: string }>(accountId, BODIES, k)
        // A mail server can give a folder's messages new numbers: the message has to be the same one
        if (!kept || (kept.messageId && m.messageId && kept.messageId !== m.messageId)) return null
        return withKeptFiles(accountId, k, kept.body)
      }
      try {
        return await read(
          'openMessage',
          () => inner.body(m, remote),
          (body) => (remote ? undefined : keepBody(accountId, kind, m, body)),
          fromHere
        )
      } catch (err) {
        if (err instanceof NeedsConnection || isConnectionError(err))
          throw new NeedsConnection(t('notices:mailOffline.notKept'))
        throw err
      }
    },
    async setFlags(shown, flags) {
      const ms = shown.map(original)
      const moves = pendingMoves(mailChanges(accountId, kind))
      if (ms.some((m) => moves.has(mailKey(m)))) {
        // Before the move that waits for them, while they're still where the server has them
        await editQueue(accountId, (q) =>
          placeFlagChange(
            q,
            {
              id: changeId(),
              at: Date.now(),
              target: mailTarget(ms),
              kind: 'mail.flags',
              op: 'flag',
              label: flagLabel(ms.length, flags),
              data: { backend: kind, messages: slim(ms), change: flags } satisfies MailChange,
              lane: queueLane(kind)
            },
            (queue, next) => addChange(queue, next),
            changeId
          )
        )
        await applyToKept(ms)
        return
      }
      await change(ms, 'mail.flags', flagLabel(ms.length, flags), { change: flags }, () =>
        inner.setFlags(ms, flags)
      )
    },
    async move(shown, to) {
      if (await moveAgain(shown, to)) return
      const ms = shown.map(original)
      await change(
        ms,
        'mail.move',
        t('notices:mailOffline.moved', {
          count: ms.length,
          folder: to.path.split(to.delimiter).pop() ?? to.path
        }),
        { to },
        () => inner.move(ms, to)
      )
    },
    async remove(shown) {
      await moveAgain(shown, null)
      const ms = shown.map(original)
      await change(ms, 'mail.remove', t('notices:mailOffline.deleted', { count: ms.length }), {}, () =>
        inner.remove(ms)
      )
    },
    async ensureRole(account, role) {
      try {
        return await online('makeRoleFolder', () => inner.ensureRole(account, role))()
      } catch (err) {
        if (!(err instanceof NeedsConnection)) throw err
        // Offline: the folder as kept, when there is one
        const folders = await cacheGet<MailFolder[]>(accountId, STATE, `${kind}/folders/${account}`)
        const kept = folders?.find((f) => f.role === role)
        if (kept) return kept
        throw err
      }
    },
    find: online('undo', inner.find),
    ...(inner.copy ? { copy: online('copy', inner.copy) } : {}),
    setLabel: online('label', (ms, keyword, on) => inner.setLabel(ms.map(original), keyword, on)),
    createFolder: online('makeFolder', inner.createFolder),
    renameFolder: online('renameFolder', inner.renameFolder),
    deleteFolder: online('deleteFolder', inner.deleteFolder),
    markAllRead: online('markFolderRead', inner.markAllRead),
    emptyFolder: online('emptyFolder', inner.emptyFolder),
    // Offline, sending puts the message in the Outbox (see sendCompose). Only a failure that handed
    // nothing over says "needs a connection": one that got no answer may have gone out, and stays as it is
    async send(mail) {
      if (!navigator.onLine) throw needs('send')
      try {
        await inner.send(mail)
        reached(accountId, kind)
      } catch (err) {
        if (sendOutcome(err, kind, isConnectionError) !== 'not-sent') throw err
        unreached(accountId, kind)
        throw needs('send')
      }
    },
    saveDraft: online('saveDraft', inner.saveDraft),
    deleteDraft: online('deleteDraft', inner.deleteDraft),
    // A mail server account's messages to send later wait on this computer: they don't need the connection
    // to be put there or listed (they're sent at their time once the server can be reached)
    async schedule(mail, at) {
      if (onMailServer(kind)) return inner.schedule(mail, at)
      if (!navigator.onLine) throw needs('sendLater')
      try {
        await inner.schedule(mail, at)
        reached(accountId, kind)
      } catch (err) {
        if (sendOutcome(err, kind, isConnectionError) !== 'not-sent') throw err
        unreached(accountId, kind)
        throw needs('sendLater')
      }
    },
    scheduled: onMailServer(kind) ? inner.scheduled : online('listScheduled', inner.scheduled),
    scheduledAction: online('that', inner.scheduledAction),
    snooze: online('snooze', inner.snooze),
    unsnooze: online('unsnooze', inner.unsnooze),
    sendReceipt: online('sendReceipt', inner.sendReceipt)
  }
}

function flagLabel(count: number, flags: MailChange['change'] & object): string {
  if (flags.seen !== undefined)
    return t(flags.seen ? 'notices:mailOffline.markedRead' : 'notices:mailOffline.markedUnread', { count })
  if (flags.flagged !== undefined)
    return t(flags.flagged ? 'notices:mailOffline.starred' : 'notices:mailOffline.unstarred', { count })
  if (flags.junk !== undefined)
    return t(flags.junk ? 'notices:mailOffline.markedJunk' : 'notices:mailOffline.markedNotJunk', { count })
  return t('notices:mailOffline.changed', { count })
}

/**
 * Keeps a message's text and its attachments up to 2 MB (as many as fit), unless it was encrypted (what's
 * kept here isn't), or no mail is kept offline
 */
async function keepBody(
  accountId: string,
  kind: MailBackendKind,
  m: MailSummary,
  body: MailBody
): Promise<void> {
  if (m.encrypted || body.security?.encryption || !offlineDays()) return
  const k = bodyKey(kind, m)
  await cachePut(accountId, BODIES, k, { body, messageId: m.messageId }, m.date)
  // Pictures in the text are in the text already
  const small = body.attachments.filter((a) => !a.inline && a.size <= KEEP_FILE_MAX).map((a) => a.id)
  if (small.length)
    await window.hubbub.mail.keepFiles(accountId, k, body.key, small, m.date).catch(() => undefined)
}

/** A kept text with its kept attachments ready to open; those not kept say they need the connection */
async function withKeptFiles(accountId: string, k: string, body: MailBody): Promise<MailBody> {
  if (!body.attachments.length) return body
  const r = await window.hubbub.mail
    .restoreFiles(
      accountId,
      k,
      body.attachments.filter((a) => !a.inline).map((a) => a.id)
    )
    .catch(() => ({ key: body.key, kept: [] as string[] }))
  const kept = new Set(r.kept)
  return {
    ...body,
    key: r.key,
    attachments: body.attachments.map((a) => (a.inline || kept.has(a.id) ? a : { ...a, notKept: true }))
  }
}

/**
 * Whether a change the server didn't take should be kept and tried again, rather than dropped: it said
 * "not now" (sign in again, too many requests, locked, timed out) or failed itself, none of which says
 * anything about the change. Only a definite refusal (another 4xx) drops it.
 */
function retryLater(err: unknown): boolean {
  if (shouldRetry(err)) return true
  // A mail server says it in words (see describeImapError): its sign-in failing is its 401
  const text = err instanceof Error ? err.message : String(err)
  return /user name or password was not accepted|användarnamnet eller lösenordet godtogs inte/i.test(text)
}

/**
 * Forgets what's kept on this computer of one mail account in a server's Mail (an added account removed
 * from Hubbub): its lists, texts and files, its folders, and its changes and messages waiting to go
 */
export async function forgetKeptOf(accountId: string, kind: MailBackendKind, account: string): Promise<void> {
  const prefix = `${kind}/${account}/`
  const off = window.hubbub.offline
  for (const bucket of [BODIES, FILES, LISTS]) {
    const keys = await off.keys(accountId, bucket).catch(() => [] as string[])
    for (const k of keys.filter((x) => x.startsWith(prefix)))
      await off.remove(accountId, bucket, k).catch(() => undefined)
  }
  const state = await off.keys(accountId, STATE).catch(() => [] as string[])
  for (const k of state.filter((x) => x.startsWith(`${kind}/ahead/`) && x.includes(account)))
    await off.remove(accountId, STATE, k).catch(() => undefined)
  await off.remove(accountId, STATE, `${kind}/folders/${account}`).catch(() => undefined)
  await off.remove(accountId, STATE, `${kind}/accounts`).catch(() => undefined)
  const theirs = (c: PendingChange): boolean => {
    if (!c.kind.startsWith('mail.')) return false
    const d = c.data as Partial<MailChange & { account: string }> | null
    if (d?.backend !== kind) return false
    return d.account === account || !!d.messages?.some((m) => m.account === account)
  }
  await editQueue(accountId, (q) => q.filter((c) => !theirs(c)))
}

/** Sends a mail change made offline: a message gone meanwhile is fine (it was moved or deleted elsewhere) */
export async function replayMail(accountId: string, change: PendingChange): Promise<ReplayOutcome> {
  if (change.kind === SEND_KIND) return replayOutbox(accountId, change)
  const data = change.data as MailChange
  const inner = mailBackend(accountId, data.backend)
  try {
    // A mail server knows its messages by numbers it may give out anew: each is looked up again by its
    // Message-ID, so the change never lands on another message that has the number now
    // (an added account's by its own account: each is a mail server of its own)
    const again = (list: MailSummary[], account: string): Promise<MailSummary[]> =>
      sameMessages(
        list,
        async (folder, ids) =>
          (await inner.find({ id: folder, account } as MailFolder, ids)).map((m) => m.id),
        change.kind !== 'mail.flags'
      )
    const messages =
      data.backend === 'imap'
        ? await again(data.messages, accountId)
        : data.backend === 'added'
          ? (
              await Promise.all(
                [...new Set(data.messages.map((m) => m.account))].map((account) =>
                  again(
                    data.messages.filter((m) => m.account === account),
                    account
                  )
                )
              )
            ).flat()
          : data.messages
    if (!messages.length) return 'gone'
    if (change.kind === 'mail.flags' && data.change) await inner.setFlags(messages, data.change)
    else if (change.kind === 'mail.move' && data.to) await inner.move(messages, data.to)
    else if (change.kind === 'mail.remove') await inner.remove(messages)
    else return { failed: t('notices:mailOffline.cantSend') }
    reached(accountId, data.backend)
    return 'done'
  } catch (err) {
    if (isConnectionError(err)) {
      unreached(accountId, data.backend)
      throw err
    }
    if (messageGone(err)) return 'gone'
    const text = err instanceof Error ? err.message : String(err)
    // Kept and tried again with the next round: thrown as "unavailable for now" (503), which is what
    // the queue stops and waits for
    if (retryLater(err)) throw Object.assign(new Error(text), { status: 503 })
    return { failed: text }
  }
}

// Kept ahead: the last 30 days of each folder (or as chosen), with their texts and small attachments

const SKIP_ROLES = new Set(['junk', 'trash'])
const MAX_FOLDERS = 40
/** Pages read per folder: more when more days are kept */
const maxPages = (days: number): number => (days === Infinity ? 400 : days > 30 ? 45 : 15)
const EVERY_MS = 3 * 3_600_000

const runs = new Map<string, number>()

/**
 * Keeps the last 30 days of mail (or as many as chosen in Settings → Mail) of every folder (but Junk and
 * Trash) on this computer, with their texts and attachments up to 2 MB, a little at a time in the
 * background, every few hours while Mail is used, and at once when more days are chosen. Reading never
 * marks anything read. `still` says whether to go on (Mail still shows this kind of mail for the server).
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
  const days = offlineDays()
  if (!days) return
  // Added accounts are kept ahead as a set: one added since is kept at once, not hours later
  const ahead =
    kind === 'added'
      ? `${kind}/ahead/${accounts
          .map((a) => a.id)
          .sort()
          .join(',')}`
      : `${kind}/ahead`
  const last = await cacheGet<number>(accountId, STATE, ahead)
  if (!force && last && Date.now() - last < EVERY_MS) return
  // Asked again (more days chosen): the round going on stops, and this one starts over
  if (runs.has(key) && !force) return
  const run = Date.now()
  runs.set(key, run)
  const inner = mailBackend(accountId, kind)
  const since = days === Infinity ? 0 : Date.now() - days * 86_400_000
  const going = (): boolean =>
    runs.get(key) === run && still() && mailReachable(accountId, kind) && offlineDays() > 0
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
      for (let page = 0; page < maxPages(days) && going(); page++) {
        const r = await inner.list(folder, cursor, null)
        recent.push(...r.messages)
        cursor = r.next
        if (!cursor) complete = true
        if (!cursor || !r.messages.length || r.messages[r.messages.length - 1].date < since) break
      }
      const k = listKey(kind, folder)
      const kept = await cacheGet<KeptList>(accountId, LISTS, k)
      await cachePut(accountId, LISTS, k, {
        messages: mergeKept(kept?.messages ?? [], recent, complete, Date.now(), days),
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
    await window.hubbub.offline.prune(accountId, FILES, since).catch(() => 0)
    await dropLoneFiles(accountId)
    await cachePut(accountId, STATE, ahead, Date.now())
  } catch (err) {
    if (!isConnectionError(err)) console.warn('[mail] keeping mail ahead', err)
  } finally {
    if (runs.get(key) === run) runs.delete(key)
  }
}

/** Attachments kept for a text no longer kept go too */
async function dropLoneFiles(accountId: string): Promise<void> {
  const texts = new Set(await window.hubbub.offline.keys(accountId, BODIES).catch(() => [] as string[]))
  const files = await window.hubbub.offline.keys(accountId, FILES).catch(() => [] as string[])
  for (const f of files) {
    const text = f.slice(0, f.lastIndexOf('#'))
    if (!texts.has(text)) await window.hubbub.offline.remove(accountId, FILES, f).catch(() => undefined)
  }
}

/**
 * Settings → Mail changed how much mail is kept: what's older goes now (by its date alone), all of it
 * when none is kept; more days are read ahead at once (`ahead`, per server and kind of mail)
 */
export async function applyOfflineKeep(
  accountIds: string[],
  ahead: (accountId: string) => void
): Promise<void> {
  const days = offlineDays()
  const keep = usePrefs.getState().mailOfflineKeep
  await window.hubbub.offline.limits(offlineLimits(keep)).catch(() => undefined)
  for (const id of accountIds) {
    if (!days) {
      await window.hubbub.offline.clearKinds(id, [BODIES, FILES, LISTS]).catch(() => undefined)
      continue
    }
    if (days !== Infinity) {
      const since = Date.now() - days * 86_400_000
      await window.hubbub.offline.prune(id, BODIES, since, true).catch(() => 0)
      await window.hubbub.offline.prune(id, FILES, since, true).catch(() => 0)
    }
    ahead(id)
  }
}

/** The mail kept to read offline, gone for every server ("Clear offline data"); the Outbox stays */
export async function clearOfflineMail(accountIds: string[]): Promise<void> {
  // A round going on stops
  runs.clear()
  for (const id of accountIds) {
    await window.hubbub.offline.clearKinds(id, [BODIES, FILES, LISTS]).catch(() => undefined)
    // Read ahead again at the next round, not at once
    await cachePut(id, STATE, 'nextcloud/ahead', Date.now())
    await cachePut(id, STATE, 'imap/ahead', Date.now())
  }
}
