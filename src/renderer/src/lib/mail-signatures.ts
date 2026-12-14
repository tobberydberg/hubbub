import { escapeHtml } from './mail-compose'
import { quoteSafe } from './mail-quote'
import { signatureHtml as asHtml } from './mail-signature'

// Signatures: several per sender address, each with a name. For each address one is chosen for new
// messages and one (maybe the same, maybe none) for replies and forwards. They're kept by Hubbub (in its
// settings), as HTML, with their pictures in them (data: URLs, sent inside the mail as parts it points at).
// An address's first list comes from the signature it had before: Hubbub's own (a mail server account) or
// Nextcloud Mail's.

export interface MailSignature {
  id: string
  name: string
  /** HTML (cleaned: see cleanSignature) */
  html: string
}

export interface SignatureSet {
  list: MailSignature[]
  /** The one new messages get; null: none */
  forNew: string | null
  /** The one replies and forwards get; null: none */
  forReplies: string | null
  /** Also kept in Nextcloud Mail (the one for new messages), for a mail server account's address */
  alsoNextcloud?: boolean
}

/** What a message is, for which signature it gets */
export type SignatureUse = 'new' | 'reply'

/** The key an address's signatures are kept under */
export const signatureKey = (email: string): string => email.trim().toLowerCase()

/** An address's first signatures: the one it had (named `name`) for both, or none */
export function seedSignatures(old: string | undefined, name: string, text?: boolean): SignatureSet {
  const plain = (t: string): string => t.trim().split(/\r?\n/).map(escapeHtml).join('<br>')
  const html = old?.trim() ? cleanSignature(text ? plain(old) : asHtml(old)) : ''
  if (!html) return { list: [], forNew: null, forReplies: null }
  const id = newSignatureId()
  return { list: [{ id, name, html }], forNew: id, forReplies: id }
}

export const newSignatureId = (): string => crypto.randomUUID().slice(0, 8)

/** The signature a message gets: for a new one, or for a reply or forward */
export function signatureFor(set: SignatureSet | undefined, use: SignatureUse): MailSignature | null {
  const id = use === 'new' ? set?.forNew : set?.forReplies
  return set?.list.find((s) => s.id === id) ?? null
}

/** A name for a new signature that the address's others don't have: "Signature 2", … */
export function freeName(list: MailSignature[], base: string): string {
  const taken = new Set(list.map((s) => s.name.trim().toLowerCase()))
  if (!taken.has(base.toLowerCase())) return base
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`
}

/** An address's signatures without one; what it was used for gets none */
export function withoutSignature(set: SignatureSet, id: string): SignatureSet {
  return {
    ...set,
    list: set.list.filter((s) => s.id !== id),
    forNew: set.forNew === id ? null : set.forNew,
    forReplies: set.forReplies === id ? null : set.forReplies
  }
}

/** Link addresses a signature may have */
const SAFE_HREF = /^(https?:|mailto:|tel:)/i

/**
 * A signature's HTML as Hubbub keeps and writes it (also one pasted in the HTML view): what the composer
 * takes from any mail (no scripts, style sheets or positioned boxes), links only to the web, mail and
 * phone, and only pictures kept inside it (data:) or on the web
 */
export function cleanSignature(html: string): string {
  const doc = new DOMParser().parseFromString(quoteSafe(html), 'text/html')
  for (const a of doc.querySelectorAll('[href]')) {
    if (!SAFE_HREF.test(a.getAttribute('href')?.trim() ?? '')) a.removeAttribute('href')
  }
  for (const img of [...doc.querySelectorAll('img')]) {
    const src = img.getAttribute('src')?.trim() ?? ''
    if (!/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(src) && !/^https:\/\//i.test(src)) img.remove()
  }
  // The composer's own marks don't go into a signature
  for (const el of doc.querySelectorAll('.hubbub-signature')) el.removeAttribute('class')
  return doc.body.innerHTML.trim()
}

/** Whether a signature has pictures from the web (not shown in Hubbub, and sent as links) */
export const hasWebPictures = (html: string): boolean => /<img[^>]+src\s*=\s*["']?https:/i.test(html)

/** A signature in a message being written (HTML): the "-- " line, then the signature */
export const signatureBlock = (html: string): string =>
  html ? `<div class="hubbub-signature">-- <br>${html}</div>` : ''

/** A signature as plain text (pictures left out, a link's address after its text) */
export function signatureText(html: string): string {
  if (!html.trim()) return ''
  const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, '\n'), 'text/html')
  for (const a of doc.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href') ?? ''
    const text = a.textContent?.trim() ?? ''
    const shown = href.replace(/^mailto:|^tel:/i, '')
    if (text && shown && !text.includes(shown)) a.append(` <${shown}>`)
  }
  for (const el of doc.querySelectorAll('p, div, li, tr, h1, h2, h3, h4, h5, h6')) el.append('\n')
  return (doc.body.textContent ?? '')
    .split('\n')
    .map((l) => l.replace(/[ \t\u00a0]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** A signature in a plain text message: after an empty line, the "-- " line */
export const plainSignature = (html: string): string => {
  const text = signatureText(html)
  return text ? `\n\n-- \n${text}` : ''
}

/**
 * A plain text message with its signature changed: the old one replaced where it is, or the new one put
 * before the quoted message (`quoteAt`: where it starts, -1 when there's none), or at the end
 */
export function swapPlainSignature(text: string, old: string, next: string, quoteAt = -1): string {
  if (old && text.includes(old)) return text.replace(old, next)
  if (!next) return text
  if (quoteAt >= 0) return `${text.slice(0, quoteAt).replace(/\s+$/, '')}${next}\n\n${text.slice(quoteAt)}`
  return `${text.replace(/\s+$/, '')}${next}`
}
