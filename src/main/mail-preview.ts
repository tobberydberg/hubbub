// What the message list shows of a message on a mail server without reading all of it: whether it has
// attachments (from its structure) and the first words of its text (from the first bytes of its text
// part, decoded).

/** A part of a message's structure, as imapflow reads BODYSTRUCTURE */
export interface StructurePart {
  part?: string
  type?: string
  parameters?: Record<string, string>
  encoding?: string
  disposition?: string
  dispositionParameters?: Record<string, string>
  id?: string
  childNodes?: StructurePart[]
}

/** Whether a message has a calendar part: an invitation (text/calendar), or an .ics file */
export function hasCalendar(node: StructurePart | undefined): boolean {
  if (!node) return false
  const type = (node.type ?? '').toLowerCase()
  const name = String(node.parameters?.name ?? node.dispositionParameters?.filename ?? '').toLowerCase()
  if (type === 'text/calendar' || type === 'application/ics' || name.endsWith('.ics')) return true
  return !!node.childNodes?.some(hasCalendar)
}

/** Whether a message has attachments: parts given as attachments, or files that aren't shown in the text */
export function hasAttachments(node: StructurePart | undefined): boolean {
  if (!node || isEncrypted(node)) return false
  const type = (node.type ?? '').toLowerCase()
  if (node.childNodes?.length) {
    // The pictures of an HTML text (multipart/related) belong to the text
    const related = type === 'multipart/related'
    return node.childNodes.some((child, i) =>
      related && i > 0 && !child.childNodes?.length && child.disposition?.toLowerCase() !== 'attachment'
        ? false
        : hasAttachments(child)
    )
  }
  if (node.disposition?.toLowerCase() === 'attachment') return true
  if (type.startsWith('text/') || type.startsWith('multipart/')) return false
  // Inline pictures with a Content-ID are part of the text
  if (type.startsWith('image/') && node.id && node.disposition?.toLowerCase() !== 'attachment') return false
  return !SIGNATURES.has(type)
}

const SIGNATURES = new Set([
  'application/pgp-signature',
  'application/pkcs7-signature',
  'application/x-pkcs7-signature',
  'application/pgp-encrypted'
])

/** Whether a message is encrypted (OpenPGP/MIME, or S/MIME enveloped data), from its structure */
export function isEncrypted(node: StructurePart | undefined): boolean {
  const type = (node?.type ?? '').toLowerCase()
  if (type === 'multipart/encrypted') return true
  if (type !== 'application/pkcs7-mime' && type !== 'application/x-pkcs7-mime') return false
  return (node?.parameters?.['smime-type'] ?? 'enveloped-data').toLowerCase() !== 'signed-data'
}

/** The part with the text to preview: the first text/plain that isn't an attachment, else text/html */
export function previewPart(node: StructurePart | undefined): StructurePart | null {
  let html: StructurePart | null = null
  const walk = (n: StructurePart | undefined): StructurePart | null => {
    if (!n) return null
    const type = (n.type ?? '').toLowerCase()
    if (n.childNodes?.length) {
      for (const child of n.childNodes) {
        const found = walk(child)
        if (found) return found
      }
      return null
    }
    if (n.disposition?.toLowerCase() === 'attachment') return null
    if (type === 'text/plain') return n
    if (type === 'text/html' && !html) html = n
    return null
  }
  return walk(node) ?? html
}

/** Decodes the start of a part (maybe cut off in the middle) into text */
export function decodePreview(data: Buffer, part: StructurePart, decoded = false): string {
  const encoding = (part.encoding ?? '').toLowerCase()
  let bytes: Buffer = data
  if (!decoded && encoding === 'base64') {
    const clean = data.toString('ascii').replace(/[^A-Za-z0-9+/]/g, '')
    bytes = Buffer.from(clean.slice(0, clean.length - (clean.length % 4)), 'base64')
  } else if (!decoded && encoding === 'quoted-printable') {
    bytes = decodeQuotedPrintable(data.toString('latin1'))
  }
  let text: string
  try {
    text = new TextDecoder(part.parameters?.charset || 'utf-8').decode(bytes)
  } catch {
    text = bytes.toString('utf8')
  }
  if ((part.type ?? '').toLowerCase() === 'text/html') text = htmlToPreview(text)
  return previewText(text)
}

function decodeQuotedPrintable(s: string): Buffer {
  const out: number[] = []
  const text = s.replace(/=\r?\n/g, '')
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '=' && /^[0-9A-Fa-f]{2}$/.test(text.slice(i + 1, i + 3))) {
      out.push(parseInt(text.slice(i + 1, i + 3), 16))
      i += 2
    } else if (c === '=') {
      // Cut off in the middle of an escape
      break
    } else out.push(c.charCodeAt(0) & 0xff)
  }
  return Buffer.from(out)
}

function htmlToPreview(html: string): string {
  return html
    .replace(/<(style|script|head|title)\b[\s\S]*?(<\/\1>|$)/gi, ' ')
    .replace(/<[^>]*>?/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
}

/** The first words: quotes, signatures and long runs of space left out */
export function previewText(text: string, max = 200): string {
  const lines: string[] = []
  for (const line of text.replace(/\r/g, '').split('\n')) {
    if (/^-- ?$/.test(line)) break
    if (/^\s*>/.test(line)) continue
    lines.push(line)
  }
  return lines.join(' ').replace(/�/g, '').replace(/\s+/g, ' ').trim().slice(0, max)
}

const SYSTEM_KEYWORDS = new Set([
  '$mdnsent',
  '$forwarded',
  '$junk',
  '$notjunk',
  'junk',
  'nonjunk',
  'notjunk',
  '$submitpending',
  '$submitted',
  '$phishing',
  '$hasattachment',
  '$hasnoattachment',
  '$important',
  '$recent'
])

/** The labels among a message's flags: keywords the user gave it, not the server's own */
export function labelsOf(flags: Iterable<string>): string[] {
  return [...flags].filter((f) => !f.startsWith('\\') && !SYSTEM_KEYWORDS.has(f.toLowerCase()))
}
