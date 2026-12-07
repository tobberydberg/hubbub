import { createHash } from 'node:crypto'

// Pictures pasted or dropped into a message's text are in its HTML as data: URLs while it's written.
// Sent like that, many mail apps (Gmail, Outlook) show nothing. They go out as parts of the message
// instead, each with a Content-ID the text points at (cid:), which every mail app shows in place.

export interface InlinePicture {
  cid: string
  filename: string
  contentType: string
  content: Buffer
}

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/svg+xml': 'svg',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico'
}

const IMG = /<img\b[^>]*>/gi
const SRC = /(\ssrc\s*=\s*)(?:"(data:image\/[^"]*)"|'(data:image\/[^']*)')/i
const DATA = /^data:(image\/[a-z0-9.+-]+)((?:;[a-z0-9-]+=[^;,]*)*);base64,([a-z0-9+/=\s]+)$/i

/**
 * A message's HTML with its data: pictures turned into references (cid:), and the pictures as the parts
 * they point at. The same picture used twice is one part. Anything that isn't a base64 picture stays.
 */
export function inlinePictures(
  html: string,
  domain = 'hubbub.local'
): { html: string; pictures: InlinePicture[] } {
  const pictures: InlinePicture[] = []
  const known = new Map<string, string>()
  const out = html.replace(IMG, (tag) =>
    tag.replace(SRC, (whole, attr: string, a?: string, b?: string) => {
      const m = DATA.exec((a ?? b ?? '').replace(/&#x2b;|&#43;/gi, '+').replace(/&#x3d;|&#61;/gi, '='))
      if (!m) return whole
      const contentType = m[1].toLowerCase()
      const content = Buffer.from(m[3].replace(/\s+/g, ''), 'base64')
      if (!content.length) return whole
      const digest = createHash('sha256').update(contentType).update(content).digest('hex').slice(0, 32)
      let cid = known.get(digest)
      if (!cid) {
        cid = `${digest}@${domain}`
        known.set(digest, cid)
        const ext = EXTENSIONS[contentType] ?? contentType.slice(6).replace(/[^a-z0-9]/g, '')
        pictures.push({
          cid,
          filename: `picture-${pictures.length + 1}.${ext || 'img'}`,
          contentType,
          content
        })
      }
      return `${attr}"cid:${cid}"`
    })
  )
  return { html: out, pictures }
}
