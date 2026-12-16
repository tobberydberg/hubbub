import { escapeHtml } from './mail-compose'
import { quoteSafe } from './mail-quote'
import { signatureHtml as asHtml } from './mail-signature'

// Signatures: several per sender address, each with a name. For each address one is chosen for new
// messages and one (maybe the same, maybe none) for replies and forwards. They're kept by Hubbub (in its
// settings), as HTML, with their pictures in them (data: URLs, sent inside the mail as parts it points at).
// Pictures from the web in a signature pasted or written as HTML are fetched (by the main process) and kept
// inside it the same way; one that can't be fetched stays a link to the web.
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

/**
 * Whether a change to an address's signatures goes to Nextcloud Mail, which keeps one per address (the one
 * for new messages, without its name): when the one for new messages is another one, or its text changed,
 * or keeping it there was just turned on. A new name, or a change to the others, stays in Hubbub.
 */
export function changesForNextcloud(before: SignatureSet, after: SignatureSet): boolean {
  const html = (s: SignatureSet): string => signatureFor(s, 'new')?.html ?? ''
  return html(before) !== html(after) || (!before.alsoNextcloud && !!after.alsoNextcloud)
}

/**
 * An address's signatures with one taken from elsewhere (Nextcloud Mail's) added: for new messages, and for
 * replies and forwards too when none was chosen for them
 */
export function withTakenSignature(
  set: SignatureSet,
  html: string,
  name: string,
  id = newSignatureId()
): SignatureSet {
  return {
    ...set,
    list: [...set.list, { id, name: freeName(set.list, name), html }],
    forNew: id,
    forReplies: set.forReplies ?? id
  }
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

/** At most this many pictures from the web are fetched for one signature */
const MAX_WEB_PICTURES = 20

const WEB_SRC = /^https?:\/\//i

/** The addresses of a signature's pictures from the web (http or https), each once */
export function webPictureSources(html: string): string[] {
  if (!/<img/i.test(html)) return []
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const found = [...doc.querySelectorAll('img')].map((img) => img.getAttribute('src')?.trim() ?? '')
  return [...new Set(found.filter((src) => WEB_SRC.test(src)))]
}

/** A picture kept inside a signature: its data: URL and its size in pixels (as made smaller, if it was) */
export interface KeptPicture {
  src: string
  width: number
  height: number
  /** Made smaller to fit (at most 600 pixels wide, 1 MB) */
  scaled?: boolean
}

/** The widest a picture in a signature is shown when nothing says how wide (as one added from the computer) */
export const SHOWN_WIDTH = 300

const pixels = (value: string | null): number | null =>
  value !== null && /^\s*\d+(\.\d+)?\s*(px)?\s*$/i.test(value) ? Math.round(parseFloat(value)) : null

/**
 * The width and height a picture is shown at (null: no such attribute): with nothing said, at most 300
 * pixels wide, as a picture from the computer. What the HTML said stays, but a picture made smaller isn't
 * shown larger than it now is (keeping its shape). Sizes that aren't pixels (50%) stay as they were.
 */
export function fitSize(
  said: { width: string | null; height: string | null },
  picture: { width: number; height: number; scaled?: boolean }
): { width: string | null; height: string | null } {
  if (said.width === null && said.height === null)
    return { width: String(Math.min(picture.width, SHOWN_WIDTH)), height: null }
  const w = pixels(said.width)
  const h = pixels(said.height)
  if (!picture.scaled || (w === null && h === null)) return said
  if (w !== null) {
    const width = Math.min(w, picture.width)
    if (h === null) return { width: String(width), height: said.height }
    return { width: String(width), height: String(width === w ? h : Math.round((h * width) / w)) }
  }
  return { width: said.width, height: String(Math.min(h as number, picture.height)) }
}

/** The HTML with the pictures from the web that were fetched kept inside (`kept`: by address), sized to fit */
export function withPicturesInside(html: string, kept: Record<string, KeptPicture>): string {
  if (!Object.keys(kept).length) return html
  const doc = new DOMParser().parseFromString(html, 'text/html')
  for (const img of doc.querySelectorAll('img')) {
    const pic = kept[img.getAttribute('src')?.trim() ?? '']
    if (!pic) continue
    img.setAttribute('src', pic.src)
    const size = fitSize({ width: img.getAttribute('width'), height: img.getAttribute('height') }, pic)
    for (const key of ['width', 'height'] as const) {
      const value = size[key]
      if (value === null) img.removeAttribute(key)
      else img.setAttribute(key, value)
    }
  }
  return doc.body.innerHTML
}

/**
 * A signature's pictures from the web fetched and kept inside it (as pictures from the computer are), for
 * a signature pasted or written as HTML. `fetchPicture` gives a picture (made smaller as one from the
 * computer is), or null when it can't be had; addresses in `skip` (failed before) aren't asked again.
 * `missed`: the addresses not kept inside (an https one stays a link; an http one is left out by
 * cleanSignature).
 */
export async function keepPicturesInside(
  html: string,
  fetchPicture: (url: string) => Promise<KeptPicture | null>,
  skip: ReadonlySet<string> = new Set()
): Promise<{ html: string; missed: string[] }> {
  const all = webPictureSources(html)
  const asked = all.filter((url) => !skip.has(url)).slice(0, MAX_WEB_PICTURES)
  const got = await Promise.all(asked.map((url) => fetchPicture(url).catch(() => null)))
  const kept: Record<string, KeptPicture> = {}
  asked.forEach((url, i) => {
    const pic = got[i]
    if (pic && /^data:image\/(png|jpeg|gif|webp);base64,/i.test(pic.src)) kept[url] = pic
  })
  return { html: withPicturesInside(html, kept), missed: all.filter((url) => !kept[url]) }
}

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
