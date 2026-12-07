// The push token a phone registers with the relay. Nextcloud never sees it, only its SHA-512, so the
// relay is free to choose its format. Hubbub's apps send a typed token that says where it goes:
//
//   apns:<production|sandbox>:<deviceTokenHex>[:<voipTokenHex>]   iPhone (VoIP = PushKit token for calls)
//   fcm:<registrationToken>                                       Android
//
// Tokens in the format of Nextcloud's own Talk apps are understood too, so their open-source builds can
// be pointed at this relay: "<apnsHex>" or "<apnsHex> <pushKitHex>" (iOS), or a bare FCM token.

export type ApnsEnvironment = 'production' | 'sandbox'

export type PushTarget =
  | { platform: 'apns'; environment: ApnsEnvironment; token: string; voipToken?: string }
  | { platform: 'fcm'; token: string }

export const MAX_PUSH_TOKEN_LENGTH = 4096

// APNs device tokens are 32 bytes today; Apple says not to rely on the length, so allow up to 100 bytes
const APNS_HEX = /^[0-9a-fA-F]{64,200}$/
const FCM_TOKEN = /^[A-Za-z0-9_\-:.]{32,2048}$/

function apnsHex(value: string | undefined): string | null {
  if (value === undefined || !APNS_HEX.test(value) || value.length % 2 !== 0) return null
  return value.toLowerCase()
}

export interface ParseOptions {
  /** Accept the Talk apps' untyped tokens; APNs ones then go to this environment. */
  legacy: false | ApnsEnvironment
}

export function parsePushToken(raw: string, options: ParseOptions): PushTarget | null {
  if (raw.length === 0 || raw.length > MAX_PUSH_TOKEN_LENGTH) return null

  if (raw.startsWith('apns:')) {
    const parts = raw.split(':')
    if (parts.length < 3 || parts.length > 4) return null
    const environment = parts[1]
    if (environment !== 'production' && environment !== 'sandbox') return null
    const token = apnsHex(parts[2])
    if (!token) return null
    if (parts.length === 3) return { platform: 'apns', environment, token }
    const voipToken = apnsHex(parts[3])
    return voipToken ? { platform: 'apns', environment, token, voipToken } : null
  }

  if (raw.startsWith('fcm:')) {
    const token = raw.slice(4)
    return FCM_TOKEN.test(token) ? { platform: 'fcm', token } : null
  }

  if (!options.legacy) return null
  const pieces = raw.split(' ')
  if (pieces.length === 2) {
    const token = apnsHex(pieces[0])
    const voipToken = apnsHex(pieces[1])
    return token && voipToken ? { platform: 'apns', environment: options.legacy, token, voipToken } : null
  }
  const token = apnsHex(raw)
  if (token) return { platform: 'apns', environment: options.legacy, token }
  return FCM_TOKEN.test(raw) ? { platform: 'fcm', token: raw } : null
}
