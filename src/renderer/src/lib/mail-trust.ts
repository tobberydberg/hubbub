import type { MailAddress, MailHeaders } from '@shared/mail'

// What Mail says above a message when something looks wrong (the receiving server's sender checks
// failed, a display name with someone else's address in it, a link that says one site and goes to
// another), and what it offers for mailing lists (unsubscribing) and read receipts. These are hints,
// not proof.

export interface TrustWarning {
  kind: 'auth' | 'name' | 'reply-to'
  text: string
}

/** The receiving server's verdicts (Authentication-Results) that failed: spf, dkim, dmarc */
export function failedChecks(results: string[]): string[] {
  const failed = new Set<string>()
  for (const r of results) {
    for (const m of r.matchAll(/\b(spf|dkim|dmarc)\s*=\s*(fail|softfail|permerror)\b/gi)) {
      if (m[1].toLowerCase() === 'spf' && m[2].toLowerCase() === 'softfail') continue
      failed.add(m[1].toUpperCase())
    }
  }
  return [...failed]
}

/** Whether the receiving server vouched for the sender (DMARC, or DKIM for the sender's domain, passed) */
export function senderVerified(results: string[], fromDomain: string): boolean {
  const domain = fromDomain.toLowerCase()
  return results.some(
    (r) =>
      /\bdmarc\s*=\s*pass\b/i.test(r) ||
      new RegExp(`\\bdkim\\s*=\\s*pass\\b[^;]*header\\.(d|i)=@?${domain.replace(/\./g, '\\.')}\\b`, 'i').test(
        r
      )
  )
}

const domainOf = (email: string): string => email.split('@')[1]?.toLowerCase() ?? ''

/**
 * The verdicts of the server that received the message: the topmost Authentication-Results header and
 * the others by that same server. A sender can put such headers of its own further down, which say
 * nothing.
 */
export function receivedResults(results: string[]): string[] {
  const server = (r: string): string => r.split(';')[0].trim().split(/\s+/)[0].toLowerCase()
  if (!results.length) return []
  const mine = server(results[0])
  return results.filter((r) => server(r) === mine)
}

/** Whether a domain that was checked (d) stands for an address's domain: the same, or one above or below it */
const aligned = (domain: string, d: string): boolean =>
  !!d && d.includes('.') && (d === domain || domain.endsWith(`.${d}`) || d.endsWith(`.${domain}`))

/**
 * Why a mail can't be taken as coming from a meeting's organizer, or null when it can: it has to be
 * from the organizer's own address (From, or Sender), and the receiving server has to vouch for that
 * address's domain (DMARC passed for From, or a DKIM signature of the domain). An invitation's own
 * ORGANIZER line proves nothing: whoever writes the mail writes that too.
 */
export function organizerDoubt(
  organizer: string,
  mail: { from: string[]; sender?: string },
  results: string[]
): string | null {
  const who = organizer.trim().toLowerCase()
  if (!who) return 'the invitation names no organizer'
  const from = mail.from.map((a) => a.toLowerCase())
  const isFrom = from.length === 1 && from[0] === who
  const isSender = mail.sender?.toLowerCase() === who
  if (!isFrom && !isSender)
    return `it was sent by ${from.join(', ') || 'an unknown sender'}, not by the organizer (${who})`
  const mine = receivedResults(results)
  if (!mine.length) return 'your mail server doesn’t say whether the sender is who they claim to be'
  const domain = domainOf(who)
  const dmarc =
    isFrom &&
    mine.some((r) =>
      [...r.matchAll(/\bdmarc\s*=\s*pass\b([^;]*)/gi)].some((m) => {
        const checked = /\bheader\.from=([^\s;()]+)/i.exec(m[1])?.[1]?.toLowerCase()
        return !checked || aligned(domain, checked)
      })
    )
  const dkim = mine.some((r) =>
    [...r.matchAll(/\bdkim\s*=\s*pass\b([^;]*)/gi)].some((m) =>
      [...m[1].matchAll(/\bheader\.(?:d|i)=([^\s;()]+)/gi)].some((d) =>
        aligned(domain, d[1].toLowerCase().replace(/^.*@/, ''))
      )
    )
  )
  return dmarc || dkim ? null : 'your mail server couldn’t confirm that it’s from the organizer'
}

/** Warnings for a message's sender */
export function senderWarnings(
  from: MailAddress | undefined,
  replyTo: MailAddress[],
  headers: MailHeaders,
  knownAddresses: Set<string>
): TrustWarning[] {
  const out: TrustWarning[] = []
  const failed = failedChecks(headers.authenticationResults)
  if (failed.length)
    out.push({
      kind: 'auth',
      text: `The receiving mail server couldn’t confirm the sender (${failed.join(', ')} failed). It may not be from who it says.`
    })
  if (!from) return out
  const named = from.name?.match(/[^\s<>()"',;]+@[^\s<>()"',;]+\.[a-z]{2,}/i)?.[0]
  if (named && named.toLowerCase() !== from.email.toLowerCase())
    out.push({
      kind: 'name',
      text: `The sender’s name contains another address (${named}) than the one it was sent from (${from.email}).`
    })
  const reply = replyTo[0]?.email
  if (
    reply &&
    domainOf(reply) !== domainOf(from.email) &&
    !knownAddresses.has(reply.toLowerCase()) &&
    !knownAddresses.has(from.email.toLowerCase())
  )
    out.push({
      kind: 'reply-to',
      text: `Replies go to ${reply}, not to the sender’s own domain.`
    })
  return out
}

const hostOf = (s: string): string | null => {
  try {
    return new URL(/^[a-z][\w+.-]*:/i.test(s) ? s : `https://${s}`).hostname
      .replace(/^www\./, '')
      .toLowerCase()
  } catch {
    return null
  }
}

/**
 * Whether a link's text names another site than it goes to: the text looks like an address
 * (example.com, https://…) and its site isn't the link's (or one under it)
 */
export function deceptiveLink(text: string, href: string): boolean {
  const t = text.trim()
  if (!/^https?:\/\//i.test(href)) return false
  if (!/^(https?:\/\/)?([a-z0-9-]+\.)+[a-z]{2,}(\/\S*)?$/i.test(t)) return false
  const shown = hostOf(t)
  const real = hostOf(href)
  if (!shown || !real) return false
  return !(real === shown || real.endsWith(`.${shown}`) || shown.endsWith(`.${real}`))
}

export interface Unsubscribe {
  /** RFC 8058: a POST to this address unsubscribes */
  oneClick?: string
  /** Unsubscribing by mail */
  mail?: { to: string; subject: string; body: string }
  /** The list's page for it */
  web?: string
}

/** How a list can be left, from its List-Unsubscribe (and -Post) headers */
export function parseUnsubscribe(header: string | undefined, post: string | undefined): Unsubscribe | null {
  if (!header) return null
  const urls = [...header.matchAll(/<([^>]+)>/g)].map((m) => m[1].trim())
  const out: Unsubscribe = {}
  for (const url of urls) {
    if (/^mailto:/i.test(url) && !out.mail) {
      const [address, query = ''] = url.slice(7).split('?')
      const params = new URLSearchParams(query)
      const to = decodeURIComponent(address)
      if (/@/.test(to))
        out.mail = {
          to,
          subject: params.get('subject') || 'unsubscribe',
          body: params.get('body') || 'unsubscribe'
        }
    } else if (/^https:\/\//i.test(url) && !out.web) {
      out.web = url
      if (post && /List-Unsubscribe\s*=\s*One-Click/i.test(post)) out.oneClick = url
    } else if (/^http:\/\//i.test(url) && !out.web) out.web = url
  }
  return out.oneClick || out.mail || out.web ? out : null
}

/** Where a read receipt would go, when one should be offered: not when it goes to another domain */
export function receiptAddress(headers: MailHeaders, from: MailAddress | undefined): string | null {
  const to = headers.dispositionNotificationTo?.match(/[^\s<>,"]+@[^\s<>,"]+/)?.[0]
  if (!to) return null
  const returnPath = headers.returnPath?.match(/[^\s<>,"]+@[^\s<>,"]+/)?.[0] ?? from?.email
  if (returnPath && domainOf(returnPath) !== domainOf(to)) return null
  return to
}

/** Whether pictures from the internet are loaded for this sender: chosen for them or their domain */
export function imagesTrusted(trusted: string[], email: string | undefined): boolean {
  if (!email) return false
  const e = email.toLowerCase()
  return trusted.some((t) => t.toLowerCase() === e || t.toLowerCase() === `@${domainOf(e)}`)
}
