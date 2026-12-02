import { describe, expect, it } from 'vitest'
import { serverUrl, wkdUrls, zbase32 } from './mail-lookup'

describe('WKD', () => {
  it('hashes the local part as RFC draft-koch-openpgp-webkey-service says', () => {
    // The example from the WKD draft: "Joe.Doe@Example.ORG"
    expect(wkdUrls('Joe.Doe@example.org')[0]).toBe(
      'https://openpgpkey.example.org/.well-known/openpgpkey/example.org/hu/iy9q119eutrkn8s1mk4r39qejnbu3n5q?l=Joe.Doe'
    )
    expect(wkdUrls('Joe.Doe@example.org')[1]).toBe(
      'https://example.org/.well-known/openpgpkey/hu/iy9q119eutrkn8s1mk4r39qejnbu3n5q?l=Joe.Doe'
    )
    expect(zbase32(Buffer.from([0xf0]))).toBe('6y')
  })
})

describe('key servers', () => {
  it('asks VKS and HKP over TLS only', () => {
    expect(serverUrl('https://keys.openpgp.org', 'a@b.se')).toBe(
      'https://keys.openpgp.org/vks/v1/by-email/a%40b.se'
    )
    expect(serverUrl('hkps://keyserver.example', 'a@b.se')).toBe(
      'https://keyserver.example/pks/lookup?op=get&options=mr&search=a%40b.se'
    )
    expect(() => serverUrl('hkp://keyserver.example', 'a@b.se')).toThrow(/TLS/)
  })
})

describe('lookupKey', () => {
  it('offers keys for the address and remembers misses, sending only the address', async () => {
    const { lookupKey } = await import('./mail-lookup')
    const openpgp = await import('openpgp')
    const { publicKey } = await openpgp.generateKey({
      type: 'ecc',
      curve: 'curve25519Legacy',
      userIDs: [{ name: 'Bo', email: 'bo@vks.test' }],
      format: 'armored'
    })
    const asked: string[] = []
    const real = globalThis.fetch
    globalThis.fetch = (async (url: string) => {
      asked.push(String(url))
      return String(url).includes('bo%40vks.test')
        ? new Response(publicKey, { status: 200 })
        : new Response('', { status: 404 })
    }) as typeof fetch
    try {
      const r = await lookupKey('Bo@vks.test', ['https://vks.test'])
      expect(r.found.map((k) => k.emails)).toEqual([['bo@vks.test']])
      expect(asked).toEqual(['https://vks.test/vks/v1/by-email/bo%40vks.test'])
      const miss = await lookupKey('nobody@vks.test', ['https://vks.test'])
      expect(miss.found).toEqual([])
      await lookupKey('nobody@vks.test', ['https://vks.test'])
      expect(asked).toHaveLength(2)
    } finally {
      globalThis.fetch = real
    }
  })
})
