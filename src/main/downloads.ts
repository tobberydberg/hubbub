import { app, shell } from 'electron'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream } from 'node:stream/web'
import { safeFileName } from './file-name'
import { accountSession, authHeaders, type Credentials } from './http'

// Downloading a file from the user's Nextcloud files to the Downloads folder, as a browser (and
// Mattermost) does: under its own name, or "name (1).ext" when that is taken. Only files downloaded
// this way can be shown in their folder afterwards.

const downloaded = new Set<string>()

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
  const url = `${creds.serverUrl.replace(/\/+$/, '')}/remote.php/dav/files/${encodeURIComponent(userId)}/${encoded}`
  const res = await accountSession(creds.id).fetch(url, {
    headers: { ...authHeaders(creds), Accept: '*/*' }
  })
  if (!res.ok || !res.body) {
    throw new Error(
      res.status === 404 ? 'The file isn’t in your Nextcloud files (any more)' : `HTTP ${res.status}`
    )
  }
  const { path, file } = await claim(app.getPath('downloads'), safeFileName(name))
  try {
    await pipeline(Readable.fromWeb(res.body as ReadableStream), file.createWriteStream())
  } catch (err) {
    await fs.rm(path, { force: true })
    throw err
  }
  downloaded.add(path)
  if (process.platform === 'darwin') app.dock?.downloadFinished(path)
  return path
}

/** Shows a downloaded file in Finder or Explorer */
export function showDownloaded(path: string): void {
  if (downloaded.has(path)) shell.showItemInFolder(path)
}
