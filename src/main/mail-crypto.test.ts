import { describe, expect, it } from 'vitest'
import forge from 'node-forge'
import * as openpgp from 'openpgp'
import { parsePgp, pgpDecrypt, pgpEncrypt, pgpSign, pgpVerify } from './mail-pgp'
import {
  assemblePgpEncrypted,
  assembleSigned,
  entityOf,
  secureKindOf,
  splitMultipart,
  trimTrailingCrlf
} from './mail-secure-mime'
import type { ParsedKey, StoredKey } from './mail-secure-types'
import { parseSmime, readSigned, smimeDecrypt, smimeEncrypt, smimeSign } from './mail-smime'

const stored = (k: ParsedKey, id = k.fingerprint): StoredKey => ({ id, ...k })

async function pgpKey(email: string, passphrase?: string): Promise<string> {
  const { privateKey } = await openpgp.generateKey({
    type: 'ecc',
    curve: 'curve25519Legacy',
    userIDs: [{ name: 'Test', email }],
    ...(passphrase ? { passphrase } : {}),
    format: 'armored'
  })
  return privateKey
}

/** A self-signed RSA certificate for an address, as PEM, with its key */
function smimeCert(email: string): { cert: string; key: string } {
  const keys = forge.pki.rsa.generateKeyPair({ bits: 1024, e: 0x10001 })
  const cert = forge.pki.createCertificate()
  cert.publicKey = keys.publicKey
  cert.serialNumber = '01'
  cert.validity.notBefore = new Date(Date.now() - 86_400_000)
  cert.validity.notAfter = new Date(Date.now() + 86_400_000 * 30)
  const attrs = [
    { name: 'commonName', value: 'Test' },
    { name: 'emailAddress', value: email }
  ]
  cert.setSubject(attrs)
  cert.setIssuer(attrs)
  cert.setExtensions([
    { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
    { name: 'extKeyUsage', emailProtection: true },
    { name: 'subjectAltName', altNames: [{ type: 1, value: email }] }
  ])
  cert.sign(keys.privateKey, forge.md.sha256.create())
  return { cert: forge.pki.certificateToPem(cert), key: forge.pki.privateKeyToPem(keys.privateKey) }
}

const message = Buffer.from(
  'From: a@x.test\r\nTo: b@x.test\r\nSubject: Hi\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nHello there\r\n'
)

describe('OpenPGP', () => {
  it('asks for the passphrase, then keeps the key unlocked', async () => {
    const armored = await pgpKey('a@x.test', 'secret')
    const locked = await parsePgp(Buffer.from(armored))
    expect(locked.needsPassword).toBe(true)
    const r = await parsePgp(Buffer.from(armored), 'secret')
    expect(r.keys[0]).toMatchObject({ kind: 'pgp', hasPrivate: true, emails: ['a@x.test'], canSign: true })
  })

  it('signs, encrypts, decrypts and checks the signature', async () => {
    const a = stored((await parsePgp(Buffer.from(await pgpKey('a@x.test')))).keys[0])
    const b = stored((await parsePgp(Buffer.from(await pgpKey('b@x.test')))).keys[0])
    const { outer, entity } = entityOf(message)
    const signed = assembleSigned(outer, entity, {
      protocol: 'application/pgp-signature',
      micalg: 'pgp-sha256',
      sigType: 'application/pgp-signature',
      sigName: 'signature.asc',
      signature: Buffer.from(await pgpSign(trimTrailingCrlf(entity), a)),
      sigEncoding: '7bit'
    })
    const ct = signed.toString('latin1').match(/^Content-Type: (.*)$/m)?.[1]
    expect(secureKindOf(ct)).toBe('pgp-signed')
    const boundary = /boundary="([^"]+)"/.exec(ct ?? '')?.[1] ?? ''
    const parts = splitMultipart(
      entityOf(signed).entity.subarray(entityOf(signed).entity.indexOf('\r\n\r\n') + 4),
      boundary
    )
    const sigText = parts[1]
      .toString('latin1')
      .split(/\r\n\r\n/)
      .slice(1)
      .join('\r\n\r\n')
    const publicA = { ...a, privateData: undefined }
    expect((await pgpVerify(parts[0], sigText, [publicA], 'a@x.test')).status).toBe('valid')
    expect((await pgpVerify(parts[0], sigText, [publicA], 'someone@else.test')).status).toBe('mismatch')
    expect((await pgpVerify(Buffer.from('changed'), sigText, [publicA], 'a@x.test')).status).toBe('invalid')

    const armored = await pgpEncrypt(entity, [{ ...b, privateData: undefined }])
    expect(
      secureKindOf(
        assemblePgpEncrypted(outer, armored)
          .toString('latin1')
          .match(/^Content-Type: (.*)$/m)?.[1]
      )
    ).toBe('pgp-encrypted')
    const opened = await pgpDecrypt(armored, [b], [publicA], 'a@x.test')
    expect('data' in opened && opened.data.toString()).toContain('Hello there')
    expect((await pgpDecrypt(armored, [a], [], 'a@x.test')).info.status).toBe('no-key')
  }, 20_000)
})

describe('S/MIME', () => {
  it('reads a certificate with its separate key, signs, checks, encrypts and decrypts', () => {
    const a = smimeCert('a@x.test')
    const r = parseSmime([
      { name: 'a.crt', data: Buffer.from(a.cert) },
      { name: 'a.key', data: Buffer.from(a.key) }
    ])
    expect(r.errors).toEqual([])
    const key = stored(r.keys[0])
    expect(key).toMatchObject({
      kind: 'smime',
      hasPrivate: true,
      emails: ['a@x.test'],
      canSign: true,
      canEncrypt: true
    })

    const sig = smimeSign(message, key)
    const check = readSigned(sig).verify(message, [], 'a@x.test')
    // Self-signed, and not kept: correct but not vouched for
    expect(check.status).toBe('untrusted')
    expect(readSigned(sig).verify(message, [{ ...key, privateData: undefined }], 'a@x.test').status).toBe(
      'valid'
    )
    expect(readSigned(sig).verify(Buffer.from('changed'), [], 'a@x.test').status).toBe('invalid')

    const der = smimeEncrypt(message, [key])
    expect(smimeDecrypt(der, [key])?.toString()).toContain('Hello there')
  }, 20_000)

  it('asks for the password of a PKCS#12 file', () => {
    const a = smimeCert('a@x.test')
    const p12 = forge.pkcs12.toPkcs12Asn1(
      forge.pki.privateKeyFromPem(a.key),
      [forge.pki.certificateFromPem(a.cert)],
      'pw',
      {
        algorithm: '3des'
      }
    )
    const data = Buffer.from(forge.asn1.toDer(p12).getBytes(), 'latin1')
    expect(parseSmime([{ name: 'a.p12', data }]).needsPassword).toBe(true)
    const r = parseSmime([{ name: 'a.p12', data }], 'pw')
    expect(r.keys[0]?.hasPrivate).toBe(true)
  }, 20_000)
})
