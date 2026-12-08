import { isIP } from 'node:net'
import { mt } from './i18n'

// Which servers a mail password or a request made for a message may go to. Nothing here touches the
// network, so it can be tested as it is.

const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'ac', 'gov', 'edu', 'or', 'ne'])

/** example.com for imap.example.com, example.co.uk for imap.example.co.uk (an address stays itself) */
export function domainOf(host: string): string {
  if (/^[\d.:]+$/.test(host)) return host
  const parts = host.toLowerCase().replace(/\.$/, '').split('.')
  const n =
    parts.length >= 3 && parts[parts.length - 1].length === 2 && SECOND_LEVEL.has(parts[parts.length - 2])
      ? 3
      : 2
  return parts.slice(-n).join('.')
}

/**
 * Whether the server for sending belongs to the mail account: the mail server itself, or a server in its
 * domain or in the domain of the user name or address (smtp.example.com for imap.example.com). Only then
 * is the mail password used for it without being typed again.
 */
export function sameMailDomain(
  mail: { host: string; username: string; email?: string },
  smtpHost: string
): boolean {
  const host = smtpHost.trim().toLowerCase()
  if (!host) return false
  if (host === mail.host.trim().toLowerCase()) return true
  // An address is only ever itself
  if (isIP(host)) return false
  const domains = [
    isIP(mail.host.trim()) ? '' : domainOf(mail.host.trim()),
    mail.username.split('@')[1]?.trim().toLowerCase(),
    mail.email?.split('@')[1]?.trim().toLowerCase()
  ].filter((d): d is string => !!d && d.includes('.'))
  return domains.some((d) => host === d || host.endsWith(`.${d}`) || domainOf(host) === d)
}

const v4 = (ip: string): number[] => ip.split('.').map(Number)

/**
 * Whether an address is this computer or on a private network (loopback, private, link-local, unique
 * local, carrier NAT, multicast and the like): never fetched for a message, whoever asks
 */
export function isPrivateAddress(address: string): boolean {
  const ip = address
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/%.*$/, '')
  const kind = isIP(ip)
  if (kind === 4) {
    const [a, b] = v4(ip)
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    )
  }
  if (kind === 6) {
    // An IPv4 address written as IPv6 (::ffff:10.0.0.1, ::ffff:a00:1, 64:ff9b::a00:1)
    const mapped = /^(?:::ffff:|64:ff9b::)(.+)$/.exec(ip)?.[1]
    if (mapped) {
      if (isIP(mapped) === 4) return isPrivateAddress(mapped)
      const parts = mapped.split(':').map((p) => parseInt(p, 16))
      if (parts.length === 2 && parts.every((p) => p >= 0 && p <= 0xffff))
        return isPrivateAddress(`${parts[0] >> 8}.${parts[0] & 255}.${parts[1] >> 8}.${parts[1] & 255}`)
      return true
    }
    if (ip === '::' || ip === '::1') return true
    const first = parseInt(ip.split(':')[0] || '0', 16)
    return (
      // fc00::/7 unique local, fe80::/10 link-local, fec0::/10 site-local, ff00::/8 multicast
      (first & 0xfe00) === 0xfc00 ||
      (first & 0xffc0) === 0xfe80 ||
      (first & 0xffc0) === 0xfec0 ||
      first >= 0xff00
    )
  }
  // Not an address at all
  return true
}

/** Names that are this computer or a private network whatever they resolve to */
const LOCAL_NAME = /(^|\.)(localhost|local|internal|lan|home|intranet|corp|localdomain)$/

/**
 * Why a URL from a message mustn't be fetched, or null when it may: only http(s) (https alone with
 * `httpsOnly`), and never this computer or a private network. `resolve` gives the addresses of a name.
 */
export async function blockedUrl(
  url: string,
  resolve: (host: string) => Promise<string[]>,
  httpsOnly = false
): Promise<string | null> {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return mt('polish2.mail.notAnAddress')
  }
  if (u.protocol !== 'https:' && (httpsOnly || u.protocol !== 'http:'))
    return httpsOnly ? 'Only https addresses can be used' : 'Only web addresses can be used'
  if (u.username || u.password) return mt('polish2.mail.noUserInAddress')
  const host = u.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (!host) return mt('polish2.mail.notAnAddress')
  if (isIP(host)) return isPrivateAddress(host) ? 'Addresses on your own network aren’t used' : null
  if (!host.includes('.') || LOCAL_NAME.test(host.toLowerCase())) return mt('polish2.mail.noLocalAddress')
  let addresses: string[]
  try {
    addresses = await resolve(host)
  } catch {
    return mt('polish2.imap.notFound')
  }
  if (!addresses.length) return mt('polish2.imap.notFound')
  return addresses.some(isPrivateAddress) ? 'Addresses on your own network aren’t used' : null
}
