import { t } from '@renderer/i18n'
import { create } from 'zustand'
import { isConnectionError } from '@renderer/lib/connection'
import { RetryBook, keepingRetries, shouldRetry } from '@renderer/lib/replay-status'
import {
  addChange,
  changeId,
  keptQueue,
  readQueue,
  replayChanges,
  type ChangeOp,
  type Fold,
  type PendingChange,
  type ReplayOutcome
} from '@renderer/lib/offline-queue'
import { showToast, useApp } from '@renderer/store/app'

// Working without a connection: Mail, Calendar, Tasks and Notes show what was last read (kept on this
// computer by the main process, per server), and what you change meanwhile waits here, in order, kept
// across restarts. When the server can be reached again the changes are sent; one that can't be made
// any more (changed elsewhere meanwhile, or refused) is said in a toast, and listed with the changes
// waiting, top right. A change the server didn't take for now (it's busy, down for maintenance, asks to
// sign in again) is not refused: it stays, and is tried again after a while (see lib/replay-status).

export type { PendingChange } from '@renderer/lib/offline-queue'

/** A change that couldn't be made, to tell */
export interface ChangeProblem {
  id: string
  label: string
  text: string
  at: number
}

interface OfflineStore {
  /** Changes waiting to be sent, per server */
  queues: Record<string, PendingChange[]>
  /** Changes that couldn't be made, per server, until looked at */
  problems: Record<string, ChangeProblem[]>
  /** Sending the changes now, per server */
  sending: Record<string, boolean>
  /** Parts showing what's kept on this computer for want of a connection, per server */
  cached: Record<string, string[]>
}

export const useOffline = create<OfflineStore>(() => ({ queues: {}, problems: {}, sending: {}, cached: {} }))

/** A part's message to show when it needs the server and can't reach it */
export class NeedsConnection extends Error {}

// The changes waiting are kept in a kind of their own, which is never trimmed or cleared to make room
// (they are what the user did, and are nowhere else). Before, they were with the session's state.
const QUEUE_BUCKET = 'queue'
const QUEUE_KEY = 'queue'
const OLD_QUEUE_BUCKET = 'state'

// Kept on this computer: reading and writing never fail the part using them

export async function cacheGet<T>(accountId: string, bucket: string, key: string): Promise<T | null> {
  try {
    return await window.hubbub.offline.get<T>(accountId, bucket, key)
  } catch {
    return null
  }
}

export async function cachePut(
  accountId: string,
  bucket: string,
  key: string,
  value: unknown,
  date?: number
): Promise<void> {
  try {
    await window.hubbub.offline.put(accountId, bucket, key, value, date)
  } catch (err) {
    console.warn('[offline] keep', bucket, err)
  }
}

export async function cacheRemove(accountId: string, bucket: string, key: string): Promise<void> {
  await window.hubbub.offline.remove(accountId, bucket, key).catch(() => undefined)
}

/** Whether the server answered last time it was asked (as the room list polling knows it) */
export function serverReachable(accountId: string): boolean {
  const s = useApp.getState()
  return s.networkOnline && s.accounts[accountId]?.status === 'online'
}

/** A part shows what's kept on this computer (or no longer) */
export function showingCached(accountId: string, part: string, on: boolean): void {
  const now = useOffline.getState().cached[accountId] ?? []
  if (on === now.includes(part)) return
  useOffline.setState((s) => ({
    cached: { ...s.cached, [accountId]: on ? [...now, part] : now.filter((p) => p !== part) }
  }))
}

export const useShowingCached = (accountId: string | undefined, part: string): boolean =>
  useOffline((s) => (accountId ? (s.cached[accountId] ?? []).includes(part) : false))

// The changes waiting

/** The changes waiting for a server */
export const pendingChanges = (accountId: string): PendingChange[] =>
  useOffline.getState().queues[accountId] ?? []

/** Those waiting for one thing */
export const pendingFor = (accountId: string, target: string): PendingChange[] =>
  pendingChanges(accountId).filter((c) => c.target === target)

const loaded = new Map<string, Promise<void>>()

/** The changes kept for a server, read once */
function loadQueue(accountId: string): Promise<void> {
  let done = loaded.get(accountId)
  if (!done) {
    done = (async () => {
      const now = await cacheGet<unknown>(accountId, QUEUE_BUCKET, QUEUE_KEY)
      const kept = readQueue(now ?? (await cacheGet<unknown>(accountId, OLD_QUEUE_BUCKET, QUEUE_KEY)))
      if (!kept.length) return
      // Changes made meanwhile come after those kept
      useOffline.setState((s) => ({
        queues: { ...s.queues, [accountId]: [...kept, ...(s.queues[accountId] ?? [])] }
      }))
    })()
    loaded.set(accountId, done)
  }
  return done
}

/** Resolves once the changes kept for a server are read (those made meanwhile come after them) */
export const queueReady = (accountId: string): Promise<void> => loadQueue(accountId)

/** A removed server's changes, gone from here too (the main process takes away what it kept) */
export function forgetQueue(accountId: string): void {
  loaded.delete(accountId)
  useOffline.setState((s) => {
    const { [accountId]: _q, ...queues } = s.queues
    const { [accountId]: _p, ...problems } = s.problems
    return { queues, problems }
  })
}

/** Servers whose changes couldn't be written to this computer (said once, until it works again) */
const unkept = new Set<string>()
/** Servers whose queue is in its own kind now (the one kept with the session's state is gone) */
const moved = new Set<string>()

async function setQueue(accountId: string, queue: PendingChange[]): Promise<void> {
  useOffline.setState((s) => ({ queues: { ...s.queues, [accountId]: queue } }))
  let kept = false
  try {
    kept = await window.hubbub.offline.put(accountId, QUEUE_BUCKET, QUEUE_KEY, keptQueue(queue))
  } catch (err) {
    console.warn('[offline] keep the changes waiting', err)
  }
  if (!kept) {
    // Not written (the disk is full, or can't be written to): they're still sent from here, but a restart
    // would lose them, so it's said rather than kept quiet
    if (queue.length && !unkept.has(accountId)) {
      unkept.add(accountId)
      showToast(t('notices:offline.notKept'), 'error', undefined, 15_000)
    }
    return
  }
  unkept.delete(accountId)
  if (!moved.has(accountId)) {
    moved.add(accountId)
    void cacheRemove(accountId, OLD_QUEUE_BUCKET, QUEUE_KEY)
  }
}

export interface NewChange<D> {
  target: string
  kind: string
  op: ChangeOp
  label: string
  data: D
  base?: string | null
  /** Changes in different lanes don't wait for each other (mail from a mail server, and Nextcloud) */
  lane?: string
  /** Held from the start, with the reason (a chat message the server refused when it was sent) */
  error?: string
}

/** Changes being sent right now, per server: a change made meanwhile isn't folded into them */
const sendingIds = new Map<string, Set<string>>()

/** Keeps a change to send when the connection is back */
export async function queueChange<D>(accountId: string, change: NewChange<D>, fold?: Fold): Promise<void> {
  await loadQueue(accountId)
  const next: PendingChange = { id: changeId(), at: Date.now(), ...change }
  const locked = sendingIds.get(accountId) ?? new Set<string>()
  const queue = pendingChanges(accountId)
  const busy = queue.filter((c) => locked.has(c.id))
  await setQueue(accountId, [
    ...busy,
    ...addChange(
      queue.filter((c) => !locked.has(c.id)),
      next,
      fold
    )
  ])
}

/** Changes the waiting changes (to take one back, or give one what it now refers to) */
export async function editQueue(
  accountId: string,
  fn: (queue: PendingChange[]) => PendingChange[]
): Promise<void> {
  await loadQueue(accountId)
  await setQueue(accountId, fn(pendingChanges(accountId)))
}

type Replayer = (accountId: string, change: PendingChange) => Promise<ReplayOutcome>

const replayers = new Map<string, Replayer>()

/** How a part sends its changes ("mail" for "mail.flags", …) */
export function registerReplay(part: string, fn: Replayer): void {
  replayers.set(part, fn)
}

const running = new Map<string, Promise<void>>()

/** The tries that didn't pass: how long each server's changes wait before the next */
const retries = new RetryBook()
const laneKey = (accountId: string, lane: string): string => `${accountId}|${lane}`

/**
 * Whether a lane's changes can be tried: Nextcloud's own only while it answers (as the room list
 * polling knows it); a mail server's and Microsoft's whenever there's a network, since they don't follow
 * Nextcloud's connection. `auto`: not before the wait after a try that didn't pass is over.
 */
function laneReady(accountId: string, lane: string, auto: boolean): boolean {
  if (!navigator.onLine) return false
  if (!lane && !serverReachable(accountId)) return false
  return !auto || retries.due(laneKey(accountId, lane))
}

/**
 * Sends the changes waiting for a server, in order (lane by lane). `auto`: tried by Hubbub itself now and
 * then, which waits longer after each try the server didn't take; asked for by hand, they're tried at once.
 */
export function replayPending(accountId: string, auto = false): Promise<void> {
  const now = running.get(accountId)
  if (now) return now
  const run = replay(accountId, auto).finally(() => running.delete(accountId))
  running.set(accountId, run)
  return run
}

async function replay(accountId: string, auto: boolean): Promise<void> {
  await loadQueue(accountId)
  const queue = pendingChanges(accountId)
  // Those held (a message that couldn't be sent) wait to be tried again by hand
  const lanes = [...new Set(queue.filter((c) => !c.error).map((c) => c.lane ?? ''))].filter((lane) =>
    laneReady(accountId, lane, auto)
  )
  if (!lanes.length) return
  useOffline.setState((s) => ({ sending: { ...s.sending, [accountId]: true } }))
  sendingIds.set(accountId, new Set(queue.map((c) => c.id)))
  let sent = 0
  const problems: ChangeProblem[] = []
  const held: ChangeProblem[] = []
  try {
    for (const lane of lanes) {
      const mine = (c: PendingChange): boolean => (c.lane ?? '') === lane
      const ids = new Set(
        pendingChanges(accountId)
          .filter(mine)
          .map((c) => c.id)
      )
      const result = await replayChanges(
        pendingChanges(accountId).filter(mine),
        keepingRetries(
          (change) => {
            const part = replayers.get(change.kind.split('.')[0])
            return part ? part(accountId, change) : Promise.resolve({ failed: t('notices:offline.cantSend') })
          },
          retries,
          laneKey(accountId, lane)
        ),
        {
          // Not sent for now (no connection, or the server didn't take it): it and those after it stay
          isConnectionError: shouldRetry,
          // What's left in this lane, with the other lanes' changes (also those made meanwhile). One kept
          // stays as it is now (a part may have noted how far it got), with the reason it was held
          onProgress: (remaining) => {
            const keep = new Map(remaining.map((c) => [c.id, c]))
            return setQueue(
              accountId,
              pendingChanges(accountId).flatMap((c) => {
                if (!ids.has(c.id)) return [c]
                const left = keep.get(c.id)
                if (!left) return []
                return [left.error === c.error ? c : { ...c, error: left.error }]
              })
            )
          }
        }
      )
      sent += result.sent
      for (const p of result.problems) {
        // A held one stays with the changes waiting, with its reason
        if (p.kind === 'held')
          held.push({ id: p.change.id, label: p.change.label, text: p.text, at: Date.now() })
        else problems.push({ id: p.change.id, label: p.change.label, text: p.text, at: Date.now() })
      }
    }
  } finally {
    sendingIds.delete(accountId)
    useOffline.setState((s) => ({ sending: { ...s.sending, [accountId]: false } }))
  }
  for (const h of held)
    showToast(t('notices:offline.notDone', { label: h.label, text: h.text }), 'error', undefined, 10_000)
  if (problems.length) {
    useOffline.setState((s) => ({
      problems: { ...s.problems, [accountId]: [...(s.problems[accountId] ?? []), ...problems] }
    }))
    const one = problems[0]
    showToast(
      problems.length === 1
        ? t('notices:offline.notDone', { label: one.label, text: one.text })
        : t('notices:offline.notMade', { count: problems.length }),
      'error',
      undefined,
      10_000
    )
  } else if (sent && !pendingChanges(accountId).length) {
    showToast(t('notices:offline.done', { count: sent }))
  }
}

/** Tries a held change again (a message that couldn't be sent): it's sent with the others, in its place */
export async function retryChange(accountId: string, id: string): Promise<void> {
  await editQueue(accountId, (queue) =>
    queue.map((c) => (c.id === id ? (({ error: _e, ...rest }) => rest)(c) : c))
  )
  await replayPending(accountId)
}

/** Forgets the changes that couldn't be made (looked at) */
export function dismissProblems(accountId: string): void {
  useOffline.setState((s) => ({ problems: { ...s.problems, [accountId]: [] } }))
}

/**
 * Makes a change now, or keeps it to send later: right away when the server isn't reachable, else
 * when trying fails for want of a connection. true when it was kept for later.
 */
export async function nowOrLater<D>(
  accountId: string,
  reachable: boolean,
  attempt: () => Promise<unknown>,
  change: NewChange<D>,
  fold?: Fold
): Promise<boolean> {
  if (reachable && !pendingFor(accountId, change.target).length) {
    try {
      await attempt()
      return false
    } catch (err) {
      if (!isConnectionError(err)) throw err
    }
  }
  await queueChange(accountId, change, fold)
  return true
}

let timer: ReturnType<typeof setInterval> | null = null

/** Reads the changes kept for every server, and sends them whenever a server can be reached again */
export function startOffline(): void {
  if (timer) return
  const accountIds = (): string[] => Object.keys(useApp.getState().accounts)
  for (const id of accountIds()) void loadQueue(id).then(() => replayPending(id, true))
  let was: Record<string, string | undefined> = {}
  let network = useApp.getState().networkOnline
  useApp.subscribe((s) => {
    const now: Record<string, string | undefined> = {}
    // The computer's network back, while the server never seemed gone
    const networkBack = s.networkOnline && !network
    network = s.networkOnline
    for (const [id, a] of Object.entries(s.accounts)) {
      now[id] = a.status
      if (!loaded.has(id)) void loadQueue(id)
      // Back online
      const back = a.status === 'online' && (was[id] !== 'online' || networkBack)
      if (back && pendingChanges(id).length) void replayPending(id)
    }
    was = now
  })
  // Tried again now and then: mail from a mail server doesn't follow Nextcloud's connection, and a change
  // the server didn't take for now waits its time (longer after each try)
  timer = setInterval(() => {
    for (const id of accountIds()) if (pendingChanges(id).length) void replayPending(id, true)
  }, 30_000)
}
