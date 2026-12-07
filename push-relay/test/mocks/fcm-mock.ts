// A stand-in for Google's OAuth token endpoint and the FCM HTTP v1 API.
//
// POST /token checks the JWT bearer assertion (RS256, signed by the service account's key, with the FCM
// scope and this endpoint as audience) and hands out an access token. POST
// /v1/projects/<id>/messages:send checks the access token and the message, and answers like FCM:
// 404 UNREGISTERED for tokens starting with "fcm-gone", 400 INVALID_ARGUMENT (registration token) for
// "fcm-invalid", 429 QUOTA_EXCEEDED for "fcm-busy", otherwise 200 with a message name.

import http from 'node:http'
import { generateKeyPairSync, randomBytes, verify } from 'node:crypto'
import type { KeyObject } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { decodeJwt } from '../../src/providers/jwt.ts'
import { FCM_SCOPE } from '../../src/providers/fcm.ts'

export interface FcmMockMessage {
  message: { token: string; data: Record<string, string>; android: { priority: string; ttl: string } }
}

export interface FcmMock {
  url: string
  tokenUrl: string
  projectId: string
  serviceAccountJson: string
  messages: FcmMockMessage[]
  tokensIssued: number
  /** Makes access tokens issued so far invalid (the next send gets 401) */
  revokeAccessTokens(): void
  close(): Promise<void>
}

export function makeServiceAccount(
  projectId: string,
  tokenUri: string
): { json: string; publicKey: KeyObject } {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const json = JSON.stringify({
    type: 'service_account',
    project_id: projectId,
    private_key_id: randomBytes(20).toString('hex'),
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    client_email: `relay@${projectId}.iam.gserviceaccount.com`,
    client_id: '1',
    token_uri: tokenUri
  })
  return { json, publicKey }
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
  })
}

function json(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

function fcmError(
  res: http.ServerResponse,
  status: number,
  statusText: string,
  code: string,
  message: string
) {
  json(res, status, {
    error: {
      code: status,
      message,
      status: statusText,
      details: [{ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode: code }]
    }
  })
}

export async function startFcmMock(
  opts: { projectId?: string; port?: number; host?: string } = {}
): Promise<FcmMock> {
  const projectId = opts.projectId ?? 'hubbub-test'
  const host = opts.host ?? '127.0.0.1'
  const messages: FcmMockMessage[] = []
  const valid = new Set<string>()
  let tokensIssued = 0
  let publicKey: KeyObject | null = null
  let tokenUrl = ''
  let clientEmail = ''

  const server = http.createServer(async (req, res) => {
    const body = await readBody(req)
    if (req.method === 'POST' && req.url === '/token') {
      const form = new URLSearchParams(body)
      if (form.get('grant_type') !== 'urn:ietf:params:oauth:grant-type:jwt-bearer') {
        return json(res, 400, { error: 'unsupported_grant_type' })
      }
      try {
        const jwt = decodeJwt(form.get('assertion') ?? '')
        const now = Math.floor(Date.now() / 1000)
        const c = jwt.claims
        const ok =
          jwt.header.alg === 'RS256' &&
          c.iss === clientEmail &&
          c.scope === FCM_SCOPE &&
          // Google wants the token_uri; a relay in a container reaches the mock under another host name
          (c.aud === tokenUrl || c.aud === `http://${req.headers.host}/token`) &&
          typeof c.iat === 'number' &&
          typeof c.exp === 'number' &&
          c.exp > now &&
          c.exp - c.iat <= 3600 &&
          verify('sha256', Buffer.from(jwt.input), publicKey!, jwt.signature)
        if (!ok) return json(res, 400, { error: 'invalid_grant' })
      } catch {
        return json(res, 400, { error: 'invalid_grant' })
      }
      const token = 'ya29.mock-' + randomBytes(16).toString('hex')
      valid.add(token)
      tokensIssued++
      return json(res, 200, { access_token: token, expires_in: 3599, token_type: 'Bearer' })
    }
    const m = /^\/v1\/projects\/([^/]+)\/messages:send$/.exec(req.url ?? '')
    if (req.method === 'POST' && m) {
      const auth = req.headers.authorization ?? ''
      if (!valid.has(auth.replace(/^Bearer /, ''))) {
        return json(res, 401, {
          error: {
            code: 401,
            message: 'Request had invalid authentication credentials.',
            status: 'UNAUTHENTICATED'
          }
        })
      }
      if (m[1] !== projectId)
        return fcmError(res, 403, 'PERMISSION_DENIED', 'SENDER_ID_MISMATCH', 'wrong project')
      let msg: FcmMockMessage
      try {
        msg = JSON.parse(body) as FcmMockMessage
      } catch {
        return fcmError(res, 400, 'INVALID_ARGUMENT', 'INVALID_ARGUMENT', 'Invalid JSON payload received.')
      }
      const t = msg.message?.token
      if (
        typeof t !== 'string' ||
        !msg.message.data ||
        !['high', 'normal'].includes(msg.message.android?.priority)
      ) {
        return fcmError(res, 400, 'INVALID_ARGUMENT', 'INVALID_ARGUMENT', 'Invalid message')
      }
      if (!/^\d+s$/.test(msg.message.android.ttl)) {
        return fcmError(
          res,
          400,
          'INVALID_ARGUMENT',
          'INVALID_ARGUMENT',
          'Invalid value at message.android.ttl'
        )
      }
      messages.push(msg)
      if (t.startsWith('fcm-gone'))
        return fcmError(res, 404, 'NOT_FOUND', 'UNREGISTERED', 'Requested entity was not found.')
      if (t.startsWith('fcm-invalid')) {
        return fcmError(
          res,
          400,
          'INVALID_ARGUMENT',
          'INVALID_ARGUMENT',
          'The registration token is not a valid FCM registration token'
        )
      }
      if (t.startsWith('fcm-busy'))
        return fcmError(res, 429, 'RESOURCE_EXHAUSTED', 'QUOTA_EXCEEDED', 'Quota exceeded.')
      return json(res, 200, { name: `projects/${projectId}/messages/${randomBytes(8).toString('hex')}` })
    }
    json(res, 404, { error: 'not found' })
  })
  await new Promise<void>((resolve) => server.listen(opts.port ?? 0, host, resolve))
  const url = `http://${host}:${(server.address() as AddressInfo).port}`
  tokenUrl = `${url}/token`
  const sa = makeServiceAccount(projectId, tokenUrl)
  publicKey = sa.publicKey
  clientEmail = (JSON.parse(sa.json) as { client_email: string }).client_email
  return {
    url,
    tokenUrl,
    projectId,
    serviceAccountJson: sa.json,
    messages,
    get tokensIssued() {
      return tokensIssued
    },
    revokeAccessTokens: () => valid.clear(),
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      })
  }
}
