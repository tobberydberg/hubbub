// What Hubbub keeps in the window's localStorage besides the preferences (which zustand keeps with a version
// and a migration of their own, see store/prefs.ts): drafts, files waiting in a message box, note drafts and
// a few lists remembered for convenience. They share one version number, kept under its own key, so a later
// Hubbub can tell which shapes it reads and change them in a migration here: add a step to MIGRATIONS and
// raise STORED_VERSION. The readers below are tolerant either way: what isn't the shape asked for is left
// out, never let in to break the app later.
//
// Version 1 (Hubbub 1.0) keeps everything as it was before the version: nothing to change in what's there.

/** The version of what's kept, as this Hubbub writes it */
export const STORED_VERSION = 1
export const VERSION_KEY = 'hubbub-storage-version'

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** Steps from each version to the next: MIGRATIONS[n] takes version n to n + 1 */
const MIGRATIONS: Record<number, (store: Store) => void> = {
  // Before there was a version: the shapes are those of version 1
  0: () => undefined
}

/** The version what's kept was written by (0: before there was one) */
export function storedVersion(store: Store): number {
  const n = Number(store.getItem(VERSION_KEY) ?? 0)
  return Number.isInteger(n) && n >= 0 ? n : 0
}

/**
 * Brings what's kept up to this version. What a later Hubbub wrote (after going back to this one) is left as
 * it is, and so is its version: the tolerant readers take what they can of it.
 */
export function migrateStoredState(store: Store): { from: number; to: number } {
  const from = storedVersion(store)
  if (from >= STORED_VERSION) return { from, to: from }
  for (let v = from; v < STORED_VERSION; v++) MIGRATIONS[v]?.(store)
  try {
    store.setItem(VERSION_KEY, String(STORED_VERSION))
  } catch {
    // Storage full or off: done again next time, which changes nothing
  }
  return { from, to: STORED_VERSION }
}

let migrated = false

/** Migrates the window's localStorage once, before the first thing is read from it */
function ready(store: Store): void {
  if (migrated || typeof localStorage === 'undefined' || store !== localStorage) return
  migrated = true
  try {
    migrateStoredState(store)
  } catch {
    // Storage off: nothing to migrate
  }
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)

function parse(store: Store, key: string): unknown {
  ready(store)
  try {
    const raw = store.getItem(key)
    return raw === null ? undefined : (JSON.parse(raw) as unknown)
  } catch {
    return undefined
  }
}

/** A kept map of key to value, with only the values that are `ok`; nothing kept or not a map: empty */
export function readStoredMap<T>(
  key: string,
  ok: (value: unknown) => value is T,
  store: Store = localStorage
): Record<string, T> {
  const kept = parse(store, key)
  if (!isPlainObject(kept)) return {}
  const out: Record<string, T> = {}
  for (const [k, v] of Object.entries(kept)) if (ok(v)) out[k] = v
  return out
}

/** A kept list, with only the items that are `ok`; nothing kept or not a list: empty */
export function readStoredList<T>(
  key: string,
  ok: (value: unknown) => value is T,
  store: Store = localStorage
): T[] {
  const kept = parse(store, key)
  return Array.isArray(kept) ? kept.filter(ok) : []
}

export const isString = (v: unknown): v is string => typeof v === 'string'

export const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** A list whose items are all `ok` (else left out whole: a list half kept would read as something else) */
export const listOf =
  <T>(ok: (v: unknown) => v is T) =>
  (v: unknown): v is T[] =>
    Array.isArray(v) && v.every(ok)

/** An object with these fields of type string (others may be there too) */
export const withStrings =
  <K extends string>(...fields: K[]) =>
  (v: unknown): v is Record<K, string> =>
    isPlainObject(v) && fields.every((f) => typeof v[f] === 'string')
