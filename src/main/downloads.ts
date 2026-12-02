import { app, shell, type BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { extname, join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream } from 'node:stream/web'
import type { DownloadItem } from '@shared/ipc'
import { safeFileName } from './file-name'
import { accountSession, authHeaders, type Credentials } from './http'
import { readJson, writeJson } from './storage'
import { setTaskProgress } from './task-progress'

// Downloading a file from the user's Nextcloud files to the Downloads folder, as a browser (and
// Mattermost) does: under its own name, or "name (1).ext" when that is taken. Each download is listed
// with its progress, as the window's downloads list shows it, and kept (the last 50) across restarts.
// Only files in that list can be opened or shown in their folder from Hubbub.

const FILE = 'downloads.json'
const KEEP = 50

let items: DownloadItem[] = []
const running = new Map<string, AbortController>()
let getWindow: () => BrowserWindow | null = () => null

/** Reads the list kept from before (once the app knows its folders), and sends it to the main window */
export function initDownloads(window: () => BrowserWindow | null): void {
  getWindow = window
  items = readJson<DownloadItem[]>(FILE, []).map((d): DownloadItem =>
    // One that was under way when Hubbub quit didn't finish
    d.state === 'progress' ? { ...d, state: 'failed', error: 'Hubbub was closed during the download' } : d
  )
}

let saveTimer: ReturnType<typeof setTimeout> | null = null
function changed(persist = true): void {
  getWindow()?.webContents.send('downloads:changed', items)
  // The Dock or taskbar icon shows how far the downloads under way are (with the uploads)
  const active = items.filter((d) => d.state === 'progress')
  setTaskProgress(
    'downloads',
    active.length ? active.reduce((n, d) => n + d.received, 0) : null,
    active.reduce((n, d) => n + (d.size ?? 0), 0)
  )
  if (!persist) return
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => writeJson(FILE, items.slice(0, KEEP)), 500)
}

function update(id: string, patch: Partial<DownloadItem>, persist = true): void {
  items = items.map((d) => (d.id === id ? { ...d, ...patch } : d))
  changed(persist)
}

/** The name to save under, claimed by creating the file, so two downloads never share it */
async function claim(dir: string, name: string): Promise<{ path: string; file: fs.FileHandle }> {
  const dot = name.lastIndexOf('.')
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
  for (let n = 0; n < 1000; n++) {
    const path = join(dir, n === 0 ? name : `${stem} (${n})${ext}`)
    try {
      return { path, file: await fs.open(path, 'wx') }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
    }
  }
  throw new Error('There are too many files of that name in Downloads')
}

/** Downloads a file of the user's (its path in their files) to Downloads; resolves with where it is */
export async function downloadFile(
  creds: Credentials,
  userId: string,
  remotePath: string,
  name: string
): Promise<string> {
  const encoded = remotePath
    .split('/')
    .filter((p) => p && p !== '.' && p !== '..')
    .map(encodeURIComponent)
    .join('/')
  if (!encoded) throw new Error('No file to download')
  const id = randomUUID()
  const controller = new AbortController()
  running.set(id, controller)
  items = [
    {
      id,
      name: safeFileName(name),
      accountId: creds.id,
      remotePath,
      size: null,
      received: 0,
      state: 'progress',
      startedAt: Date.now()
    } satisfies DownloadItem,
    ...items
  ].slice(0, KEEP)
  changed()
  let path: string | undefined
  try {
    const url = `${creds.serverUrl.replace(/\/+$/, '')}/remote.php/dav/files/${encodeURIComponent(userId)}/${encoded}`
    const res = await accountSession(creds.id).fetch(url, {
      headers: { ...authHeaders(creds), Accept: '*/*' },
      signal: controller.signal
    })
    if (!res.ok || !res.body) {
      throw new Error(
        res.status === 404 ? 'The file isn’t in your Nextcloud files (any more)' : `HTTP ${res.status}`
      )
    }
    const length = Number(res.headers.get('content-length'))
    const claimed = await claim(app.getPath('downloads'), safeFileName(name))
    path = claimed.path
    update(id, { path, name: path.split(/[\\/]/).pop() ?? name, size: length > 0 ? length : null })
    let received = 0
    let shown = 0
    const counter = new Transform({
      transform(chunk: Buffer, _enc, done) {
        received += chunk.length
        // A few times a second is enough to watch it
        if (Date.now() - shown > 150) {
          shown = Date.now()
          update(id, { received }, false)
        }
        done(null, chunk)
      }
    })
    await pipeline(Readable.fromWeb(res.body as ReadableStream), counter, claimed.file.createWriteStream(), {
      signal: controller.signal
    })
    update(id, { received, size: received, state: 'done', finishedAt: Date.now() })
    if (process.platform === 'darwin') app.dock?.downloadFinished(path)
    return path
  } catch (err) {
    if (path) await fs.rm(path, { force: true })
    const cancelled = controller.signal.aborted
    update(id, {
      state: cancelled ? 'cancelled' : 'failed',
      error: cancelled ? undefined : err instanceof Error ? err.message : String(err),
      finishedAt: Date.now()
    })
    throw cancelled ? new Error('The download was cancelled') : err
  } finally {
    running.delete(id)
  }
}

/** Saves bytes (a mail attachment) in Downloads under their name, listed like a download; where */
export async function saveToDownloads(accountId: string, name: string, data: Buffer): Promise<string> {
  const claimed = await claim(app.getPath('downloads'), safeFileName(name))
  try {
    await claimed.file.writeFile(data)
  } catch (err) {
    await claimed.file.close()
    await fs.rm(claimed.path, { force: true })
    throw err
  }
  await claimed.file.close()
  const now = Date.now()
  items = [
    {
      id: randomUUID(),
      name: claimed.path.split(/[\\/]/).pop() ?? name,
      path: claimed.path,
      accountId,
      remotePath: '',
      size: data.length,
      received: data.length,
      state: 'done',
      startedAt: now,
      finishedAt: now
    } satisfies DownloadItem,
    ...items
  ].slice(0, KEEP)
  changed()
  if (process.platform === 'darwin') app.dock?.downloadFinished(claimed.path)
  return claimed.path
}

/** The downloads, newest first, each finished one checked to still be where it was saved */
export async function listDownloads(): Promise<DownloadItem[]> {
  const checked = await Promise.all(
    items.map(async (d) => {
      if (d.state !== 'done' || !d.path) return d
      const there = await fs.access(d.path).then(
        () => true,
        () => false
      )
      return there === !d.missing ? d : { ...d, missing: !there }
    })
  )
  if (checked.some((d, i) => d !== items[i])) {
    items = checked
    changed()
  }
  return items
}

export function cancelDownload(id: string): void {
  running.get(id)?.abort()
}

/** Takes downloads off the list (the files stay); none given: all that aren't under way */
export function forgetDownloads(ids?: string[]): void {
  items = items.filter((d) => d.state === 'progress' || (ids ? !ids.includes(d.id) : false))
  changed()
}

const pathOf = (id: string): string | null => {
  const d = items.find((x) => x.id === id)
  return d?.state === 'done' && d.path ? d.path : null
}

/** Programs and scripts aren't opened from Hubbub: shown in their folder instead */
export const runsCode = (path: string): boolean => RUNS.has(extname(path).toLowerCase())

const RUNS = new Set(
  '.app .exe .msi .bat .cmd .com .scr .ps1 .vbs .js .jar .sh .command .pkg .dmg .deb .rpm .appimage .run .bin .lnk .reg .workflow .terminal .tool'.split(
    ' '
  )
)

/** Opens a downloaded file in its app; a program or script is shown in its folder instead */
export async function openDownload(id: string): Promise<void> {
  const path = pathOf(id)
  if (!path) return
  if (RUNS.has(extname(path).toLowerCase())) return shell.showItemInFolder(path)
  const error = await shell.openPath(path)
  if (error) throw new Error(error)
}

/** Shows a downloaded file in Finder or Explorer */
export function showDownload(id: string): void {
  const path = pathOf(id)
  if (path) shell.showItemInFolder(path)
}

/** Shows a file downloaded by Hubbub in Finder or Explorer, by its path */
export function showDownloaded(path: string): void {
  if (items.some((d) => d.path === path && d.state === 'done')) shell.showItemInFolder(path)
}

export function openDownloadsFolder(): void {
  void shell.openPath(app.getPath('downloads'))
}
