import { protocol, type CustomScheme } from 'electron'
import { getAccount, getCredentials } from './accounts'
import { accountSession, authHeaders } from './http'

// hubbub-media://<accountId>/<kind>/... serves avatars, file previews and what AI tasks made (images,
// speech), which require authentication, to <img> and <audio> tags in the renderer; and the user's videos
// and sounds to the file viewer's players, streamed.

export const MEDIA_SCHEME = 'hubbub-media'

/** Registered together with app:// (see app-protocol.ts): Electron takes all schemes in one call */
export const MEDIA_SCHEME_ENTRY: CustomScheme = {
  scheme: MEDIA_SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true }
}

interface CacheEntry {
  body: ArrayBuffer
  type: string
  status: number
  expires: number
}

const cache = new Map<string, CacheEntry>()
const MAX_ENTRIES = 500

function remember(key: string, entry: CacheEntry): void {
  cache.delete(key)
  cache.set(key, entry)
  while (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    cache.delete(oldest)
  }
}

/** What a kind of media may be: an image, unless it says otherwise */
const IMAGES = /^image\//

/** A file's type from its first bytes, for servers that send AI task files as octet-stream */
function sniff(body: ArrayBuffer): string | null {
  const b = new Uint8Array(body.slice(0, 12))
  const ascii = (from: number, to: number): string => String.fromCharCode(...b.slice(from, to))
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') return 'audio/wav'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  if (ascii(0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'audio/mpeg'
  if (ascii(0, 4) === 'OggS') return 'audio/ogg'
  if (ascii(0, 4) === 'fLaC') return 'audio/flac'
  if (ascii(4, 8) === 'ftyp') return 'audio/mp4'
  if (b[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png'
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg'
  if (ascii(0, 3) === 'GIF') return 'image/gif'
  return null
}

/**
 * Whether a user's picture is one Nextcloud drew itself (letters on a colour) rather than one they
 * uploaded. Its letters can be out of date or come from the user id, so Hubbub draws the initials of the
 * name it shows instead. Servers that don't say are taken as uploaded.
 */
export const generatedAvatar = (headers: { get(name: string): string | null }): boolean =>
  headers.get('x-nc-iscustomavatar') === '0'

function resolveTarget(
  url: URL
): { path: string; ttl: number; accept?: RegExp; userAvatar?: boolean } | null {
  const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  const [kind, ...rest] = parts
  if (kind === 'avatar' && rest[0] === 'user' && rest[1]) {
    const size = Math.min(Number(rest[2]) || 64, 512)
    return {
      path: `/index.php/avatar/${encodeURIComponent(rest[1])}/${size}`,
      ttl: 10 * 60_000,
      userAvatar: true
    }
  }
  if (kind === 'avatar' && rest[0] === 'room' && rest[1]) {
    const dark = url.searchParams.get('dark') ? '/dark' : ''
    const v = url.searchParams.get('v') ?? ''
    return {
      path: `/ocs/v2.php/apps/spreed/api/v1/room/${encodeURIComponent(rest[1])}/avatar${dark}?v=${encodeURIComponent(v)}`,
      ttl: 30 * 60_000
    }
  }
  // Link preview images, fetched and kept by Nextcloud (so the page's own site never sees the user)
  if (kind === 'reference' && rest[0] && /^[a-f0-9]{16,64}$/i.test(rest[0])) {
    return { path: `/index.php/core/references/preview/${rest[0]}`, ttl: 60 * 60_000 }
  }
  // A file an AI task made: an image, or speech
  if (kind === 'task-file' && /^\d+$/.test(rest[0] ?? '') && /^\d+$/.test(rest[1] ?? '')) {
    return {
      path: `/ocs/v2.php/taskprocessing/tasks/${rest[0]}/file/${rest[1]}`,
      ttl: 60 * 60_000,
      accept: /^(image|audio)\//
    }
  }
  // An image of the server's own (dashboard and search icons, avatars): only from the server itself
  if (kind === 'image' && url.searchParams.get('url')) {
    const server = getAccount(url.hostname)?.serverUrl
    if (!server) return null
    try {
      const target = new URL(url.searchParams.get('url')!, server)
      const base = new URL(server)
      if (target.origin !== base.origin) return null
      // Paths are fetched under the server's address, which may have a folder of its own (/nextcloud)
      const folder = base.pathname.replace(/\/+$/, '')
      if (folder && !target.pathname.startsWith(`${folder}/`)) return null
      return { path: target.pathname.slice(folder.length) + target.search, ttl: 30 * 60_000 }
    } catch {
      return null
    }
  }
  // A voice message or other sound shared in a conversation, from the user's files (to play it)
  if (kind === 'audio' && rest.length && !rest.some((p) => p === '..' || p === '.')) {
    const userId = getAccount(url.hostname)?.userId
    if (!userId) return null
    return {
      path: `/remote.php/dav/files/${encodeURIComponent(userId)}/${rest.map(encodeURIComponent).join('/')}`,
      ttl: 60 * 60_000,
      accept: /^audio\//
    }
  }
  if (kind === 'preview' && rest[0]) {
    const size = Math.min(Number(url.searchParams.get('size')) || 600, 2048)
    return {
      path: `/index.php/core/preview?fileId=${encodeURIComponent(rest[0])}&x=${size}&y=${size}&a=1`,
      ttl: 60 * 60_000
    }
  }
  return null
}

/** A video or sound of the user's files: its WebDAV path, or null for a path that could leave them */
export function streamPath(parts: string[], userId: string): string | null {
  if (!parts.length || parts.some((p) => !p || p === '..' || p === '.' || /[\\\0]/.test(p))) return null
  return `/remote.php/dav/files/${encodeURIComponent(userId)}/${parts.map(encodeURIComponent).join('/')}`
}

/** What a player may ask for: one range of bytes, in the one form servers all understand */
export const playerRange = (range: string | null): string | null =>
  range && /^bytes=\d*-\d*$/.test(range.trim()) ? range.trim() : null

/** Only videos and sounds are streamed; anything else is refused (it would be no use to a player) */
export const streamable = (type: string): boolean => /^(video|audio)\//i.test(type.trim())

/**
 * Streams a video or sound of the user's files to the viewer's player, the parts it asks for (Range), so a
 * long one starts at once and can be seeked. Nothing is kept: only what's played is read.
 */
async function streamFile(request: Request, url: URL): Promise<Response> {
  const accountId = url.hostname
  const account = getAccount(accountId)
  let parts: string[]
  try {
    parts = url.pathname.split('/').filter(Boolean).slice(1).map(decodeURIComponent)
  } catch {
    return new Response('Not found', { status: 404 })
  }
  const path = account ? streamPath(parts, account.userId) : null
  if (!path) return new Response('Not found', { status: 404 })
  try {
    const creds = getCredentials(accountId)
    const range = playerRange(request.headers.get('range'))
    const res = await accountSession(accountId).fetch(creds.serverUrl.replace(/\/+$/, '') + path, {
      headers: { ...authHeaders(creds), ...(range ? { Range: range } : {}) }
    })
    const type = res.headers.get('content-type') ?? ''
    if (!res.ok || !streamable(type)) {
      await res.body?.cancel().catch(() => undefined)
      return new Response('Not found', { status: res.ok ? 415 : res.status })
    }
    const headers: Record<string, string> = {
      'Content-Type': type,
      'Accept-Ranges': 'bytes',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store'
    }
    for (const name of ['content-length', 'content-range']) {
      const value = res.headers.get(name)
      if (value) headers[name] = value
    }
    return new Response(res.body, { status: res.status, headers })
  } catch {
    return new Response('Unavailable', { status: 502 })
  }
}

export function handleMediaProtocol(): void {
  protocol.handle(MEDIA_SCHEME, async (request) => {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/file/')) return streamFile(request, url)
    const accountId = url.hostname
    const target = resolveTarget(url)
    if (!target || !getAccount(accountId)) return new Response('Not found', { status: 404 })

    const key = request.url
    const hit = cache.get(key)
    if (hit && hit.expires > Date.now()) {
      return new Response(hit.body.slice(0), { status: hit.status, headers: { 'Content-Type': hit.type } })
    }

    try {
      const creds = getCredentials(accountId)
      const res = await accountSession(accountId).fetch(creds.serverUrl.replace(/\/+$/, '') + target.path, {
        headers: { ...authHeaders(creds), Accept: target.accept ? '*/*' : 'image/*' }
      })
      // A picture the server drew is left out: the window shows the initials of the name instead
      if (res.ok && target.userAvatar && generatedAvatar(res.headers)) {
        remember(key, {
          body: new ArrayBuffer(0),
          type: 'text/plain',
          status: 404,
          expires: Date.now() + target.ttl
        })
        return new Response('Not found', { status: 404 })
      }
      const body = await res.arrayBuffer()
      let type = res.headers.get('content-type') || 'application/octet-stream'
      if (target.accept && type.startsWith('application/octet-stream')) type = sniff(body) ?? type
      if (res.ok && (target.accept ?? IMAGES).test(type)) {
        remember(key, { body, type, status: res.status, expires: Date.now() + target.ttl })
        return new Response(body.slice(0), { status: res.status, headers: { 'Content-Type': type } })
      }
      return new Response('Not found', { status: res.status === 200 ? 404 : res.status })
    } catch {
      return new Response('Unavailable', { status: 502 })
    }
  })
}
