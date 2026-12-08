// A stand-in for api.push.apple.com: an HTTP/2 server (cleartext, prior knowledge) that checks requests
// the way Apple documents them and records what it got.
//
// It checks: POST /3/device/<hex token>, a bearer ES256 provider token signed by the expected key with
// the right kid/iss, the apns-* headers, and a JSON payload of at most 4 KB (5 KB for VoIP).
// Answers: 200 with an apns-id; 410 Unregistered for tokens starting with "dead"; 400 BadDeviceToken for
// tokens starting with "bad"; 429 TooManyRequests for tokens starting with "5103"; 403 for a bad provider token.

import http2 from 'node:http2'
import { randomUUID, verify } from 'node:crypto'
import type { KeyObject } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { decodeJwt } from '../../src/providers/jwt.ts'

export interface ApnsMockRequest {
  token: string
  headers: Record<string, string>
  payload: Record<string, unknown>
  status: number
  reason?: string
}

export interface ApnsMock {
  url: string
  requests: ApnsMockRequest[]
  /** Makes the next N requests answer 403 ExpiredProviderToken */
  expireTokens(n: number): void
  /** The most requests that were open on the mock at the same time */
  peakStreams(): number
  close(): Promise<void>
}

export async function startApnsMock(opts: {
  publicKey: KeyObject
  keyId: string
  teamId: string
  topic: string
  port?: number
  host?: string
  /** The SETTINGS limit on streams at once, as APNs announces it (unlimited when left out) */
  maxConcurrentStreams?: number
}): Promise<ApnsMock> {
  const requests: ApnsMockRequest[] = []
  let expire = 0
  const server = http2.createServer(
    opts.maxConcurrentStreams ? { settings: { maxConcurrentStreams: opts.maxConcurrentStreams } } : {}
  )
  let open = 0
  let peak = 0
  server.on('stream', (stream, headers) => {
    open++
    peak = Math.max(peak, open)
    stream.on('close', () => open--)
    const chunks: Buffer[] = []
    stream.on('data', (c: Buffer) => chunks.push(c))
    stream.on('end', () => {
      const body = Buffer.concat(chunks)
      const path = String(headers[':path'] ?? '')
      const token = path.startsWith('/3/device/') ? path.slice('/3/device/'.length) : ''
      const h: Record<string, string> = {}
      for (const [k, v] of Object.entries(headers)) if (!k.startsWith(':')) h[k] = String(v)

      const answer = (status: number, reason?: string) => {
        let payload: Record<string, unknown> = {}
        try {
          payload = JSON.parse(body.toString('utf8')) as Record<string, unknown>
        } catch {
          payload = {}
        }
        requests.push({ token, headers: h, payload, status, reason })
        stream.respond({ ':status': status, 'apns-id': randomUUID(), 'content-type': 'application/json' })
        stream.end(reason ? JSON.stringify({ reason }) : undefined)
      }

      if (headers[':method'] !== 'POST') return answer(405, 'MethodNotAllowed')
      if (!/^[0-9a-f]{64,200}$/i.test(token)) return answer(404, 'BadPath')
      const auth = h['authorization'] ?? ''
      if (!auth.startsWith('bearer ')) return answer(403, 'MissingProviderToken')
      try {
        const jwt = decodeJwt(auth.slice('bearer '.length))
        const ok =
          jwt.header.alg === 'ES256' &&
          jwt.header.kid === opts.keyId &&
          jwt.claims.iss === opts.teamId &&
          typeof jwt.claims.iat === 'number' &&
          verify(
            'sha256',
            Buffer.from(jwt.input),
            { key: opts.publicKey, dsaEncoding: 'ieee-p1363' },
            jwt.signature
          )
        if (!ok) return answer(403, 'InvalidProviderToken')
      } catch {
        return answer(403, 'InvalidProviderToken')
      }
      if (expire > 0) {
        expire--
        return answer(403, 'ExpiredProviderToken')
      }
      const pushType = h['apns-push-type']
      const topic = h['apns-topic']
      if (!['alert', 'background', 'voip'].includes(pushType ?? '')) return answer(400, 'InvalidPushType')
      if (pushType === 'voip' ? topic !== `${opts.topic}.voip` : topic !== opts.topic) {
        return answer(400, 'DeviceTokenNotForTopic')
      }
      if (pushType === 'background' && h['apns-priority'] !== '5') return answer(400, 'BadPriority')
      if (!['5', '10'].includes(h['apns-priority'] ?? '')) return answer(400, 'BadPriority')
      if (!/^\d+$/.test(h['apns-expiration'] ?? '')) return answer(400, 'BadExpirationDate')
      if (body.length > (pushType === 'voip' ? 5120 : 4096)) return answer(413, 'PayloadTooLarge')
      try {
        JSON.parse(body.toString('utf8'))
      } catch {
        return answer(400, 'PayloadEmpty')
      }
      if (token.startsWith('dead')) return answer(410, 'Unregistered')
      if (token.startsWith('bad')) return answer(400, 'BadDeviceToken')
      if (token.startsWith('5103')) return answer(429, 'TooManyRequests')
      answer(200)
    })
  })
  await new Promise<void>((resolve) => server.listen(opts.port ?? 0, opts.host ?? '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://${opts.host ?? '127.0.0.1'}:${port}`,
    requests,
    expireTokens: (n) => {
      expire = n
    },
    peakStreams: () => peak,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve())
        // Sessions the relay keeps open would hold the server
        setTimeout(resolve, 200).unref()
      })
  }
}
