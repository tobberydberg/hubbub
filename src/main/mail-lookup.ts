import { createHash } from 'node:crypto'
import type { KeyLookupResult } from '@shared/mail'
import { parsePgp } from './mail-pgp'

// Looking up someone's public OpenPGP key, when you write to them and have none: in their domain's Web Key
// Directory (WKD: the domain is asked for the key of a hashed name), and on key servers (VKS, as
// keys.openpgp.org speaks it, or HKP over TLS). Only the address looked up is sent, nothing else. What's
// found is only offered: the window shows it to be kept or not. Answers are remembered for a while, misses
// for a shorter while.

const TIMEOUT = 8000
const KEEP_FOUND = 24 * 3_600_000
const KEEP_MISS = 3_600_000
const MAX_SIZE = 512 * 1024

const cache = new Map<string, { at: number; result: KeyLookupResult }>()

const ZBASE32 = 'ybndrfg8ejkmcpqxot1uwisza345h769'

/** z-base-32, as WKD writes the hashed local part */
export function zbase32(data: Buffer): string {
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of data) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += ZBASE32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += ZBASE32[(value << (5 - bits)) & 31]
  return out
}

/** The two places WKD keeps a key: the advanced one (openpgpkey.domain) first, then the direct one */
export function wkdUrls(email: string): string[] {
  const [local, domain] = email.split('@')
  const hash = zbase32(createHash('sha1').update(local.toLowerCase()).digest())
  const l = encodeURIComponent(local)
  return [
    `https://openpgpkey.${domain}/.well-known/openpgpkey/${domain}/hu/${hash}?l=${l}`,
    `https://${domain}/.well-known/openpgpkey/hu/${hash}?l=${l}`
  ]
}

/** Where a key server is asked, by how it's given: hkps://host (HKP) or https://host (VKS) */
export function serverUrl(server: string, email: string): string {
  const u = new URL(server)
  const e = encodeURIComponent(email)
  if (u.protocol === 'hkps:') return `https://${u.host}/pks/lookup?op=get&options=mr&search=${e}`
  if (u.protocol === 'https:') return `${u.origin}${u.pathname.replace(/\/+$/, '')}/vks/v1/by-email/${e}`
  throw new Error('Key servers are asked over TLS only: https:// (VKS) or hkps:// (HKP)')
}

async function fetchKey(url: string): Promise<Buffer | null> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT),
    redirect: 'follow',
    credentials: 'omit',
    headers: { Accept: 'application/pgp-keys, application/octet-stream, text/plain' }
  })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const body = Buffer.from(await res.arrayBuffer())
  if (body.length > MAX_SIZE) throw new Error('the answer is too big')
  return body.length ? body : null
}

/**
 * Looks for public keys of an address. `sources`: "wkd" for the address's own domain, and key servers
 * (https://… for VKS, hkps://… for HKP).
 */
export async function lookupKey(email: string, sources: string[]): Promise<KeyLookupResult> {
  const address = email.trim().toLowerCase()
  if (!/^[^\s@]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(address)) throw new Error('Not an email address')
  const key = `${address}|${sources.join(',')}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < (hit.result.found.length ? KEEP_FOUND : KEEP_MISS)) return hit.result
  const result: KeyLookupResult = { found: [], errors: [] }
  const seen = new Set<string>()
  for (const source of sources) {
    const urls = source === 'wkd' ? wkdUrls(address) : [serverUrl(source, address)]
    const name = source === 'wkd' ? `WKD (${address.split('@')[1]})` : new URL(source).host
    for (const url of urls) {
      try {
        const data = await fetchKey(url)
        if (!data) continue
        const parsed = await parsePgp(data)
        for (const k of parsed.keys) {
          if (k.hasPrivate || !k.emails.includes(address) || seen.has(k.fingerprint)) continue
          seen.add(k.fingerprint)
          result.found.push({
            source: name,
            fingerprint: k.fingerprint,
            name: k.name,
            emails: k.emails,
            armored: k.publicData,
            created: k.notBefore ? k.notBefore.getTime() : null,
            expires: k.notAfter ? k.notAfter.getTime() : null
          })
        }
        // The advanced WKD place answered: the direct one isn't asked
        if (source === 'wkd') break
      } catch (err) {
        // WKD's advanced place is often simply missing (no such host): only the last try counts
        if (source !== 'wkd' || url === urls[urls.length - 1])
          result.errors.push(`${name}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
  }
  cache.set(key, { at: Date.now(), result })
  return result
}
