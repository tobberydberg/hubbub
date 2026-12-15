import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, join, relative, resolve, sep } from 'node:path'
import { safeFileName } from './file-name'

// Files for chat messages written without a connection: a copy of each is kept on this computer until
// the message is sent (or the file taken out), so it goes up when the connection is back, whatever
// happens to the original meanwhile. One folder per server, one per file in it (chat-outbox/<server>/
// <id>/<name>), gone with the server. Names come from the page: only a plain name, in its own folder.

const VALID_ACCOUNT = /^[\w.-]{1,128}$/
const VALID_ID = /^[\w-]{1,64}$/

const root = (): string => join(app.getPath('userData'), 'chat-outbox')

function accountDir(accountId: string): string {
  if (!VALID_ACCOUNT.test(accountId) || accountId === '.' || accountId === '..')
    throw new Error('Invalid account')
  return join(root(), accountId)
}

function copyDir(accountId: string, id: string): string {
  if (!VALID_ID.test(id)) throw new Error('Invalid copy')
  return join(accountDir(accountId), id)
}

/** Where a copy is: only ever inside its own folder */
export function copyPath(accountId: string, id: string, name: string): string {
  const dir = copyDir(accountId, id)
  const file = resolve(dir, safeFileName(String(name)))
  const rel = relative(dir, file)
  if (!rel || rel.startsWith('..') || rel.includes(sep)) throw new Error('Invalid name')
  return file
}

/** Keeps a copy of a file; gives the name it's kept under, and its size */
export function keepCopy(
  accountId: string,
  id: string,
  name: string,
  data: ArrayBuffer | Uint8Array
): { name: string; size: number } {
  const file = copyPath(accountId, id, name)
  const dir = copyDir(accountId, id)
  // One file per folder: a copy kept again replaces the one before
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  writeFileSync(file, bytes, { mode: 0o600 })
  return { name: basename(file), size: bytes.byteLength }
}

/** A copy's content; null when it's gone */
export function readCopy(accountId: string, id: string, name: string): Buffer | null {
  const file = copyPath(accountId, id, name)
  return existsSync(file) ? readFileSync(file) : null
}

/** A copy, gone (its message was sent, or the file taken out) */
export function dropCopy(accountId: string, id: string): void {
  rmSync(copyDir(accountId, id), { recursive: true, force: true })
}

/** The copies of a server that nothing refers to any more, gone; how many */
export function keepOnlyCopies(accountId: string, ids: string[]): number {
  const dir = accountDir(accountId)
  if (!existsSync(dir)) return 0
  const keep = new Set(ids)
  let removed = 0
  for (const name of readdirSync(dir)) {
    if (keep.has(name)) continue
    rmSync(join(dir, name), { recursive: true, force: true })
    removed++
  }
  return removed
}

/** Every copy kept for a server, gone (the server was removed) */
export function clearCopies(accountId: string): void {
  try {
    rmSync(accountDir(accountId), { recursive: true, force: true })
  } catch (err) {
    console.error('[chat-outbox] clear', err)
  }
}

/** Servers removed while Hubbub wasn't running leave no copies behind */
export function clearOtherCopies(accountIds: string[]): void {
  try {
    if (!existsSync(root())) return
    for (const name of readdirSync(root())) {
      if (!accountIds.includes(name) && statSync(join(root(), name)).isDirectory()) clearCopies(name)
    }
  } catch (err) {
    console.error('[chat-outbox] clean up', err)
  }
}
