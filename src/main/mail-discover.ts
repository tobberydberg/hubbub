import { resolveSrv } from 'node:dns/promises'
import { connect } from 'node:net'
import type { MailDiscovery } from '@shared/mail'

// Finding the mail server settings for an address, from the address's own domain only (nothing is asked
// of anyone else): its autoconfig file (as Thunderbird publishes them), its SRV records (RFC 6186), and
// last the usual server names, tried on the usual ports.

type Security = 'tls' | 'starttls' | 'none'
type Server = { host: string; port: number; security: Security; username: string }

const socketType = (s: string): Security =>
  /^ssl$/i.test(s) ? 'tls' : /^starttls$/i.test(s) ? 'starttls' : 'none'

const userFor = (pattern: string, email: string): string =>
  pattern
    .replace(/%EMAILADDRESS%/g, email)
    .replace(/%EMAILLOCALPART%/g, email.split('@')[0])
    .replace(/%EMAILDOMAIN%/g, email.split('@')[1] ?? '')

/** The first IMAP and SMTP servers in an autoconfig file (config-v1.1.xml) */
export function parseAutoconfig(xml: string, email: string): Pick<MailDiscovery, 'imap' | 'smtp'> {
  const server = (tag: string, type: string): Server | undefined => {
    const re = new RegExp(`<${tag}[^>]*type="${type}"[^>]*>([\\s\\S]*?)</${tag}>`, 'gi')
    for (const m of xml.matchAll(re)) {
      const field = (name: string): string =>
        new RegExp(`<${name}>\\s*([^<]*?)\\s*</${name}>`, 'i').exec(m[1])?.[1] ?? ''
      const host = field('hostname')
      const port = Number(field('port'))
      if (!host || !port) continue
      return {
        host: userFor(host, email),
        port,
        security: socketType(field('socketType')),
        username: userFor(field('username') || '%EMAILADDRESS%', email)
      }
    }
    return undefined
  }
  return { imap: server('incomingServer', 'imap'), smtp: server('outgoingServer', 'smtp') }
}

async function autoconfig(email: string, domain: string): Promise<MailDiscovery | null> {
  const urls = [
    `https://autoconfig.${domain}/mail/config-v1.1.xml?emailaddress=${encodeURIComponent(email)}`,
    `https://${domain}/.well-known/autoconfig/mail/config-v1.1.xml?emailaddress=${encodeURIComponent(email)}`
  ]
  for (const url of urls) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(6000), redirect: 'follow' })
      if (!res.ok) continue
      const found = parseAutoconfig(await res.text(), email)
      if (found.imap) return { ...found, via: new URL(url).host }
    } catch {
      // Next
    }
  }
  return null
}

async function srv(name: string): Promise<{ host: string; port: number } | null> {
  try {
    const records = (await resolveSrv(name)).filter((r) => r.name && r.name !== '.')
    records.sort((a, b) => a.priority - b.priority || b.weight - a.weight)
    return records[0] ? { host: records[0].name, port: records[0].port } : null
  } catch {
    return null
  }
}

async function srvRecords(email: string, domain: string): Promise<MailDiscovery | null> {
  const imaps = await srv(`_imaps._tcp.${domain}`)
  const imap = imaps ? null : await srv(`_imap._tcp.${domain}`)
  const submissions = await srv(`_submissions._tcp.${domain}`)
  const submission = submissions ? null : await srv(`_submission._tcp.${domain}`)
  const incoming = imaps ?? imap
  if (!incoming) return null
  const outgoing = submissions ?? submission
  return {
    imap: { ...incoming, security: imaps ? 'tls' : 'starttls', username: email },
    ...(outgoing
      ? { smtp: { ...outgoing, security: submissions ? 'tls' : 'starttls', username: email } }
      : {}),
    via: 'DNS'
  }
}

/** Whether something answers on host:port */
function answers(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = connect({ host, port, timeout: 4000 })
    const done = (ok: boolean): void => {
      s.destroy()
      resolve(ok)
    }
    s.once('connect', () => done(true))
    s.once('timeout', () => done(false))
    s.once('error', () => done(false))
  })
}

async function guess(email: string, domain: string): Promise<MailDiscovery | null> {
  const first = async (tries: [string, number, Security][]): Promise<Server | undefined> => {
    const results = await Promise.all(tries.map(([h, p]) => answers(h, p)))
    const i = results.indexOf(true)
    return i >= 0
      ? { host: tries[i][0], port: tries[i][1], security: tries[i][2], username: email }
      : undefined
  }
  const imap = await first([
    [`imap.${domain}`, 993, 'tls'],
    [`mail.${domain}`, 993, 'tls'],
    [domain, 993, 'tls'],
    [`imap.${domain}`, 143, 'starttls'],
    [`mail.${domain}`, 143, 'starttls']
  ])
  if (!imap) return null
  const smtp = await first([
    [`smtp.${domain}`, 587, 'starttls'],
    [`mail.${domain}`, 587, 'starttls'],
    [`smtp.${domain}`, 465, 'tls'],
    [`mail.${domain}`, 465, 'tls'],
    [domain, 587, 'starttls']
  ])
  return { imap, ...(smtp ? { smtp } : {}), via: 'the usual server names' }
}

/**
 * The local server a development build uses instead of Google's, iCloud's and Yahoo's while testing
 * (HUBBUB_MAIL_PRESET_SERVER="host:port:security,host:port:security", IMAP first, then SMTP)
 */
export function parsePresetServer(value: string | undefined): Pick<MailDiscovery, 'imap' | 'smtp'> | null {
  const parts = (value ?? '')
    .split(',')
    .map((p) => /^([\w.-]+):(\d{1,5}):(tls|starttls|none)$/.exec(p.trim()))
  const [imap, smtp] = parts
  if (!imap || !smtp) return null
  const server = (m: RegExpExecArray): Server => ({
    host: m[1],
    port: Number(m[2]),
    security: m[3] as Security,
    username: ''
  })
  return { imap: server(imap), smtp: server(smtp) }
}

export async function discover(email: string): Promise<MailDiscovery | null> {
  const address = email.trim().toLowerCase()
  const domain = /^[^\s@]+@([a-z0-9.-]+\.[a-z]{2,})$/i.exec(address)?.[1]
  if (!domain) return null
  return (
    (await autoconfig(address, domain)) ??
    (await srvRecords(address, domain)) ??
    (await guess(address, domain))
  )
}
