import { protocol, type CustomScheme } from 'electron'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'

// Hubbub's own pages come from app://hubbub/, not from file://. A page on file:// shares its origin with
// every other file on the computer and, in Electron, gets privileges no web page has; app://hubbub/ is
// an origin of its own that serves the built renderer folder (out/renderer) and nothing else.

export const APP_SCHEME = 'app'
export const APP_HOST = 'hubbub'
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`
/** The window's page */
export const APP_PAGE = `${APP_ORIGIN}/index.html`

const APP_SCHEME_ENTRY: CustomScheme = {
  scheme: APP_SCHEME,
  // Standard and secure: a real origin (for storage, and 'self' in the page's rules), a secure context
  // (camera, microphone, clipboard), fetch() for the background blur's model, and V8's code cache
  privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true }
}

/** app:// and Hubbub's other schemes: Electron takes them all in one call, before the app is ready */
export function registerSchemes(...others: CustomScheme[]): void {
  protocol.registerSchemesAsPrivileged([APP_SCHEME_ENTRY, ...others])
}

/** Whether an address is on app://hubbub/ (Node's URL gives such an address no origin of its own) */
export function isAppUrl(url: URL): boolean {
  return url.protocol === `${APP_SCHEME}:` && url.host === APP_HOST && !url.username && !url.password
}

/** What the renderer folder holds, by extension. Anything else is refused. */
export const MIME_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.tflite': 'application/octet-stream',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.webm': 'audio/webm'
}

/**
 * The file an app:// address stands for, inside `root`, or null when it isn't one of Hubbub's: another
 * host, a path that would leave the folder (encoded or not), a hidden file, or a type not served.
 */
export function resolveAppPath(root: string, address: string): { file: string; type: string } | null {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return null
  }
  if (!isAppUrl(url)) return null
  let parts: string[]
  try {
    parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  } catch {
    return null
  }
  // Each part a plain name: no way up, no separators smuggled in encoded, no dot files, no NUL
  if (parts.some((p) => p === '..' || p.startsWith('.') || /[/\\\0:]/.test(p))) return null
  if (!parts.length) parts = ['index.html']
  const base = resolve(root)
  const file = resolve(base, ...parts)
  if (!file.startsWith(base + sep)) return null
  const type = MIME_TYPES[extname(file).toLowerCase()]
  return type ? { file, type } : null
}

/** Serves app://hubbub/ from `root` (the built renderer folder) */
export function handleAppProtocol(root: string): void {
  protocol.handle(APP_SCHEME, async (request) => {
    const target = request.method === 'GET' ? resolveAppPath(root, request.url) : null
    if (!target) return new Response('Not found', { status: 404 })
    try {
      const body = await readFile(target.file)
      return new Response(body, {
        headers: { 'Content-Type': target.type, 'X-Content-Type-Options': 'nosniff' }
      })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}

/** Where the built renderer is, next to the built main process */
export const rendererFolder = (mainDir: string): string => join(mainDir, '../renderer')
