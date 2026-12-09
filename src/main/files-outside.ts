import { app, type BrowserWindow } from 'electron'
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, promises as fs, rmSync, statSync, watch, type FSWatcher } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream } from 'node:stream/web'
import type { OutsideCopy, OutsideSave } from '@shared/ipc'
import { opensInApp } from '@shared/open-file'
import { ANSWER_TIMEOUT, timed } from './fetch-timeout'
import { safeFileName } from './file-name'
import { fileEtag, fileUrl } from './files'
import { accountSession, authHeaders, davUpload, type Credentials } from './http'
import { mt } from './i18n'
import { openIn } from './open-with'
import { macAppName } from './open-with-parse'
import { readJson, writeJson } from './storage'

// Files of the user's Nextcloud opened in this computer's own app for them (PowerPoint, Preview, …), from
// Files. Each is a copy in a private folder of its own in Hubbub's own folder (not the system's temporary
// folder, which the system empties: changes not saved yet are kept there), under the file's own name (the
// app shows it). Hubbub watches the copy: when it's saved in that app, the window
// offers to save the changes to Nextcloud as a new version, only over the version the copy was made from
// (If-Match), so a change someone made meanwhile is never overwritten: then it can be saved as a copy next
// to it. Only documents, pictures, sound, video, archives and plain text are opened (shared/open-file.ts);
// never a program or a script.
//
// Copies go when Hubbub quits, except those with changes not saved to Nextcloud: those are kept, listed in
// files-outside.json, and offered again when Hubbub starts.

const FILE = 'files-outside.json'

interface Copy {
  id: string
  accountId: string
  /** Its path in the user's files */
  remotePath: string
  /** Its name here */
  name: string
  /** Its folder of its own */
  dir: string
  mime?: string
  /** The version on the server the copy is of (as made, or as last saved) */
  etag: string | null
  /** The copy's content as that version (SHA-256) */
  base: string
  /** Its content when changed from that (SHA-256), else null */
  edited: string | null
  openedAt: number
  changedAt?: number
  /** Its size and time last looked at, to tell a change without reading it */
  seen?: string
}

/** The account's credentials and user, to reach its files */
type AccountOf = (accountId: string) => { creds: Credentials; userId: string } | null

let copies: Copy[] = []
let getWindow: () => BrowserWindow | null = () => null
let accountOf: AccountOf = () => null
const watchers = new Map<string, FSWatcher>()
const timers = new Map<string, ReturnType<typeof setTimeout>>()
/** Files being opened, by account and path: opening one twice waits for the first */
const opening = new Map<string, Promise<OpenedOutside>>()

export interface OpenedOutside {
  /** The app it opened in, when the system tells (macOS) */
  app: string | null
  /** A copy with changes not saved to Nextcloud yet was opened again, rather than the server's */
  edited: boolean
}

/** Where the copies are */
export const copiesRoot = (): string => join(app.getPath('userData'), 'Opened files')

const pathOf = (c: Copy): string => join(c.dir, c.name)

/** A folder Hubbub made for a copy (in its own folder, one level down), never anything else */
const isCopyDir = (dir: unknown): dir is string =>
  typeof dir === 'string' && dirname(dir) === copiesRoot() && /^[0-9a-f-]{36}$/.test(basename(dir))

async function hashFile(path: string): Promise<string> {
  const hash = createHash('sha256')
  await pipeline(createReadStream(path), hash)
  return hash.digest('hex')
}

const sizeAndTime = (path: string): string | undefined => {
  try {
    const s = statSync(path)
    return `${s.size}:${s.mtimeMs}`
  } catch {
    return undefined
  }
}

const summary = (c: Copy): OutsideCopy => ({
  id: c.id,
  accountId: c.accountId,
  remotePath: c.remotePath,
  name: c.name,
  edited: !!c.edited,
  openedAt: c.openedAt,
  ...(c.changedAt ? { changedAt: c.changedAt } : {})
})

function changed(): void {
  writeJson(FILE, copies)
  getWindow()?.webContents.send('filesOutside:changed', copies.map(summary))
}

export const listOutside = (): OutsideCopy[] => copies.map(summary)

/** Hubbub starts: copies without changes left from before go; those with changes are offered again */
export async function initFilesOutside(
  window: () => BrowserWindow | null,
  account: AccountOf
): Promise<void> {
  getWindow = window
  accountOf = account
  const kept = readJson<Copy[]>(FILE, [])
  copies = []
  for (const c of Array.isArray(kept) ? kept : []) {
    if (!c || !isCopyDir(c.dir) || typeof c.name !== 'string' || safeFileName(c.name) !== c.name) continue
    const hash = await hashFile(pathOf(c)).catch(() => null)
    if (hash && hash !== c.base) {
      copies.push({ ...c, edited: hash, seen: sizeAndTime(pathOf(c)) })
      watchCopy(copies[copies.length - 1])
    }
  }
  // Everything else there is from before: copies without changes, the probes for the apps' names
  const entries = await fs.readdir(copiesRoot()).catch(() => [] as string[])
  await Promise.all(
    entries
      .filter((e) => !copies.some((c) => basename(c.dir) === e))
      .map((e) => fs.rm(join(copiesRoot(), e), { recursive: true, force: true }).catch(() => undefined))
  )
  changed()
  // Back in Hubbub (after saving in the other app): looked at right away, whatever the watching missed
  app.on('browser-window-focus', () => void checkCopies())
}

/** Hubbub quits: the copies go, except those changed and not saved to Nextcloud (offered next time) */
export function quitFilesOutside(): void {
  for (const w of watchers.values()) w.close()
  watchers.clear()
  for (const t of timers.values()) clearTimeout(t)
  timers.clear()
  copies = copies.filter((c) => {
    // Changed since it was last looked at (not read yet): kept too, and read when Hubbub starts
    if (c.edited || sizeAndTime(pathOf(c)) !== c.seen) return true
    try {
      rmSync(c.dir, { recursive: true, force: true })
    } catch {
      // Still open in its app (Windows): it goes when Hubbub starts
    }
    return false
  })
  writeJson(FILE, copies)
}

function watchCopy(c: Copy): void {
  try {
    // Its folder rather than the file: apps save by replacing the file with a new one
    const w = watch(c.dir, () => soon(c.id))
    w.on('error', () => undefined)
    watchers.set(c.id, w)
  } catch {
    // Not watched: looked at when Hubbub is back in front
  }
}

/** A change seen: looked at once the app has finished saving */
function soon(id: string): void {
  clearTimeout(timers.get(id))
  timers.set(
    id,
    setTimeout(() => {
      timers.delete(id)
      void checkCopy(id)
    }, 800)
  )
}

/** Whether a copy has changes not saved to Nextcloud, read again when it may have changed */
export async function checkCopy(id: string): Promise<void> {
  const c = copies.find((x) => x.id === id)
  if (!c) return
  const seen = sizeAndTime(pathOf(c))
  // Not there (being replaced as it's saved): the next change tells
  if (!seen || seen === c.seen) return
  const hash = await hashFile(pathOf(c)).catch(() => null)
  if (!hash) return
  c.seen = seen
  const edited = hash === c.base ? null : hash
  if (edited === c.edited) return
  c.edited = edited
  c.changedAt = Date.now()
  changed()
}

export async function checkCopies(): Promise<void> {
  await Promise.all(copies.map((c) => checkCopy(c.id)))
}

function forget(c: Copy): void {
  watchers.get(c.id)?.close()
  watchers.delete(c.id)
  clearTimeout(timers.get(c.id))
  timers.delete(c.id)
  copies = copies.filter((x) => x !== c)
}

/**
 * Opens a file of the user's in this computer's app for it, from a copy; a copy opened before is opened
 * again when the server's is the same, or when it has changes not saved yet. Refuses programs, scripts and
 * kinds Hubbub doesn't know.
 */
export function openOutside(
  accountId: string,
  remotePath: string,
  name: string,
  mime?: string,
  /** An app from the system's list for the file's kind (main/open-with.ts); else the default app */
  appId?: string
): Promise<OpenedOutside> {
  const key = `${accountId}\n${remotePath}`
  let p = opening.get(key)
  if (!p) {
    // Let go of before it's answered: asked again after that, it's opened again
    p = open(
      accountId,
      String(remotePath),
      String(name),
      typeof mime === 'string' ? mime : undefined,
      typeof appId === 'string' ? appId : undefined
    ).finally(() => opening.delete(key))
    opening.set(key, p)
  }
  return p
}

async function open(
  accountId: string,
  remotePath: string,
  name: string,
  mime?: string,
  appId?: string
): Promise<OpenedOutside> {
  const safe = safeFileName(name)
  if (!opensInApp(safe)) throw new Error(mt('filesOpen.notOpened', { name: safe }))
  const account = accountOf(accountId)
  if (!account) throw new Error('Unknown account')
  const { creds, userId } = account
  const url = fileUrl(creds, userId, remotePath)
  const before = copies.find((c) => c.accountId === accountId && c.remotePath === remotePath)
  if (before) {
    await checkCopy(before.id)
    // Changes not saved yet are never thrown away; the same version as the server's is opened again
    // (its app may have it open still)
    const same = !before.edited && (await fileEtag(creds, userId, remotePath)) === before.etag
    if (before.edited || (same && before.etag)) {
      const chosen = await openPath(pathOf(before), appId)
      return { app: chosen ?? (await defaultAppName(extension(safe))), edited: !!before.edited }
    }
    forget(before)
    await fs.rm(before.dir, { recursive: true, force: true }).catch(() => undefined)
    changed()
  }
  // The version first: should the file change while it comes, saving it again asks rather than overwrites
  const etag = await fileEtag(creds, userId, remotePath)
  const res = await accountSession(creds.id).fetch(
    url,
    timed({ headers: { ...authHeaders(creds), 'Cache-Control': 'no-cache' } }, { timeoutMs: ANSWER_TIMEOUT })
  )
  if (!res.ok || !res.body)
    throw new Error(res.status === 404 ? mt('polish2.files.notInFiles') : `HTTP ${res.status}`)
  const dir = join(copiesRoot(), randomUUID())
  await fs.mkdir(dir, { recursive: true, mode: 0o700 })
  const path = join(dir, safe)
  if (dirname(path) !== dir) throw new Error(mt('polish2.common.invalidPath'))
  const hash = createHash('sha256')
  try {
    const file = await fs.open(path, 'wx', 0o600)
    await pipeline(
      Readable.fromWeb(res.body as ReadableStream),
      new Transform({
        transform(chunk: Buffer, _enc, done) {
          hash.update(chunk)
          done(null, chunk)
        }
      }),
      file.createWriteStream()
    )
  } catch (err) {
    await fs.rm(dir, { recursive: true, force: true })
    throw err
  }
  const copy: Copy = {
    id: randomUUID(),
    accountId,
    remotePath,
    name: safe,
    dir,
    mime: mime || res.headers.get('content-type')?.split(';')[0] || undefined,
    etag,
    base: hash.digest('hex'),
    edited: null,
    openedAt: Date.now(),
    seen: sizeAndTime(path)
  }
  copies.push(copy)
  watchCopy(copy)
  changed()
  let chosen: string | null
  try {
    chosen = await openPath(path, appId)
  } catch (err) {
    forget(copy)
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined)
    changed()
    throw err
  }
  return { app: chosen ?? (await defaultAppName(extension(safe))), edited: false }
}

const extension = (name: string): string => /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''

/** Opens a copy in the app chosen, else the default app; the chosen app's name when it opened in it */
async function openPath(path: string, appId?: string): Promise<string | null> {
  // Checked again right before: only ever a copy of Hubbub's, of a kind that's opened
  if (!isCopyDir(dirname(path)) || !opensInApp(path)) throw new Error(mt('polish2.common.invalidPath'))
  return openIn(path, appId)
}

/**
 * Saves a copy's changes to Nextcloud: as a new version of the file, only when the server's is still the
 * one the copy was made from (else 'conflict'); or as a copy next to it ("name (edited copy).pptx"), which
 * saves made after go to.
 */
export async function saveOutside(id: string, asCopy = false): Promise<OutsideSave> {
  const c = copies.find((x) => x.id === id)
  if (!c) throw new Error(mt('filesOpen.noCopy'))
  const account = accountOf(c.accountId)
  if (!account) throw new Error('Unknown account')
  const { creds, userId } = account
  const data = await fs.readFile(pathOf(c))
  const hash = createHash('sha256').update(data).digest('hex')
  const body = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
  let path = c.remotePath
  let res: Awaited<ReturnType<typeof davUpload>>
  if (!asCopy) {
    // Without the version it was made from, it can't be told what overwriting would lose: asked
    if (!c.etag) return { status: 'conflict' }
    res = await davUpload(creds, userId, path, body, c.mime, { ifMatch: c.etag })
    if (res.status === 412) return { status: 'conflict' }
    if (res.status === 404 || res.status === 409) return { status: 'gone' }
  } else {
    const folder = c.remotePath.split('/').slice(0, -1).join('/')
    const name = c.remotePath.split('/').pop() ?? c.name
    const dot = name.lastIndexOf('.')
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
    let attempt = 0
    do {
      const suffix = mt('filesOpen.copySuffix') + (attempt ? ` ${attempt + 1}` : '')
      path = `${folder}/${stem} (${suffix})${ext}`
      // Never over something there (If-None-Match)
      res = await davUpload(creds, userId, path, body, c.mime)
    } while (res.status === 412 && ++attempt < 20)
  }
  if (!res.ok)
    throw new Error(
      res.status === 423
        ? mt('polish2.files.locked')
        : res.status === 403
          ? mt('polish2.files.mayNotChange')
          : res.status === 507
            ? mt('polish2.files.noSpace')
            : (res.error ?? `HTTP ${res.status}`)
    )
  c.remotePath = path
  c.etag = res.etag ?? (await fileEtag(creds, userId, path))
  c.base = hash
  c.seen = undefined
  c.edited = null
  // Changed again while it went up: still to save
  await checkCopy(c.id)
  changed()
  return { status: 'saved', ...(asCopy ? { savedAs: path.split('/').pop() } : {}) }
}

/** Lets go of a copy (its changes not saved): taken away */
export async function discardOutside(id: string): Promise<void> {
  const c = copies.find((x) => x.id === id)
  if (!c) return
  forget(c)
  await fs.rm(c.dir, { recursive: true, force: true }).catch(() => undefined)
  changed()
}

/** The app's name from LaunchServices, for a file at the path given (macOS) */
const APP_NAME_SCRIPT = `ObjC.import('AppKit');
function run(argv) {
  const url = $.NSWorkspace.sharedWorkspace.URLForApplicationToOpenURL($.NSURL.fileURLWithPath(argv[0]));
  if (!url || url.isNil()) return '';
  return ObjC.unwrap($.NSFileManager.defaultManager.displayNameAtPath(url.path));
}`

const appNames = new Map<string, Promise<string | null>>()

/**
 * The name of the app this computer opens a kind of file in ("Microsoft PowerPoint"), by its extension;
 * null when it can't be told (only macOS tells, through LaunchServices) or none would
 */
export function defaultAppName(ext: string): Promise<string | null> {
  const e = String(ext).toLowerCase()
  if (process.platform !== 'darwin' || !/^[a-z0-9]{1,12}$/.test(e) || !opensInApp(`file.${e}`))
    return Promise.resolve(null)
  let name = appNames.get(e)
  if (!name) {
    name = askAppName(e).catch(() => null)
    appNames.set(e, name)
  }
  return name
}

async function askAppName(ext: string): Promise<string | null> {
  // An empty file of the kind: LaunchServices goes by the extension
  const dir = join(copiesRoot(), 'probe')
  await fs.mkdir(dir, { recursive: true, mode: 0o700 })
  const probe = join(dir, `file.${ext}`)
  await fs.writeFile(probe, '')
  const out = await new Promise<string>((resolve, reject) =>
    execFile(
      'osascript',
      ['-l', 'JavaScript', '-e', APP_NAME_SCRIPT, probe],
      { timeout: 3000 },
      (err, stdout) => (err ? reject(err) : resolve(String(stdout)))
    )
  )
  const name = macAppName(out.trim().replace(/\.app$/i, ''))
  return name && name.length <= 60 && !/[\n\r]/.test(name) ? name : null
}
