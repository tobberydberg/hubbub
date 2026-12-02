import type { MailAddress } from '@shared/mail'
import { parseAddresses } from './mail-compose'

// Email links (mailto:, RFC 6068): who to write to, and the subject and text to start with. The address
// part and the to, cc and bcc fields can each hold several addresses; other fields (such as In-Reply-To)
// are left out, as a link from anywhere shouldn't set more than a person could type.

export interface Mailto {
  to: MailAddress[]
  cc: MailAddress[]
  bcc: MailAddress[]
  subject: string
  body: string
}

/** Decodes %xx (as UTF-8), leaving a broken sequence as it is */
const decode = (s: string): string => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

export function parseMailto(link: string): Mailto | null {
  if (!/^mailto:/i.test(link)) return null
  const rest = link.slice(7)
  const q = rest.indexOf('?')
  const path = q >= 0 ? rest.slice(0, q) : rest
  const out: Mailto = { to: parseAddresses(decode(path)), cc: [], bcc: [], subject: '', body: '' }
  if (q >= 0) {
    for (const pair of rest.slice(q + 1).split('&')) {
      const eq = pair.indexOf('=')
      if (eq < 0) continue
      const key = decode(pair.slice(0, eq)).toLowerCase()
      // RFC 6068 uses %20 for spaces; "+" is kept as it is
      const value = decode(pair.slice(eq + 1))
      if (key === 'to') out.to.push(...parseAddresses(value))
      else if (key === 'cc') out.cc.push(...parseAddresses(value))
      else if (key === 'bcc') out.bcc.push(...parseAddresses(value))
      else if (key === 'subject') out.subject = value.replace(/[\r\n]+/g, ' ').slice(0, 500)
      else if (key === 'body') out.body = value.replace(/\r\n?/g, '\n').slice(0, 100_000)
    }
  }
  return out.to.length || out.cc.length || out.bcc.length || out.subject || out.body ? out : null
}
