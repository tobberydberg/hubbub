import * as openpgp from 'openpgp'
import type { EncryptionInfo, SignatureInfo } from '@shared/mail'
import { EMAIL, type ParsedKey, type ParseResult, type StoredKey } from './mail-secure-types'

// OpenPGP: reading keys (armored or binary, one key or a keyring), signing, encrypting, decrypting and
// checking signatures, with OpenPGP.js.
//
// Adapted from NCMail (apps/api/src/secure/pgp.ts), Copyright 2026 Martin Dahl, Apache License 2.0
// (https://github.com/martindahlswe/ncmail).

const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** A key's algorithm as people know it: "RSA 3072", "Ed25519" */
function algorithmName(k: openpgp.Key): string {
  const info = k.getAlgorithmInfo() as { algorithm: string; bits?: number; curve?: string }
  if (info.curve) {
    const c = info.curve.replace(/Legacy$/, '')
    return c.charAt(0).toUpperCase() + c.slice(1)
  }
  return /^rsa/i.test(info.algorithm) ? `RSA ${info.bits ?? ''}`.trim() : info.algorithm
}

const ARMOR = /-----BEGIN PGP (PUBLIC|PRIVATE) KEY BLOCK-----/

const emailsOf = (userIds: string[]) => [
  ...new Set(userIds.flatMap((u) => (u.match(EMAIL) ?? []).map((e) => e.toLowerCase())))
]
const nameOf = (userIds: string[]) =>
  userIds[0]
    ?.replace(/<[^>]*>/, '')
    .replace(/\(.*?\)/g, '')
    .trim() ?? ''

/** Read keys from an OpenPGP file: ASCII-armored (.asc, .pgp, .key) or binary (.gpg, .pgp, .pub), one key or a whole keyring. */
export async function parsePgp(data: Buffer, passphrase?: string): Promise<ParseResult> {
  const keys: ParsedKey[] = [],
    errors: string[] = []
  let needsPassword = false
  let list: openpgp.Key[]
  try {
    const text = data.toString('utf8')
    if (ARMOR.test(text)) {
      // an armored file can hold several blocks (a keyring export, or a public key followed by a private one)
      const blocks =
        text.match(
          /-----BEGIN PGP (?:PUBLIC|PRIVATE) KEY BLOCK-----[\s\S]*?-----END PGP (?:PUBLIC|PRIVATE) KEY BLOCK-----/g
        ) ?? []
      list = (await Promise.all(blocks.map((b) => openpgp.readKeys({ armoredKeys: b })))).flat()
    } else list = await openpgp.readKeys({ binaryKeys: data })
  } catch (e) {
    return { keys, errors: [`Not a readable OpenPGP key (${errText(e)})`] }
  }

  // a public and a private block for the same key are one key
  const byFp = new Map<string, openpgp.Key>()
  for (const k of list) {
    const fp = k.getFingerprint()
    if (!byFp.has(fp) || k.isPrivate()) byFp.set(fp, k)
  }

  for (const k of byFp.values()) {
    try {
      const userIds = k.getUserIDs()
      let privateData: string | undefined
      if (k.isPrivate()) {
        let priv = k as openpgp.PrivateKey
        if (!priv.isDecrypted()) {
          if (!passphrase) {
            needsPassword = true
            errors.push(`The key for ${userIds[0] ?? k.getFingerprint()} is protected by a passphrase`)
            continue
          }
          try {
            priv = await openpgp.decryptKey({ privateKey: priv, passphrase })
          } catch {
            needsPassword = true
            errors.push('The passphrase is not correct')
            continue
          }
        }
        privateData = priv.armor()
      }
      const pub = k.isPrivate() ? (k as openpgp.PrivateKey).toPublic() : k
      const exp = await k.getExpirationTime().catch(() => null)
      const revoked = await k.isRevoked().catch(() => false)
      if (revoked) {
        errors.push(`The key for ${userIds[0] ?? k.getFingerprint()} has been revoked`)
        continue
      }
      const canEncrypt = await k
        .getEncryptionKey()
        .then(() => true)
        .catch(() => false)
      const canSign = privateData
        ? await k
            .getSigningKey()
            .then(() => true)
            .catch(() => false)
        : true
      const algo = algorithmName(k)
      keys.push({
        kind: 'pgp',
        hasPrivate: !!privateData,
        emails: emailsOf(userIds),
        name: nameOf(userIds),
        fingerprint: k.getFingerprint().toUpperCase(),
        keyIds: [k.getKeyID().toHex(), ...k.getSubkeys().map((s) => s.getKeyID().toHex())].map((x) =>
          x.toLowerCase()
        ),
        notBefore: k.getCreationTime(),
        notAfter: exp instanceof Date ? exp : null,
        canSign,
        canEncrypt,
        publicData: pub.armor(),
        privateData,
        info: { algorithm: algo, userIds }
      })
    } catch (e) {
      errors.push(`Could not read a key (${errText(e)})`)
    }
  }
  return { keys, errors, needsPassword }
}

const readPrivate = (k: StoredKey) => openpgp.readPrivateKey({ armoredKey: k.privateData! })

/** Detached signature over exactly these bytes. */
export async function pgpSign(data: Buffer, key: StoredKey): Promise<string> {
  const sig = await openpgp.sign({
    message: await openpgp.createMessage({ binary: data }),
    signingKeys: await readPrivate(key),
    detached: true,
    format: 'armored',
    config: { preferredHashAlgorithm: openpgp.enums.hash.sha256 }
  })
  return sig as string
}

export async function pgpEncrypt(data: Buffer, recipients: StoredKey[]): Promise<string> {
  const keys = await Promise.all(recipients.map((r) => openpgp.readKey({ armoredKey: r.publicData })))
  return (await openpgp.encrypt({
    message: await openpgp.createMessage({ binary: data }),
    encryptionKeys: keys,
    format: 'armored'
  })) as string
}

export interface PgpDecrypted {
  data: Buffer
  info: EncryptionInfo
  signature?: SignatureInfo
}

/** Decrypt with whichever of your private keys the message was encrypted to. */
export async function pgpDecrypt(
  armored: string,
  mine: StoredKey[],
  known: StoredKey[],
  from: string
): Promise<PgpDecrypted | { info: EncryptionInfo }> {
  let message: Awaited<ReturnType<typeof openpgp.readMessage>>
  try {
    message = await openpgp.readMessage({ armoredMessage: armored })
  } catch (e) {
    return {
      info: { protocol: 'pgp', status: 'failed', message: `The encrypted part is damaged (${errText(e)})` }
    }
  }
  const ids = message.getEncryptionKeyIDs().map((i) => i.toHex().toLowerCase())
  const candidates = mine.filter(
    (k) => k.hasPrivate && k.privateData && k.keyIds.some((id) => ids.includes(id))
  )
  if (!candidates.length)
    return {
      info: {
        protocol: 'pgp',
        status: 'no-key',
        message: 'This message is encrypted for a key you do not have.'
      }
    }
  try {
    const verificationKeys = await Promise.all(
      known.map((k) => openpgp.readKey({ armoredKey: k.publicData }))
    )
    const r = await openpgp.decrypt({
      message,
      decryptionKeys: await Promise.all(candidates.map(readPrivate)),
      verificationKeys,
      format: 'binary'
    })
    const data = Buffer.from(r.data as Uint8Array)
    let signature: SignatureInfo | undefined
    if (r.signatures.length) signature = await judgeSignature(r.signatures, known, from)
    return {
      data,
      info: { protocol: 'pgp', status: 'decrypted', message: 'Decrypted with your key.' },
      signature
    }
  } catch (e) {
    return { info: { protocol: 'pgp', status: 'failed', message: `Could not be decrypted (${errText(e)})` } }
  }
}

/** Check a detached signature over `signed`. `known` are the public keys you have for people (and yourself). */
export async function pgpVerify(
  signed: Buffer,
  armoredSignature: string,
  known: StoredKey[],
  from: string
): Promise<SignatureInfo> {
  try {
    const signature = await openpgp.readSignature({ armoredSignature })
    const verificationKeys = await Promise.all(
      known.map((k) => openpgp.readKey({ armoredKey: k.publicData }))
    )
    const r = await openpgp.verify({
      message: await openpgp.createMessage({ binary: signed }),
      signature,
      verificationKeys
    })
    return await judgeSignature(r.signatures, known, from)
  } catch (e) {
    return { protocol: 'pgp', status: 'invalid', message: `The signature could not be read (${errText(e)})` }
  }
}

async function judgeSignature(
  sigs: Awaited<ReturnType<typeof openpgp.verify>>['signatures'],
  known: StoredKey[],
  from: string
): Promise<SignatureInfo> {
  const s = sigs[0]
  if (!s) return { protocol: 'pgp', status: 'invalid', message: 'The signature is empty.' }
  const keyId = s.keyID.toHex().toLowerCase()
  const key = known.find((k) => k.keyIds.includes(keyId))
  try {
    await s.verified
  } catch (e) {
    if (!key)
      return {
        protocol: 'pgp',
        status: 'unknown-key',
        message: `Signed with a key you do not have (${keyId.toUpperCase()}), so it cannot be checked. Import the sender's public key to check it.`
      }
    const expired = /expired/i.test(errText(e))
    return {
      protocol: 'pgp',
      status: expired ? 'expired' : 'invalid',
      message: expired
        ? 'The signature is correct, but the key had expired.'
        : `The signature does not match the message (${errText(e)}). It may have been altered.`,
      signer: signerOf(key)
    }
  }
  if (!key) return { protocol: 'pgp', status: 'unknown-key', message: 'Signed with a key you do not have.' }
  const signer = signerOf(key)
  if (!key.emails.includes(from.toLowerCase())) {
    return {
      protocol: 'pgp',
      status: 'mismatch',
      signer,
      message: `The signature is correct, but the key belongs to ${key.emails.join(', ') || 'someone else'}, not the sender (${from}).`
    }
  }
  return {
    protocol: 'pgp',
    status: 'valid',
    signer,
    message: 'The signature is correct and the key is in your key list.'
  }
}

const signerOf = (k: StoredKey) => ({
  name: k.name,
  email: k.emails[0] ?? '',
  fingerprint: k.fingerprint,
  emails: k.emails
})
