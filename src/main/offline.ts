import { app } from 'electron'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import type { OfflineUsage } from '@shared/ipc'

// What Hubbub keeps on this computer to work without a connection: mail, calendars, tasks and notes as
// last read, and the changes made offline that wait to be sent. One folder per server in the user data
// folder (offline/<account>/), a file per entry, gone with the server. Each kind ("bucket") has a size
// it may take: past it, what was used longest ago goes first.

/** Bytes each kind may take per server; mail bodies are by far the most (set from Settings → Mail) */
const BUDGETS: Record<string, number> = {
  'mail-body': 200 * 1024 * 1024,
  'mail-file': 500 * 1024 * 1024,
  'mail-list': 30 * 1024 * 1024,
  calendar: 30 * 1024 * 1024,
  tasks: 20 * 1024 * 1024,
  notes: 30 * 1024 * 1024
}
const DEFAULT_BUDGET = 10 * 1024 * 1024
/** The kinds whose size Settings sets (how much mail is kept to read offline) */
const SETTABLE = new Set(['mail-body', 'mail-file', 'mail-list'])
/**
 * Kept whatever their size, never dropped to make room: mail waiting in the Outbox, and the changes made
 * offline that wait to be sent (what the user did, which is nowhere else)
 */
const UNBOUNDED = new Set(['outbox', 'queue'])
/** Never cleared or pruned with the rest either: only sending them, or removing the server, takes them away */
const PROTECTED = new Set(['queue'])
/** One entry larger than this isn't kept (a mail with a huge text); a message in the Outbox may be larger */
const MAX_ENTRY = 5 * 1024 * 1024
const MAX_OUTBOX_ENTRY = 80 * 1024 * 1024

interface Entry {
  bucket: string
  key: string
  size: number
  /** Last written or read, ms */
  at: number
  /** What it's about is from, ms (a mail's date): what's older than wanted can be dropped */
  date?: number
}

/**
 * The version of the index, so a later Hubbub can tell what it reads. An index without one (from before) is
 * read as this version; one from a later Hubbub is made again from the files, which this one can read.
 */
export const OFFLINE_INDEX_VERSION = 1

interface Index {
  v?: number
  entries: Record<string, Entry>
}

const VALID_ID = /^[\w.-]{1,128}$/
const VALID_BUCKET = /^[a-z][a-z-]{0,31}$/

const root = (): string => join(app.getPath('userData'), 'offline')

function dirOf(accountId: string): string {
  if (!VALID_ID.test(accountId)) throw new Error('Invalid account')
  return join(root(), accountId)
}

const fileName = (bucket: string, key: string): string =>
  `${bucket}-${createHash('sha256').update(key).digest('hex').slice(0, 40)}.json`

const indexes = new Map<string, Index>()
const indexTimers = new Map<string, ReturnType<typeof setTimeout>>()

function indexOf(accountId: string): Index {
  let index = indexes.get(accountId)
  if (index) return index
  const dir = dirOf(accountId)
  try {
    const file = join(dir, 'index.json')
    if (existsSync(file)) index = JSON.parse(readFileSync(file, 'utf8')) as Index
  } catch {
    // Made again from the files below
  }
  const readable = !!index?.entries && typeof index.entries === 'object' && !Array.isArray(index.entries)
  if (!index || !readable || (index.v ?? 1) > OFFLINE_INDEX_VERSION) index = rebuild(dir)
  index.v = OFFLINE_INDEX_VERSION
  indexes.set(accountId, index)
  return index
}

/** The index made again from the files (it was lost, or never written) */
function rebuild(dir: string): Index {
  const index: Index = { v: OFFLINE_INDEX_VERSION, entries: {} }
  if (!existsSync(dir)) return index
  for (const name of readdirSync(dir)) {
    const bucket = /^([a-z][a-z-]*)-[0-9a-f]{40}\.json$/.exec(name)?.[1]
    if (!bucket) continue
    try {
      const file = join(dir, name)
      const { key } = JSON.parse(readFileSync(file, 'utf8')) as { key: string }
      const st = statSync(file)
      index.entries[name] = { bucket, key, size: st.size, at: st.mtimeMs }
    } catch {
      // Unreadable: left for the size check to never count
    }
  }
  return index
}

/** Writes the index a moment later (reads touch it often) */
function saveIndex(accountId: string): void {
  if (indexTimers.has(accountId)) return
  indexTimers.set(
    accountId,
    setTimeout(() => {
      indexTimers.delete(accountId)
      writeIndex(accountId)
    }, 2000)
  )
}

function writeIndex(accountId: string): void {
  const index = indexes.get(accountId)
  if (!index) return
  try {
    const dir = dirOf(accountId)
    if (!existsSync(dir)) return
    atomicWrite(join(dir, 'index.json'), JSON.stringify(index))
  } catch (err) {
    console.error('[offline] index', err)
  }
}

function atomicWrite(file: string, text: string): void {
  const tmp = `${file}.tmp`
  writeFileSync(tmp, text, { encoding: 'utf8', mode: 0o600 })
  renameSync(tmp, file)
}

function check(accountId: string, bucket: string): void {
  if (!VALID_ID.test(accountId)) throw new Error('Invalid account')
  if (!VALID_BUCKET.test(bucket)) throw new Error('Invalid kind')
}

export function offlineGet(accountId: string, bucket: string, key: string): unknown {
  check(accountId, bucket)
  const name = fileName(bucket, key)
  const file = join(dirOf(accountId), name)
  if (!existsSync(file)) return null
  try {
    const value = JSON.parse(readFileSync(file, 'utf8')) as { key: string; value: unknown }
    if (value.key !== key) return null
    const entry = indexOf(accountId).entries[name]
    if (entry) {
      entry.at = Date.now()
      saveIndex(accountId)
    }
    return value.value
  } catch {
    return null
  }
}

/** The keys kept of a kind (to know what's there without reading it all) */
export function offlineKeys(accountId: string, bucket: string): string[] {
  check(accountId, bucket)
  return Object.values(indexOf(accountId).entries)
    .filter((e) => e.bucket === bucket)
    .map((e) => e.key)
}

export function offlinePut(
  accountId: string,
  bucket: string,
  key: string,
  value: unknown,
  date?: number
): boolean {
  check(accountId, bucket)
  const text = JSON.stringify({ key, value })
  if (text.length > (UNBOUNDED.has(bucket) ? MAX_OUTBOX_ENTRY : MAX_ENTRY)) return false
  const dir = dirOf(accountId)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const name = fileName(bucket, key)
  atomicWrite(join(dir, name), text)
  const index = indexOf(accountId)
  index.entries[name] = {
    bucket,
    key,
    size: Buffer.byteLength(text),
    at: Date.now(),
    ...(date ? { date } : {})
  }
  trim(accountId, bucket)
  saveIndex(accountId)
  return true
}

export function offlineRemove(accountId: string, bucket: string, key: string): void {
  check(accountId, bucket)
  const name = fileName(bucket, key)
  drop(accountId, name)
  saveIndex(accountId)
}

/**
 * Drops what's older than `before` (by its date, and not read since), of a kind; `strict`: by its date
 * alone (fewer days chosen to keep)
 */
export function offlinePrune(accountId: string, bucket: string, before: number, strict = false): number {
  check(accountId, bucket)
  if (PROTECTED.has(bucket)) return 0
  const index = indexOf(accountId)
  let n = 0
  for (const [name, e] of Object.entries(index.entries)) {
    if (e.bucket === bucket && e.date !== undefined && e.date < before && (strict || e.at < before)) {
      drop(accountId, name)
      n++
    }
  }
  if (n) saveIndex(accountId)
  return n
}

function drop(accountId: string, name: string): void {
  delete indexOf(accountId).entries[name]
  try {
    unlinkSync(join(dirOf(accountId), name))
  } catch {
    // Gone already
  }
}

/** Keeps a kind within its size: what was used longest ago goes */
function trim(accountId: string, bucket: string): void {
  if (UNBOUNDED.has(bucket)) return
  const budget = BUDGETS[bucket] ?? DEFAULT_BUDGET
  const index = indexOf(accountId)
  const list = Object.entries(index.entries).filter(([, e]) => e.bucket === bucket)
  let total = list.reduce((n, [, e]) => n + e.size, 0)
  if (total <= budget) return
  list.sort(([, a], [, b]) => a.at - b.at)
  for (const [name, e] of list) {
    if (total <= budget * 0.9) break
    drop(accountId, name)
    total -= e.size
  }
}

/**
 * How much the kinds Settings sets may take (bytes), for every server; what's kept is made to fit at once.
 * Others are left as they are.
 */
export function offlineSetLimits(limits: Record<string, number>, accountIds: string[]): void {
  for (const [bucket, bytes] of Object.entries(limits ?? {})) {
    if (!SETTABLE.has(bucket) || !Number.isFinite(bytes) || bytes < 0) continue
    BUDGETS[bucket] = Math.min(bytes, 8 * 1024 * 1024 * 1024)
  }
  for (const id of accountIds) {
    if (!VALID_ID.test(id) || !existsSync(dirOf(id))) continue
    for (const bucket of SETTABLE) trim(id, bucket)
    saveIndex(id)
  }
}

/** Everything of some kinds kept for a server, gone ("Clear offline data") */
export function offlineClearKinds(accountId: string, buckets: string[]): void {
  for (const bucket of buckets) check(accountId, bucket)
  const index = indexOf(accountId)
  for (const [name, e] of Object.entries(index.entries))
    if (buckets.includes(e.bucket) && !PROTECTED.has(e.bucket)) drop(accountId, name)
  saveIndex(accountId)
}

/**
 * Which of some entries of a kind have these words in a text field of theirs (`field`, as "body.text"),
 * without telling case apart: the words each has, by key. For searching mail kept offline.
 */
export function offlineFind(
  accountId: string,
  bucket: string,
  keys: string[],
  words: string[],
  field: string
): Record<string, string[]> {
  check(accountId, bucket)
  const wanted = words.map((w) => w.toLowerCase()).filter(Boolean)
  const path = field.split('.').filter(Boolean)
  const found: Record<string, string[]> = {}
  if (!wanted.length) return found
  const dir = dirOf(accountId)
  for (const key of keys.slice(0, 20_000)) {
    const file = join(dir, fileName(bucket, String(key)))
    if (!existsSync(file)) continue
    try {
      const entry = JSON.parse(readFileSync(file, 'utf8')) as { key: string; value: unknown }
      if (entry.key !== key) continue
      let v: unknown = entry.value
      for (const p of path) v = v && typeof v === 'object' ? (v as Record<string, unknown>)[p] : undefined
      if (typeof v !== 'string') continue
      const text = v.toLowerCase()
      const has = wanted.filter((w) => text.includes(w))
      if (has.length) found[key] = has
    } catch {
      // Unreadable: not found
    }
  }
  return found
}

export function offlineUsage(accountId: string): OfflineUsage {
  const usage: OfflineUsage = {}
  for (const e of Object.values(indexOf(accountId).entries)) {
    const u = (usage[e.bucket] ??= { count: 0, bytes: 0 })
    u.count++
    u.bytes += e.size
  }
  return usage
}

/** Everything kept for a server, gone (the server was removed) */
export function offlineClear(accountId: string): void {
  const timer = indexTimers.get(accountId)
  if (timer) clearTimeout(timer)
  indexTimers.delete(accountId)
  indexes.delete(accountId)
  try {
    rmSync(dirOf(accountId), { recursive: true, force: true })
  } catch (err) {
    console.error('[offline] clear', err)
  }
}

/** Servers removed while Hubbub wasn't running (or before this was kept) leave nothing behind */
export function offlineClearOthers(accountIds: string[]): void {
  try {
    if (!existsSync(root())) return
    for (const name of readdirSync(root())) {
      if (!accountIds.includes(name) && statSync(join(root(), name)).isDirectory()) offlineClear(name)
    }
  } catch (err) {
    console.error('[offline] clean up', err)
  }
}

/** The indexes as they are, written before quitting */
export function offlineFlush(): void {
  for (const [accountId, timer] of indexTimers) {
    clearTimeout(timer)
    writeIndex(accountId)
  }
  indexTimers.clear()
}
