import type { MailProtocol } from '@shared/mail'

// Keys and certificates as the OpenPGP and S/MIME code reads and keeps them.
//
// Adapted from NCMail (apps/api/src/secure/types.ts), Copyright 2026 Martin Dahl, Apache License 2.0
// (https://github.com/martindahlswe/ncmail).

/** A key or certificate as read from a file, before it is kept */
export interface ParsedKey {
  kind: MailProtocol
  hasPrivate: boolean
  /** The addresses it is for (lower case) */
  emails: string[]
  name: string
  fingerprint: string
  keyIds: string[]
  notBefore: Date | null
  notAfter: Date | null
  canSign: boolean
  canEncrypt: boolean
  /** Armored public key, or PEM certificate followed by its chain */
  publicData: string
  /** Armored (unlocked) private key, or PKCS#8 PEM; kept encrypted */
  privateData?: string
  info: {
    issuer?: string
    algorithm?: string
    limitations?: string[]
    userIds?: string[]
    subject?: string
    serial?: string
    /** Found by a lookup (WKD, a key server) */
    found?: boolean
  }
}

export interface ParseResult {
  keys: ParsedKey[]
  errors: string[]
  needsPassword?: boolean
}

/** A kept key as the engines use it (the private part only when asked for) */
export interface StoredKey {
  id: string
  kind: MailProtocol
  hasPrivate: boolean
  emails: string[]
  name: string
  fingerprint: string
  keyIds: string[]
  notBefore: Date | null
  notAfter: Date | null
  canSign: boolean
  canEncrypt: boolean
  publicData: string
  privateData?: string
  /** Its private part is protected by a passphrase not given yet */
  locked?: boolean
}

export const usable = (k: { notBefore: Date | null; notAfter: Date | null }, at = new Date()): boolean =>
  (!k.notBefore || k.notBefore <= at) && (!k.notAfter || k.notAfter >= at)

export const addrOf = (s: string): string => (s.match(/<([^>]+)>/)?.[1] ?? s).trim().toLowerCase()
export const EMAIL = /[^\s<>,;"()]+@[^\s<>,;"()]+\.[^\s<>,;"()]+/g
