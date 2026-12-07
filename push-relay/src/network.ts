// Source addresses: who is calling (behind trusted reverse proxies), and whether a Nextcloud server is on
// the allow-list (addresses, networks, or host names resolved every few minutes).

import { BlockList, isIP } from 'node:net'
import { lookup } from 'node:dns/promises'
import type { Logger } from './log.ts'

export function normalizeIp(ip: string): string {
  const v4mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)
  return v4mapped ? v4mapped[1]! : ip
}

const family = (ip: string): 'ipv4' | 'ipv6' => (isIP(ip) === 6 ? 'ipv6' : 'ipv4')

/** Adds "10.0.0.0/8", "2001:db8::/32" or a single address to a BlockList. Returns false if it's neither. */
export function addNetwork(list: BlockList, entry: string): boolean {
  const [addr, bits] = entry.split('/')
  if (!addr || isIP(addr) === 0) return false
  if (bits === undefined) {
    list.addAddress(addr, family(addr))
    return true
  }
  const prefix = Number(bits)
  const max = isIP(addr) === 6 ? 128 : 32
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > max) return false
  list.addSubnet(addr, prefix, family(addr))
  return true
}

export function networkList(entries: string[]): BlockList {
  const list = new BlockList()
  for (const e of entries) {
    if (!addNetwork(list, e)) throw new Error(`not an address or network: ${e}`)
  }
  return list
}

export function inList(list: BlockList, ip: string): boolean {
  const n = normalizeIp(ip)
  return isIP(n) !== 0 && list.check(n, family(n))
}

/**
 * The caller's address. Behind a reverse proxy the TCP peer is the proxy; when it is a trusted one, the
 * address it appended to X-Forwarded-For is used, walking from the right past any other trusted proxies.
 */
export function clientIp(
  peer: string | undefined,
  forwardedFor: string | undefined,
  trusted: BlockList | null
): string {
  const p = normalizeIp(peer ?? '')
  if (!trusted || !forwardedFor || !inList(trusted, p)) return p
  const hops = forwardedFor
    .split(',')
    .map((h) => normalizeIp(h.trim()))
    .filter((h) => isIP(h) !== 0)
  for (let i = hops.length - 1; i >= 0; i--) {
    if (!inList(trusted, hops[i]!)) return hops[i]!
  }
  return hops[0] ?? p
}

/** Which Nextcloud servers may send notifications. Empty = everyone (an open relay). */
export class ServerAllowList {
  private networks: BlockList
  private resolved = new BlockList()
  private timer: NodeJS.Timeout | null = null
  private readonly hostnames: string[]
  readonly open: boolean
  private readonly log: Logger
  private readonly refreshMs: number

  constructor(entries: string[], log: Logger, refreshMs = 5 * 60 * 1000) {
    this.log = log
    this.refreshMs = refreshMs
    this.open = entries.length === 0
    const networks: string[] = []
    const hostnames: string[] = []
    for (const e of entries) (isIP(e.split('/')[0] ?? '') ? networks : hostnames).push(e)
    this.networks = networkList(networks)
    this.hostnames = hostnames
  }

  async start(): Promise<void> {
    if (this.hostnames.length === 0) return
    await this.refresh()
    this.timer = setInterval(() => void this.refresh(), this.refreshMs)
    this.timer.unref()
  }

  /** Resolves the host names again. A name that fails keeps nothing; the others still count. */
  async refresh(): Promise<void> {
    const next = new BlockList()
    for (const host of this.hostnames) {
      try {
        for (const { address } of await lookup(host, { all: true })) addNetwork(next, address)
      } catch (err) {
        this.log.warn('could not resolve an allowed server', { host, error: err as Error })
      }
    }
    this.resolved = next
  }

  allows(ip: string): boolean {
    return this.open || inList(this.networks, ip) || inList(this.resolved, ip)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
  }
}
