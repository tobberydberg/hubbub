// The signature checks a push proxy can make. The relay holds no key of its own here: it checks what the
// Nextcloud server signed with the user's key (RSA, PKCS#1 v1.5, SHA-512) against the public key the
// phone handed over when it registered. It can't read the notifications: they are encrypted to the
// phone's own key.

import { constants, createHash, createPublicKey, publicDecrypt, timingSafeEqual, verify } from 'node:crypto'
import type { KeyObject } from 'node:crypto'

/** DER prefix of a PKCS#1 v1.5 DigestInfo for SHA-512 (RFC 8017, section 9.2, note 1). */
const SHA512_DIGEST_INFO = Buffer.from('3051300d060960864801650304020305000440', 'hex')

export const sha512Hex = (value: string): string => createHash('sha512').update(value, 'utf8').digest('hex')

/** Keeps parsed public keys, so a busy device doesn't cost a PEM parse per push. */
class KeyCache {
  private readonly map = new Map<string, KeyObject>()
  private readonly max: number
  constructor(max = 10_000) {
    this.max = max
  }
  get(pem: string): KeyObject {
    const hit = this.map.get(pem)
    if (hit) {
      this.map.delete(pem)
      this.map.set(pem, hit)
      return hit
    }
    const key = createPublicKey({ key: pem, format: 'pem' })
    this.map.set(pem, key)
    if (this.map.size > this.max) this.map.delete(this.map.keys().next().value as string)
    return key
  }
}

const keys = new KeyCache()

/**
 * Parses a user public key as the Nextcloud server hands it out (an RSA SubjectPublicKeyInfo in PEM).
 * Returns null for anything else, including RSA keys shorter than 2048 or longer than 4096 bits.
 */
export function parseUserPublicKey(pem: string): KeyObject | null {
  if (!pem.startsWith('-----BEGIN PUBLIC KEY-----') || !pem.trimEnd().endsWith('-----END PUBLIC KEY-----')) {
    return null
  }
  try {
    const key = keys.get(pem)
    if (key.asymmetricKeyType !== 'rsa') return null
    const bits = key.asymmetricKeyDetails?.modulusLength ?? 0
    return bits >= 2048 && bits <= 4096 ? key : null
  } catch {
    return null
  }
}

/** A stable short fingerprint of a public key (SHA-256 over its DER form). */
export function keyFingerprint(key: KeyObject): string {
  return createHash('sha256')
    .update(key.export({ type: 'spki', format: 'der' }))
    .digest('hex')
    .slice(0, 32)
}

/**
 * Checks the signature the server made when the phone registered (PushController::registerDevice):
 * `openssl_sign(json_encode([cloudId, tokenId]), SHA512)`, while the device identifier the phone gets is
 * `base64(sha512(json_encode([cloudId, tokenId])))`. So the signature is over a message whose SHA-512
 * digest *is* the device identifier, and it can be checked from the digest alone, without the cloud ID.
 */
export function verifyDeviceIdentifier(
  deviceIdentifier: string,
  signatureB64: string,
  key: KeyObject
): boolean {
  const digest = Buffer.from(deviceIdentifier, 'base64')
  if (digest.length !== 64) return false
  const signature = Buffer.from(signatureB64, 'base64')
  const size = (key.asymmetricKeyDetails?.modulusLength ?? 0) / 8
  if (signature.length !== size) return false
  let recovered: Buffer
  try {
    recovered = publicDecrypt({ key, padding: constants.RSA_PKCS1_PADDING }, signature)
  } catch {
    return false
  }
  const expected = Buffer.concat([SHA512_DIGEST_INFO, digest])
  return recovered.length === expected.length && timingSafeEqual(recovered, expected)
}

/**
 * Checks the signature on a notification: the server signs the *encrypted* subject with the user's
 * private key (`openssl_sign($encryptedSubject, $sig, $userPrivateKey, OPENSSL_ALGO_SHA512)`).
 */
export function verifyNotification(subject: Buffer, signature: Buffer, key: KeyObject): boolean {
  try {
    return verify('sha512', subject, { key, padding: constants.RSA_PKCS1_PADDING }, signature)
  } catch {
    return false
  }
}
