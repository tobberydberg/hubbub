// Signatures kept in Nextcloud Mail as well as in Hubbub. Nextcloud Mail keeps a sender address's
// signature as HTML; Hubbub's are text, or HTML pasted from a signature generator.

/** A sender address in Nextcloud Mail: an account's own, or one of its aliases */
export interface NcSenderAddress {
  email: string
  name: string
  /** Nextcloud Mail's account id */
  account: number
  /** The alias's id, for an alias */
  aliasId?: number
  /** As Nextcloud Mail keeps it (HTML), empty for none */
  signature: string
}

/** The address in Nextcloud Mail that is this one (an account's own before an alias), if any */
export function matchNcAddress(list: NcSenderAddress[], email: string): NcSenderAddress | undefined {
  const want = email.trim().toLowerCase()
  if (!want) return undefined
  const same = list.filter((a) => a.email.trim().toLowerCase() === want)
  return same.find((a) => a.aliasId === undefined) ?? same[0]
}

const looksLikeHtml = (s: string): boolean => /<[a-z][\s\S]*>/i.test(s)

const escapeHtml = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string)

/** A signature as Nextcloud Mail keeps it: HTML as it is, text with its lines kept */
export function signatureHtml(signature: string): string {
  const s = signature.replace(/\s+$/, '')
  if (!s) return ''
  if (looksLikeHtml(s)) return s
  return s.split(/\r?\n/).map(escapeHtml).join('<br>')
}

/** Elements a signature written as plain text becomes in Nextcloud Mail */
const PLAIN_TAGS = new Set(['P', 'DIV', 'BR', 'SPAN'])

/**
 * A signature from Nextcloud Mail to change in a text box: as text when it is only text (in paragraphs or
 * lines), else as its HTML, so formatting isn't lost by saving it back
 */
export function signatureForEditing(html: string): string {
  if (!looksLikeHtml(html)) return html
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const all = [...doc.body.querySelectorAll('*')]
  if (all.some((el) => !PLAIN_TAGS.has(el.tagName) || el.attributes.length)) return html
  const lines: string[] = []
  let line = ''
  const walk = (n: Node): void => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) line += c.textContent ?? ''
      else if ((c as Element).tagName === 'BR') {
        lines.push(line)
        line = ''
      } else if ((c as Element).tagName === 'SPAN') walk(c)
      else {
        if (line) lines.push(line)
        line = ''
        walk(c)
        if (line) lines.push(line)
        line = ''
      }
    }
  }
  walk(doc.body)
  if (line) lines.push(line)
  return lines.join('\n').trim()
}
