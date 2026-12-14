// Signatures kept in Nextcloud Mail as well as in Hubbub. Nextcloud Mail keeps a sender address's
// signature as HTML; one Hubbub had before (see mail-signatures.ts) was text, or HTML pasted from a
// signature generator.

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
