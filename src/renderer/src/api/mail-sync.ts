import { retryAfterMs } from '@renderer/lib/replay-status'

// Asking Nextcloud Mail to bring its copy of a mailbox up to date with the mail server, the way its own
// web page does. One place for every part that asks (the mail list, new-mail checks, invitations from
// mail, contact suggestions), because the request is easy to make heavy for the server:
// - without the ids of messages already known, Mail answers with every message in the mailbox (hundreds
//   of MB of server memory for a large one), so a few known ids are always sent: the newest ones, which
//   makes the answer what arrived after them;
// - each request makes the server sign in to the mail server, so the parts share one: a mailbox synced a
//   moment ago isn't synced again, and after a failure the next tries wait longer and longer.

const MAIL = '/index.php/apps/mail/api'

/** How many of a mailbox's newest messages are sent as known */
const KNOWN = 20
/** A mailbox synced less than this ago isn't synced again */
const MIN_GAP = 60_000
/** The wait after a failed sync: doubled with each failure in a row, up to the longest */
const WAIT_FIRST = 2 * 60_000
const WAIT_MAX = 30 * 60_000
const STORE = 'hubbub.mailSyncKnown'

export interface MailSyncResult {
  ok: boolean
  status: number
  error?: string
  /** Not asked: synced a moment ago (`recent`), or waiting after a failure (`waiting`) */
  skipped?: 'recent' | 'waiting'
}

/** A known message: its id in Mail and when it was sent (s) */
type Known = [id: number, date: number]

interface Entry {
  /** When it last synced */
  at: number
  fails: number
  waitUntil: number
  running?: Promise<MailSyncResult>
  /** Hubbub put messages in it while it was syncing: the sync that's running may have missed them */
  changed?: boolean
}

const entries = new Map<string, Entry>()

function loadKnown(): Record<string, Known[]> {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(STORE) ?? '{}')
    return all && typeof all === 'object' ? (all as Record<string, Known[]>) : {}
  } catch {
    return {}
  }
}

function knownOf(key: string): Known[] {
  const list = loadKnown()[key]
  return Array.isArray(list) ? list.filter((k) => Array.isArray(k) && Number.isFinite(k[0])) : []
}

function keepKnown(key: string, list: Known[]): void {
  const newest = [...new Map(list.map((k) => [k[0], k])).values()]
    .sort((a, b) => b[1] - a[1] || b[0] - a[0])
    .slice(0, KNOWN)
  try {
    const all = loadKnown()
    if (newest.length) all[key] = newest
    else delete all[key]
    localStorage.setItem(STORE, JSON.stringify(all))
  } catch {
    // Not kept: the next sync asks for the newest messages first
  }
}

/** Nextcloud Mail answers some requests as {status, data} */
const unwrap = (r: unknown): unknown => {
  const x = r as { data?: unknown } | null
  return x && typeof x === 'object' && !Array.isArray(x) && 'data' in x ? x.data : r
}

const asKnown = (list: unknown): Known[] =>
  (Array.isArray(list) ? list : [])
    .map(
      (m: { databaseId?: unknown; dateInt?: unknown }) =>
        [Number(m?.databaseId), Number(m?.dateInt) || 0] as Known
    )
    .filter((k) => Number.isFinite(k[0]))

/** Mail hasn't copied the mailbox yet: 412 in older versions, 428 when syncing and 400 when listing in newer ones */
const notCopied = (status: number, listing = false): boolean =>
  status === 409 || status === 412 || status === 428 || (listing && status === 400)

type Answer = { ok: boolean; status: number; data: unknown; headers?: Record<string, string>; error?: string }

const post = (accountId: string, mailboxId: number, body: Record<string, unknown>): Promise<Answer> =>
  window.hubbub.ocs({
    accountId,
    method: 'POST',
    path: `${MAIL}/mailboxes/${mailboxId}/sync`,
    body,
    timeoutMs: 120_000
  })

/** The mailbox's first messages as Mail lists them (the newest, unless the user has Mail sort the oldest first) */
const firstMessages = (accountId: string, mailboxId: number): Promise<Answer> =>
  window.hubbub.ocs({
    accountId,
    method: 'GET',
    path: `${MAIL}/messages`,
    query: { mailboxId, limit: KNOWN, view: 'singleton' },
    timeoutMs: 60_000
  })

async function run(accountId: string, mailboxId: number, key: string, init: boolean): Promise<Answer> {
  if (init) return post(accountId, mailboxId, { init: true })
  let known = knownOf(key)
  if (!known.length) {
    let first = await firstMessages(accountId, mailboxId)
    if (!first.ok && notCopied(first.status, true)) {
      const copied = await post(accountId, mailboxId, { init: true })
      if (!copied.ok) return copied
      first = await firstMessages(accountId, mailboxId)
    }
    if (!first.ok) return first
    known = asKnown(unwrap(first.data))
  }
  const res = await post(accountId, mailboxId, { ids: known.map((k) => k[0]), init: false })
  if (!res.ok) return notCopied(res.status) ? post(accountId, mailboxId, { init: true }) : res
  const data = unwrap(res.data) as {
    newMessages?: unknown
    changedMessages?: unknown
    vanishedMessages?: unknown
  } | null
  const gone = new Set((Array.isArray(data?.vanishedMessages) ? data.vanishedMessages : []).map(Number))
  keepKnown(key, [
    ...asKnown(data?.newMessages),
    ...asKnown(data?.changedMessages),
    ...known.filter((k) => !gone.has(k[0]))
  ])
  return res
}

/**
 * Brings Mail's copy of a mailbox up to date with the mail server. `init` for a mailbox Mail hasn't copied
 * yet (asked by itself when Mail says so); it is always sent. Otherwise nothing is sent for a mailbox that
 * synced less than `minGapMs` ago or is waiting after a failure. Never throws for the server's answer.
 */
export function syncMailbox(
  accountId: string,
  mailboxId: number,
  opts: { init?: boolean; minGapMs?: number } = {},
  now: () => number = Date.now
): Promise<MailSyncResult> {
  const key = `${accountId}/${mailboxId}`
  const entry = entries.get(key) ?? { at: 0, fails: 0, waitUntil: 0 }
  entries.set(key, entry)
  if (entry.running) return entry.running
  if (!opts.init) {
    if (now() < entry.waitUntil) return Promise.resolve({ ok: true, status: 0, skipped: 'waiting' })
    if (entry.at && now() - entry.at < (opts.minGapMs ?? MIN_GAP))
      return Promise.resolve({ ok: true, status: 0, skipped: 'recent' })
  }
  entry.running = run(accountId, mailboxId, key, !!opts.init)
    .catch((err): Answer => ({
      ok: false,
      status: 0,
      data: null,
      error: err instanceof Error ? err.message : String(err)
    }))
    .then((res) => {
      entry.running = undefined
      if (res.ok) {
        entry.at = entry.changed ? 0 : now()
        entry.changed = false
        entry.fails = 0
        entry.waitUntil = 0
        return { ok: true, status: res.status }
      }
      entry.fails++
      const wait = Math.min(WAIT_FIRST * 2 ** (entry.fails - 1), WAIT_MAX)
      entry.waitUntil = now() + Math.max(wait, retryAfterMs(res.headers?.['retry-after']) ?? 0)
      const data = res.data as { message?: string; data?: { message?: string } } | null
      const error = data?.message || data?.data?.message || res.error || `HTTP ${res.status}`
      return { ok: false, status: res.status, error }
    })
  return entry.running
}

/**
 * Hubbub itself moved messages into a mailbox: Mail's copy of it lacks them until it syncs, so the next
 * sync is sent even if one was a moment ago (or is running). Without it, messages moved back with Undo
 * stayed away from the list for a minute or more.
 */
export function mailboxChanged(accountId: string, mailboxId: number): void {
  const entry = entries.get(`${accountId}/${mailboxId}`)
  if (!entry) return
  entry.at = 0
  if (entry.running) entry.changed = true
}

/** For tests: forgets what synced when */
export function resetMailSync(): void {
  entries.clear()
}
