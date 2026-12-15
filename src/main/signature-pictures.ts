import type { SignaturePicture } from '@shared/mail'

// Pictures from the web in a signature that's pasted (or written as HTML) are fetched here and kept inside
// the signature as data: URLs, as pictures added from the computer are, so they go out inside the mail.
// Only http(s), redirects only to http(s), only PNG, JPEG, GIF and WebP (checked by their first bytes too,
// so an SVG with a script, or a page, never gets in), at most 1 MB, and given up after 10 seconds. No
// cookies or passwords go along: what comes back is what anyone on the web would get.

export const PICTURE_MAX_BYTES = 1024 * 1024
export const PICTURE_TIMEOUT = 10_000
const MAX_REDIRECTS = 5
const TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const
type PictureType = (typeof TYPES)[number]

/** The picture's type by its first bytes; null for anything else (SVG, HTML, …) */
export function sniffPicture(data: Uint8Array): PictureType | null {
  const at = (i: number, ...bytes: number[]): boolean => bytes.every((b, n) => data[i + n] === b)
  const text = (i: number, s: string): boolean => at(i, ...[...s].map((c) => c.charCodeAt(0)))
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png'
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (text(0, 'GIF87a') || text(0, 'GIF89a')) return 'image/gif'
  if (text(0, 'RIFF') && text(8, 'WEBP')) return 'image/webp'
  return null
}

/** An address that may be fetched: http(s), with no user name or password in it */
function webUrl(url: string, base?: string): URL | null {
  try {
    const u = new URL(url, base)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    if (u.username || u.password) return null
    return u
  } catch {
    return null
  }
}

/** The body, but no more than `max` bytes: null when it's larger */
async function readCapped(res: Response, max: number): Promise<Uint8Array | null> {
  const told = Number(res.headers.get('content-length'))
  if (told > max) {
    await res.body?.cancel().catch(() => undefined)
    return null
  }
  if (!res.body) return new Uint8Array()
  const reader = res.body.getReader()
  const parts: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel().catch(() => undefined)
      return null
    }
    parts.push(value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.byteLength
  }
  return out
}

/** A picture from the web as a data: URL to keep inside a signature, or why it couldn't be */
export async function fetchSignaturePicture(
  url: string,
  fetcher: typeof fetch = fetch,
  opts: { maxBytes?: number; timeoutMs?: number } = {}
): Promise<SignaturePicture> {
  let at = webUrl(String(url ?? ''))
  if (!at || String(url).length > 4096) return { error: 'address' }
  const signal = AbortSignal.timeout(opts.timeoutMs ?? PICTURE_TIMEOUT)
  try {
    for (let hop = 0; ; hop++) {
      const res = await fetcher(at.toString(), {
        signal,
        redirect: 'manual',
        credentials: 'omit',
        headers: { Accept: TYPES.join(', ') }
      })
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        await res.body?.cancel().catch(() => undefined)
        const next = res.headers.get('location')
        at = next ? webUrl(next, at.toString()) : null
        if (!at || hop >= MAX_REDIRECTS) return { error: 'address' }
        continue
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined)
        return { error: 'failed' }
      }
      const declared = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
      if (!(TYPES as readonly string[]).includes(declared === 'image/jpg' ? 'image/jpeg' : declared)) {
        await res.body?.cancel().catch(() => undefined)
        return { error: 'type' }
      }
      const data = await readCapped(res, opts.maxBytes ?? PICTURE_MAX_BYTES)
      if (!data) return { error: 'size' }
      const type = sniffPicture(data)
      if (!type) return { error: 'type' }
      return { src: `data:${type};base64,${Buffer.from(data).toString('base64')}` }
    }
  } catch {
    return { error: 'failed' }
  }
}
