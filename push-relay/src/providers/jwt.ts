// Compact JWS signing for the two provider credentials:
//   APNs: ES256 with the .p8 key from the Apple Developer account (provider authentication tokens)
//   FCM:  RS256 with the service account's private key (OAuth 2.0 JWT bearer grant)

import { sign } from 'node:crypto'
import type { KeyObject } from 'node:crypto'

const b64url = (data: Buffer | string): string => Buffer.from(data).toString('base64url')

export function signJwt(
  header: Record<string, unknown>,
  claims: Record<string, unknown>,
  key: KeyObject,
  alg: 'ES256' | 'RS256'
): string {
  const input = `${b64url(JSON.stringify({ ...header, alg }))}.${b64url(JSON.stringify(claims))}`
  const signature =
    alg === 'ES256'
      ? sign('sha256', Buffer.from(input), { key, dsaEncoding: 'ieee-p1363' })
      : sign('sha256', Buffer.from(input), key)
  return `${input}.${b64url(signature)}`
}

/** Splits a JWT without checking it (used by the mocks and tests). */
export function decodeJwt(jwt: string): {
  header: Record<string, unknown>
  claims: Record<string, unknown>
  input: string
  signature: Buffer
} {
  const [h, c, s] = jwt.split('.')
  if (!h || !c || s === undefined) throw new Error('not a JWT')
  return {
    header: JSON.parse(Buffer.from(h, 'base64url').toString('utf8')) as Record<string, unknown>,
    claims: JSON.parse(Buffer.from(c, 'base64url').toString('utf8')) as Record<string, unknown>,
    input: `${h}.${c}`,
    signature: Buffer.from(s, 'base64url')
  }
}
