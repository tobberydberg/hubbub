import { resolveSrv } from 'node:dns/promises'
import { connect as netConnect, type Socket } from 'node:net'
import { connect as tlsConnect, type TLSSocket } from 'node:tls'
import type { SieveScripts } from '@shared/ipc'
import { imapCredentials } from './imap'

// Mail filters on the mail server itself (ManageSieve, RFC 5804), for those who read mail straight from
// it rather than through Nextcloud Mail: the active Sieve script read and written with the same user
// name and password as the mail. Only the active script is changed; one is made (and made active) when
// there is none. The connection is encrypted (STARTTLS) unless the mail server is set up without.

const TIMEOUT = 20_000
const SCRIPT_NAME = 'nextcloud'

interface Response {
  status: 'OK' | 'NO' | 'BYE'
  /** The lines before the status, with their literals ({n} strings) in place */
  lines: string[]
  /** The text after the status: the reason on NO */
  text: string
}

/** A quoted Sieve string, or a literal when it has line breaks or quotes */
const quote = (s: string): string =>
  /["\\\r\n]/.test(s) || Buffer.byteLength(s) > 1024 ? `{${Buffer.byteLength(s)}+}\r\n${s}` : `"${s}"`

class Session {
  private buffer = Buffer.alloc(0)
  private waiting: (() => void) | null = null
  private failed: Error | null = null

  constructor(private socket: Socket | TLSSocket) {
    this.listen(socket)
  }

  private listen(socket: Socket | TLSSocket): void {
    socket.setTimeout(TIMEOUT)
    socket.on('data', (chunk: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, chunk])
      this.waiting?.()
    })
    const fail = (err: Error): void => {
      this.failed = err
      this.waiting?.()
    }
    socket.on('error', fail)
    socket.on('timeout', () => {
      fail(Object.assign(new Error('The server stopped answering'), { code: 'ETIMEOUT' }))
      socket.destroy()
    })
    socket.on('close', () => fail(new Error('The connection closed')))
  }

  /** Waits for more from the server */
  private more(): Promise<void> {
    if (this.failed) return Promise.reject(this.failed)
    return new Promise((resolve, reject) => {
      this.waiting = () => {
        this.waiting = null
        if (this.failed) reject(this.failed)
        else resolve()
      }
    })
  }

  /** One line, without its CRLF; a literal ({n}) at its end is read along */
  private async line(): Promise<string> {
    for (;;) {
      const end = this.buffer.indexOf('\r\n')
      if (end >= 0) {
        let line = this.buffer.subarray(0, end).toString('utf8')
        this.buffer = this.buffer.subarray(end + 2)
        const literal = /\{(\d+)\+?\}$/.exec(line)
        if (literal) {
          const size = Number(literal[1])
          while (this.buffer.length < size) await this.more()
          const text = this.buffer.subarray(0, size).toString('utf8')
          this.buffer = this.buffer.subarray(size)
          line = line.slice(0, literal.index) + JSON.stringify(text) + (await this.line())
        }
        return line
      }
      await this.more()
    }
  }

  /** The server's answer: lines until OK, NO or BYE */
  async response(): Promise<Response> {
    const lines: string[] = []
    for (;;) {
      const line = await this.line()
      const m = /^(OK|NO|BYE)\b\s*(?:\([^)]*\)\s*)?(.*)$/i.exec(line)
      if (m) return { status: m[1].toUpperCase() as Response['status'], lines, text: unquote(m[2]) }
      lines.push(line)
    }
  }

  async command(text: string): Promise<Response> {
    if (this.failed) throw this.failed
    this.socket.write(`${text}\r\n`)
    return this.response()
  }

  /** Switches to TLS on the same connection */
  async startTls(host: string): Promise<void> {
    const plain = this.socket
    plain.removeAllListeners('data')
    plain.removeAllListeners('timeout')
    const secure = tlsConnect({ socket: plain, servername: host, rejectUnauthorized: true })
    await new Promise<void>((resolve, reject) => {
      secure.once('secureConnect', resolve)
      secure.once('error', reject)
    })
    this.buffer = Buffer.alloc(0)
    this.socket = secure
    this.listen(secure)
  }

  end(): void {
    this.socket.end()
    this.socket.destroy()
  }
}

/** A quoted or JSON-ish string from the server as its text */
function unquote(s: string): string {
  const t = s.trim()
  if (t.startsWith('"')) {
    try {
      return JSON.parse(t) as string
    } catch {
      return t.slice(1, -1).replace(/\\(["\\])/g, '$1')
    }
  }
  return t
}

/** example.com for imap.example.com (an address stays itself) */
const domainOf = (host: string): string =>
  /^[\d.:]+$/.test(host) ? host : host.toLowerCase().split('.').slice(-2).join('.')

/** The server's reason, without its warnings and the name of its temporary file */
function reason(r: Response): string {
  const lines = (r.text || r.status)
    .split(/\r?\n/)
    .map((l) => l.replace(/^\S+\.tmp:\s*/, '').trim())
    .filter((l) => l && !/\bwarning:/i.test(l) && !/^error: validation failed\.?$/i.test(l))
  return lines.join(' ') || r.text || r.status
}

const fail = (what: string, r: Response): Error => new Error(`${what}: ${reason(r)}`)

/** Where the filter server is: as set, or as the mail domain publishes it (DNS SRV _sieve._tcp), or the mail server's */
async function whereIs(
  settings: { host: string; username: string },
  server?: { host?: string; port?: number }
): Promise<{ host: string; port: number }> {
  const port = Math.round(Number(server?.port)) || 0
  if (server?.host?.trim()) return { host: server.host.trim().toLowerCase(), port: port || 4190 }
  if (!port) {
    const domains = [
      ...new Set([settings.username.split('@')[1], domainOf(settings.host)].filter((d): d is string => !!d))
    ]
    for (const domain of domains) {
      const found = await Promise.race([
        resolveSrv(`_sieve._tcp.${domain}`).catch(() => []),
        new Promise<[]>((r) => setTimeout(() => r([]), 4000))
      ])
      const best = [...found].sort((a, b) => a.priority - b.priority || b.weight - a.weight)[0]
      if (best?.name && best.port)
        return { host: best.name.toLowerCase().replace(/\.$/, ''), port: best.port }
    }
  }
  return { host: settings.host, port: port || 4190 }
}

async function open(
  accountId: string,
  server?: { host?: string; port?: number }
): Promise<{ session: Session; extensions: string[]; where: string }> {
  const { settings, password } = imapCredentials(accountId)
  const { host, port } = await whereIs(settings, server)
  // The mail password goes only to the mail server's own domain (sieve.example.com for imap.example.com),
  // or where the mail domain itself says its filter server is (DNS)
  const mailDomains = [domainOf(settings.host), settings.username.split('@')[1]?.toLowerCase()].filter(
    Boolean
  )
  if (
    host !== settings.host &&
    !mailDomains.includes(domainOf(host)) &&
    !(await publishedBy(host, mailDomains))
  ) {
    throw new Error(`The filter server must be in the mail server’s domain (${domainOf(settings.host)})`)
  }
  if (!(port > 0 && port < 65536)) throw new Error('Invalid port')
  const where = `${host}:${port}`
  const socket = netConnect({ host, port })
  await new Promise<void>((resolve, reject) => {
    const nothing = (): Error =>
      new Error(
        `Nothing answers at ${where}: the mail server may not offer mail filters (ManageSieve) there, or a firewall blocks the port. Ask your mail provider where its filter server is, and enter it below.`
      )
    const timer = setTimeout(() => {
      socket.destroy()
      reject(nothing())
    }, TIMEOUT)
    socket.once('connect', () => {
      clearTimeout(timer)
      resolve()
    })
    socket.once('error', (err: NodeJS.ErrnoException) => {
      clearTimeout(timer)
      reject(
        err.code === 'ECONNREFUSED'
          ? new Error(`The mail server has no filter service (ManageSieve) at ${where}`)
          : err.code === 'ENOTFOUND'
            ? new Error(`The filter server ${host} wasn’t found`)
            : ['ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH', 'ECONNRESET'].includes(err.code ?? '')
              ? nothing()
              : err
      )
    })
  })
  const session = new Session(socket)
  try {
    let caps = await session.response()
    if (caps.status !== 'OK') throw fail('The filter server refused the connection', caps)
    const offers = (name: string): boolean => caps.lines.some((l) => l.toUpperCase().startsWith(`"${name}"`))
    if (settings.security !== 'none') {
      if (!offers('STARTTLS')) throw new Error('The filter server can’t encrypt the connection (no STARTTLS)')
      const started = await session.command('STARTTLS')
      if (started.status !== 'OK') throw fail('The filter server couldn’t encrypt the connection', started)
      await session.startTls(host)
      // The capabilities again, over the encrypted connection
      caps = await session.response()
    }
    const sieveLine = caps.lines.find((l) => l.toUpperCase().startsWith('"SIEVE"'))
    const extensions = sieveLine
      ? unquote(sieveLine.slice('"SIEVE"'.length)).split(/\s+/).filter(Boolean)
      : []
    const auth = Buffer.from(`\0${settings.username}\0${password}`).toString('base64')
    const r = await session.command(`AUTHENTICATE "PLAIN" "${auth}"`)
    if (r.status !== 'OK') throw new Error('The filter server didn’t accept the user name or password')
    return { session, extensions, where }
  } catch (err) {
    session.end()
    throw err
  }
}

/** Whether one of the mail domains publishes this host as its filter server (DNS SRV) */
async function publishedBy(host: string, domains: string[]): Promise<boolean> {
  for (const domain of domains) {
    const found = await resolveSrv(`_sieve._tcp.${domain}`).catch(() => [])
    if (found.some((r) => r.name.toLowerCase().replace(/\.$/, '') === host)) return true
  }
  return false
}

/** The scripts on the server and the text of the active one */
export async function sieveScripts(
  accountId: string,
  server?: { host?: string; port?: number }
): Promise<SieveScripts> {
  const { session: s, extensions, where } = await open(accountId, server)
  try {
    const list = await s.command('LISTSCRIPTS')
    if (list.status !== 'OK') throw fail('The filters couldn’t be listed', list)
    const scripts = list.lines.map((l) => {
      const m = /^("(?:[^"\\]|\\.)*")\s*(ACTIVE)?/i.exec(l)
      return { name: m ? unquote(m[1]) : l, active: !!m?.[2] }
    })
    const active = scripts.find((x) => x.active)?.name ?? null
    let script = ''
    if (active) {
      const got = await s.command(`GETSCRIPT ${quote(active)}`)
      if (got.status !== 'OK') throw fail('The filters couldn’t be read', got)
      script = got.lines.map((l) => unquote(l)).join('')
    }
    await s.command('LOGOUT').catch(() => undefined)
    return { scripts, active, script, extensions, where }
  } finally {
    s.end()
  }
}

/** Writes the active script (checked by the server first); makes one, and active, when there is none */
export async function saveSieveScript(
  accountId: string,
  script: string,
  server?: { host?: string; port?: number }
): Promise<void> {
  const { session: s } = await open(accountId, server)
  try {
    const checked = await s.command(`CHECKSCRIPT ${quote(script)}`)
    if (checked.status !== 'OK') throw fail('The mail server didn’t accept the filters', checked)
    const list = await s.command('LISTSCRIPTS')
    const active = list.lines.map((l) => /^("(?:[^"\\]|\\.)*")\s*ACTIVE/i.exec(l)?.[1]).find(Boolean)
    const name = active ? unquote(active) : SCRIPT_NAME
    const put = await s.command(`PUTSCRIPT ${quote(name)} ${quote(script)}`)
    if (put.status !== 'OK') throw fail('The filters couldn’t be saved', put)
    if (!active) {
      const set = await s.command(`SETACTIVE ${quote(name)}`)
      if (set.status !== 'OK') throw fail('The filters were saved but couldn’t be turned on', set)
    }
    await s.command('LOGOUT').catch(() => undefined)
  } finally {
    s.end()
  }
}
