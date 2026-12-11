import { createPrivateKey, randomUUID } from 'node:crypto'
import * as openpgp from 'openpgp'
import type { KeyImportResult, MailKeyView, MailProtocol, SecurityStatus } from '@shared/mail'
import { getCredentials } from './accounts'
import { saveToDownloads } from './downloads'
import { accountSession, authHeaders, buildUrl } from './http'
import { parsePgp } from './mail-pgp'
import { addrOf, usable, type ParsedKey, type StoredKey } from './mail-secure-types'
import { parseSmime } from './mail-smime'
import {
  decryptSecret,
  encryptSecret,
  mayKeepPrivateKey,
  readJson,
  secretProtection,
  writeJson,
  type SecretKeeper
} from './storage'
import { mt } from './i18n'

// Your OpenPGP keys and S/MIME certificates, and other people's, kept on this computer. The private part of
// a key is read once, with its passphrase when it has one, and kept unlocked but encrypted with the system's
// keychain (as the app passwords are); it never goes to the window. Your own keys must be for one of your
// sender addresses; other people's public keys can be for anyone. A certificate or key taken from a message
// (a signer's certificate, an Autocrypt key) counts only for the address it came with, and never outranks
// one you imported.

const FILE = 'mail-keys.json'

type Secret = { value: string; encrypted: boolean }

interface Record_ {
  id: string
  kind: MailProtocol
  hasPrivate: boolean
  emails: string[]
  name: string
  fingerprint: string
  keyIds: string[]
  /** ms */
  notBefore: number | null
  notAfter: number | null
  canSign: boolean
  canEncrypt: boolean
  publicData: string
  private?: Secret
  info: ParsedKey['info']
  fromMessage: boolean
  createdAt: number
  /** The private part is kept protected by its passphrase, asked for when it's used */
  protected?: boolean
}

/** Passphrase-protected private keys unlocked since Hubbub started, by key id (never written anywhere) */
const unlocked = new Map<string, string>()

const load = (): Record_[] => readJson<Record_[]>(FILE, [])
const save = (list: Record_[]): void => writeJson(FILE, list)

/** The private parts, read at startup */
export const mailKeySecrets: SecretKeeper = {
  secrets: () => load().flatMap((r) => (r.private?.encrypted ? [r.private.value] : [])),
  replace(old, fresh) {
    const list = load()
    const found = list.filter((r) => r.private?.encrypted && r.private.value === old)
    if (!found.length) return
    for (const r of found) r.private = { value: fresh, encrypted: true }
    save(list)
  }
}

const toKey = (r: Record_, withPrivate = false): StoredKey => ({
  id: r.id,
  kind: r.kind,
  hasPrivate: r.hasPrivate,
  emails: r.emails,
  name: r.name,
  fingerprint: r.fingerprint,
  keyIds: r.keyIds,
  notBefore: r.notBefore === null ? null : new Date(r.notBefore),
  notAfter: r.notAfter === null ? null : new Date(r.notAfter),
  canSign: r.canSign,
  canEncrypt: r.canEncrypt,
  publicData: r.publicData,
  ...(withPrivate && r.private
    ? r.protected
      ? unlocked.has(r.id)
        ? { privateData: unlocked.get(r.id) }
        : { locked: true }
      : { privateData: decryptSecret(r.private.value, r.private.encrypted) }
    : {})
})

/**
 * Keeps a key: the same key again is merged (its private part kept, addresses as said). A private part
 * comes encrypted already (`private`), so nothing changes the list between reading and writing it.
 */
function saveKey(
  k: ParsedKey,
  opts: { fromMessage?: boolean; protected?: boolean; private?: Secret } = {}
): Record_ {
  const list = load()
  const at = list.findIndex((r) => r.kind === k.kind && r.fingerprint === k.fingerprint)
  const before = at >= 0 ? list[at] : undefined
  const fromMessage = !!opts.fromMessage
  const record: Record_ = {
    id: before?.id ?? randomUUID(),
    kind: k.kind,
    hasPrivate: !!before?.hasPrivate || k.hasPrivate,
    emails: before && fromMessage ? [...new Set([...before.emails, ...k.emails])] : k.emails,
    name: k.name,
    fingerprint: k.fingerprint,
    keyIds: k.keyIds,
    notBefore: k.notBefore ? k.notBefore.getTime() : null,
    notAfter: k.notAfter ? k.notAfter.getTime() : null,
    canSign: k.canSign,
    canEncrypt: k.canEncrypt,
    publicData: k.publicData,
    ...(opts.private ? { private: opts.private } : before?.private ? { private: before.private } : {}),
    info: k.info,
    fromMessage: before ? before.fromMessage && fromMessage : fromMessage,
    createdAt: before?.createdAt ?? Date.now(),
    ...((opts.private ? opts.protected : before?.protected) ? { protected: true } : {})
  }
  if (at >= 0) list[at] = record
  else list.push(record)
  save(list)
  return record
}

/** OpenPGP packets start with a byte whose top bit is set; DER (certificates, PKCS#7/12) starts with 0x30 */
function looksPgp(data: Buffer): boolean {
  const head = data.subarray(0, 4096).toString('latin1')
  if (/-----BEGIN PGP /.test(head)) return true
  if (/-----BEGIN /.test(head)) return false
  return data.length > 0 && data[0] !== 0x30 && (data[0] & 0x80) !== 0
}

const MAX_FILES = 50
const MAX_SIZE = 10 * 1024 * 1024

/**
 * Reads keys and certificates from any mix of files, told apart by their content (not their names). A file
 * protected by a password asks for it (`needsPassword`), and is read again with it.
 */
export async function importKeys(
  files: { name: string; data: Uint8Array }[],
  password: string | undefined,
  mine: string[],
  keepPassphrase = false
): Promise<KeyImportResult> {
  const list = (Array.isArray(files) ? files : [])
    .slice(0, MAX_FILES)
    .filter((f) => f && typeof f.name === 'string' && f.data && f.data.length <= MAX_SIZE)
    .map((f) => ({ name: f.name, data: Buffer.from(f.data) }))
  const own = new Set(mine.map((e) => e.toLowerCase()))
  const parsed: ParsedKey[] = []
  const errors: string[] = []
  let needsPassword = false
  for (const f of list.filter((f) => looksPgp(f.data))) {
    const r = await parsePgp(f.data, password || undefined)
    parsed.push(...r.keys)
    errors.push(...r.errors.map((e) => `${f.name}: ${e}`))
    needsPassword ||= !!r.needsPassword
  }
  const smime = list.filter((f) => !looksPgp(f.data))
  if (smime.length) {
    const r = parseSmime(smime, password || undefined)
    parsed.push(...r.keys)
    errors.push(...r.errors)
    needsPassword ||= !!r.needsPassword
  }
  const imported: KeyImportResult['imported'] = []
  for (const k of parsed) {
    // Your own key must be for one of your sender addresses; other people's keys are always fine
    if (k.hasPrivate && !k.emails.some((e) => own.has(e))) {
      errors.push(
        `The ${k.kind === 'pgp' ? 'key' : 'certificate'} for ${k.emails.join(', ') || k.name} has a private part, but it isn’t for any of your sender addresses (${[...own].join(', ') || 'none'}). Add that address as a sender address first, or import only its public part.`
      )
      continue
    }
    // Without a system keychain a private key is only kept locked with its passphrase
    if (
      k.hasPrivate &&
      k.privateData &&
      !mayKeepPrivateKey(secretProtection(), !!(keepPassphrase && password))
    ) {
      errors.push(
        mt(k.kind === 'pgp' ? 'polish2.keys.notAddedKey' : 'polish2.keys.notAddedCert', {
          noKeychain: mt('polish2.keys.noKeychain'),
          who: k.emails.join(', ') || k.name
        })
      )
      continue
    }
    // Kept protected by the passphrase it came with, when asked to (and it has one)
    if (k.hasPrivate && k.privateData && keepPassphrase && password) {
      const plain = k.privateData
      const locked = await encryptSecret(await lock(k.kind, plain, password))
      const r = saveKey(k, { protected: true, private: locked })
      unlocked.set(r.id, plain)
    } else saveKey(k, k.privateData ? { private: await encryptSecret(k.privateData) } : {})
    imported.push({
      kind: k.kind,
      name: k.name,
      emails: k.emails,
      fingerprint: k.fingerprint,
      hasPrivate: k.hasPrivate
    })
  }
  return { imported, errors: [...new Set(errors)], needsPassword }
}

export function listKeys(): MailKeyView[] {
  const now = new Date()
  return load()
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((r) => {
      const k = toKey(r)
      return {
        id: r.id,
        kind: r.kind,
        hasPrivate: r.hasPrivate,
        name: r.name,
        emails: r.emails,
        fingerprint: r.fingerprint,
        notBefore: r.notBefore,
        notAfter: r.notAfter,
        canSign: r.canSign,
        canEncrypt: r.canEncrypt,
        status: usable(k, now)
          ? 'valid'
          : r.notAfter && r.notAfter < now.getTime()
            ? 'expired'
            : 'not-yet-valid',
        fromMessage: r.fromMessage,
        ...(r.protected ? { protected: true, unlocked: unlocked.has(r.id) } : {}),
        ...(r.info.found ? { found: true } : {}),
        ...(r.info.issuer ? { issuer: r.info.issuer } : {}),
        ...(r.info.algorithm ? { algorithm: r.info.algorithm } : {}),
        limitations: r.info.limitations ?? []
      }
    })
}

export function removeKey(id: string): void {
  unlocked.delete(id)
  save(load().filter((r) => r.id !== id))
}

// Passphrases

/** A private key protected by a passphrase: armored OpenPGP, or encrypted PKCS#8 PEM */
async function lock(kind: MailProtocol, plain: string, passphrase: string): Promise<string> {
  if (kind === 'pgp') {
    const key = await openpgp.encryptKey({
      privateKey: await openpgp.readPrivateKey({ armoredKey: plain }),
      passphrase
    })
    return key.armor()
  }
  return createPrivateKey(plain)
    .export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase })
    .toString()
}

/** The private key opened with its passphrase; throws when the passphrase is wrong */
async function open(kind: MailProtocol, locked: string, passphrase: string): Promise<string> {
  try {
    if (kind === 'pgp') {
      const key = await openpgp.decryptKey({
        privateKey: await openpgp.readPrivateKey({ armoredKey: locked }),
        passphrase
      })
      return key.armor()
    }
    return createPrivateKey({ key: locked, passphrase }).export({ type: 'pkcs8', format: 'pem' }).toString()
  } catch {
    throw new Error(mt('polish2.keys.wrongPassphrase'))
  }
}

const passphraseLabel = (r: Record_): string =>
  `${r.kind === 'pgp' ? 'OpenPGP key' : 'S/MIME certificate'} for ${r.emails[0] ?? r.name}`

/** The error that asks the window for a key's passphrase (and to try again after unlockKey) */
export const passphraseNeeded = (id: string): Error => {
  const r = load().find((x) => x.id === id)
  return new Error(`PASSPHRASE:${id}:${r ? passphraseLabel(r) : 'your key'}`)
}

/** Opens a protected key until Hubbub quits */
export async function unlockKey(id: string, passphrase: string): Promise<void> {
  const r = load().find((x) => x.id === id)
  if (!r?.private || !r.protected) return
  unlocked.set(id, await open(r.kind, decryptSecret(r.private.value, r.private.encrypted), passphrase))
}

/** Forgets every passphrase given since Hubbub started */
export function forgetPassphrases(): void {
  unlocked.clear()
}

/**
 * Keeps a private key protected by a passphrase (asked for when it's used), or (`passphrase` the current
 * one, `keep` false) unlocked under the keychain again
 */
export async function setKeyProtection(id: string, passphrase: string, keep: boolean): Promise<void> {
  const r = load().find((x) => x.id === id)
  if (!r?.private) throw new Error(mt('polish2.keys.noPrivatePart'))
  const stored = decryptSecret(r.private.value, r.private.encrypted)
  let plain: string
  let secret: Secret
  if (keep) {
    if (!passphrase) throw new Error(mt('polish2.keys.choosePassphrase'))
    plain = r.protected ? (unlocked.get(id) ?? (await open(r.kind, stored, passphrase))) : stored
    secret = await encryptSecret(await lock(r.kind, plain, passphrase))
  } else {
    if (!mayKeepPrivateKey(secretProtection(), false)) throw new Error(`${mt('polish2.keys.noKeychain')}.`)
    plain = r.protected ? await open(r.kind, stored, passphrase) : stored
    secret = await encryptSecret(plain)
  }
  // Read again after the waiting, so a change made meanwhile to another key is kept
  const list = load()
  const now = list.find((x) => x.id === id)
  if (!now) throw new Error(mt('polish2.keys.gone'))
  now.private = secret
  if (keep) {
    now.protected = true
    unlocked.set(id, plain)
  } else {
    delete now.protected
    unlocked.delete(id)
  }
  save(list)
}

/** Saves the public part (an .asc key, or a .pem certificate with its chain) in Downloads */
export async function exportPublic(id: string): Promise<string> {
  const r = load().find((x) => x.id === id)
  if (!r) throw new Error(mt('polish2.keys.gone'))
  const who = (r.emails[0] ?? r.name ?? 'key').replace(/[^\w@.-]+/g, '_')
  const name = r.kind === 'pgp' ? `${who}-public.asc` : `${who}.pem`
  return saveToDownloads('', name, Buffer.from(r.publicData, 'utf8'))
}

// For signing, encrypting and reading

const all = (): Record_[] => load()

/** Your own usable key for sending as this address */
export function signingKey(email: string, kind: MailProtocol): StoredKey | null {
  const e = email.toLowerCase()
  const r = all()
    .filter((x) => x.kind === kind && x.hasPrivate && x.canSign && x.emails.includes(e))
    .sort((a, b) => b.createdAt - a.createdAt)
    .find((x) => usable(toKey(x)))
  return r ? toKey(r, true) : null
}

/** A key to encrypt to this address: someone's public key, or your own; one from a message comes last */
export function encryptionKey(email: string, kind: MailProtocol): StoredKey | null {
  const e = addrOf(email)
  const r = all()
    .filter((x) => x.kind === kind && x.canEncrypt && x.emails.includes(e))
    .sort(
      (a, b) =>
        Number(b.hasPrivate) - Number(a.hasPrivate) ||
        Number(a.fromMessage) - Number(b.fromMessage) ||
        b.createdAt - a.createdAt
    )
    .find((x) => usable(toKey(x)))
  return r ? toKey(r) : null
}

/** Your own key for this address that you can encrypt to and decrypt with (for drafts kept encrypted) */
export function ownEncryptionKey(email: string, kind: MailProtocol): StoredKey | null {
  const e = email.toLowerCase()
  const r = all()
    .filter((x) => x.kind === kind && x.hasPrivate && x.canEncrypt && x.emails.includes(e))
    .find((x) => usable(toKey(x)))
  return r ? toKey(r) : null
}

/** Every public key and certificate kept, for checking signatures */
export const knownKeys = (): StoredKey[] => all().map((r) => toKey(r))

/** Your private keys of a kind, for decrypting */
export const privateKeys = (kind: MailProtocol): StoredKey[] =>
  all()
    .filter((r) => r.kind === kind && r.hasPrivate)
    .map((r) => toKey(r, true))

/** What a message being written can use */
export function securityStatus(from: string, recipients: string[]): SecurityStatus {
  const me = addrOf(from)
  const kinds: MailProtocol[] = ['pgp', 'smime']
  return {
    sign: Object.fromEntries(kinds.map((k) => [k, !!signingKey(me, k)])) as SecurityStatus['sign'],
    drafts: Object.fromEntries(kinds.map((k) => [k, !!ownEncryptionKey(me, k)])) as SecurityStatus['drafts'],
    recipients: [...new Set(recipients.map(addrOf).filter((a) => a.includes('@')))].map((email) => ({
      email,
      pgp: !!encryptionKey(email, 'pgp'),
      smime: !!encryptionKey(email, 'smime')
    }))
  }
}

/** Keeps the certificate a signed message came with, for the sender's address only */
export function keepSigner(signerData: string, email: string): void {
  const e = addrOf(email)
  const r = parseSmime([{ name: 'signer.pem', data: Buffer.from(signerData, 'utf8') }])
  const k = r.keys.find((x) => x.emails.includes(e) && !x.hasPrivate)
  if (!k) throw new Error(r.errors[0] ?? mt('polish2.keys.notSendersCert'))
  saveKey({ ...k, emails: [e] }, { fromMessage: true })
}

/** The OpenPGP key a message offers in its Autocrypt header, when it's for the sender and not kept yet */
export async function autocryptOffer(raw: Buffer, from: string): Promise<ParsedKey | null> {
  const head = raw.subarray(0, Math.min(raw.length, 200_000)).toString('latin1')
  const end = head.search(/\r?\n\r?\n/)
  const headers = (end >= 0 ? head.slice(0, end) : head).replace(/\r?\n[ \t]+/g, ' ')
  const line = /^autocrypt:\s*(.*)$/im.exec(headers)?.[1]
  if (!line || !from) return null
  const attrs = Object.fromEntries(
    line.split(';').map((p) => {
      const i = p.indexOf('=')
      return [p.slice(0, i).trim().toLowerCase(), p.slice(i + 1).trim()]
    })
  )
  const addr = (attrs.addr ?? '').toLowerCase()
  if (!attrs.keydata || addr !== addrOf(from)) return null
  const r = await parsePgp(Buffer.from(attrs.keydata.replace(/\s+/g, ''), 'base64'))
  const k = r.keys.find((x) => !x.hasPrivate && x.emails.includes(addr))
  if (!k) return null
  if (load().some((x) => x.kind === 'pgp' && x.fingerprint === k.fingerprint && x.emails.includes(addr)))
    return null
  return { ...k, emails: [addr] }
}

export function keepAutocrypt(k: ParsedKey): void {
  saveKey(k, { fromMessage: true })
}

/** The Autocrypt header for a sender with an OpenPGP key: their public key, for the people they write to */
export async function autocryptHeader(from: string): Promise<string | null> {
  const k = signingKey(addrOf(from), 'pgp')
  if (!k) return null
  try {
    const key = await openpgp.readKey({ armoredKey: k.publicData })
    const data = Buffer.from(key.write()).toString('base64')
    return `addr=${addrOf(from)}; keydata=${data}`
  } catch {
    return null
  }
}

/** Keeps a key found by a lookup (public), for the address it was looked up for */
export async function keepFound(armored: string, email: string): Promise<void> {
  const e = addrOf(email)
  const r = await parsePgp(Buffer.from(armored, 'utf8'))
  const k = r.keys.find((x) => !x.hasPrivate && x.emails.includes(e))
  if (!k) throw new Error(mt('polish2.keys.notForAddress'))
  saveKey({ ...k, emails: [e], info: { ...k.info, found: true } }, { fromMessage: true })
}

/** One certificate (PEM) and its private key (PKCS#8 PEM) put in Nextcloud Mail; its id there */
async function uploadOne(
  accountId: string,
  certificate: string,
  privateKey: string | undefined
): Promise<{ id: number; email: string }> {
  const creds = getCredentials(accountId)
  const form = new FormData()
  // Only the certificate itself: Nextcloud Mail reads one
  const first =
    certificate.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/)?.[0] ?? certificate
  form.append('certificate', new Blob([`${first}\n`], { type: 'application/x-pem-file' }), 'certificate.pem')
  if (privateKey)
    form.append('privateKey', new Blob([privateKey], { type: 'application/x-pem-file' }), 'key.pem')
  const res = await accountSession(accountId).fetch(
    buildUrl(creds.serverUrl, '/index.php/apps/mail/api/smime/certificates'),
    { method: 'POST', headers: authHeaders(creds), body: form, signal: AbortSignal.timeout(60_000) }
  )
  const json = (await res.json().catch(() => null)) as {
    data?: { id?: number; emailAddress?: string }
    message?: string
  } | null
  if (!res.ok || typeof json?.data?.id !== 'number')
    throw new Error(json?.message || mt('polish2.keys.ncRefused', { status: res.status }))
  return { id: json.data.id, email: json.data.emailAddress ?? '' }
}

/**
 * Puts S/MIME certificates with their private keys in Nextcloud Mail (on the server): one kept here, or
 * from files (read here first, so a .p12's password never goes to the server)
 */
export async function uploadToNextcloud(
  accountId: string,
  from: { keyId: string } | { files: { name: string; data: Uint8Array }[]; password?: string }
): Promise<{ uploaded: { id: number; email: string }[]; errors: string[]; needsPassword: boolean }> {
  const uploaded: { id: number; email: string }[] = []
  const errors: string[] = []
  if ('keyId' in from) {
    const r = load().find((x) => x.id === from.keyId)
    if (!r || r.kind !== 'smime') throw new Error(mt('polish2.keys.onlySmimeToNc'))
    const k = toKey(r, true)
    if (k.locked) throw passphraseNeeded(r.id)
    uploaded.push(await uploadOne(accountId, r.publicData, k.privateData))
    return { uploaded, errors, needsPassword: false }
  }
  const files = (from.files ?? [])
    .slice(0, MAX_FILES)
    .filter((f) => f.data && f.data.length <= MAX_SIZE)
    .map((f) => ({ name: f.name, data: Buffer.from(f.data) }))
  const r = parseSmime(files, from.password || undefined)
  errors.push(...r.errors)
  for (const k of r.keys) {
    try {
      uploaded.push(await uploadOne(accountId, k.publicData, k.privateData))
    } catch (err) {
      errors.push(`${k.emails[0] ?? k.name}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  return { uploaded, errors, needsPassword: !!r.needsPassword }
}
