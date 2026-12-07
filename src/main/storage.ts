import { app, safeStorage } from 'electron'
import {
  closeSync,
  copyFileSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  writeFileSync
} from 'node:fs'
import { dirname, join } from 'node:path'
import type { SecretProtection } from '@shared/ipc'

// Each file is written whole and swapped in, and the one before is kept next to it as "name.bak". A file
// that can't be read (cut short by a crash or a full disk) is never written over: it is moved aside as
// "name.corrupt-<time>", and the copy from before is used instead.

/** Files known to hold what was last read or written, so the next write may keep them as the backup */
const sound = new Set<string>()

const parse = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T

/** Moves a file that can't be read out of the way, keeping it for whoever wants to look */
function moveAside(file: string): void {
  try {
    renameSync(file, `${file}.corrupt-${Date.now()}`)
  } catch (err) {
    console.error(`Failed to move ${file} aside:`, err)
  }
}

/**
 * Reads a JSON file from the user data directory, returning `fallback` if it's missing. One that can't be
 * read is moved aside, and its backup from the write before is given (and put back) instead.
 */
export function readJson<T>(name: string, fallback: T): T {
  const file = join(app.getPath('userData'), name)
  try {
    if (!existsSync(file)) return fallback
    const value = parse<T>(file)
    sound.add(file)
    return value
  } catch (err) {
    console.error(`Failed to read ${name}:`, err instanceof Error ? err.message : err)
  }
  moveAside(file)
  const backup = `${file}.bak`
  try {
    if (!existsSync(backup)) return fallback
    const value = parse<T>(backup)
    copyFileSync(backup, file)
    sound.add(file)
    console.warn(`Restored ${name} from its backup`)
    return value
  } catch (err) {
    console.error(`Failed to read the backup of ${name}:`, err instanceof Error ? err.message : err)
    return fallback
  }
}

/** Atomically writes a JSON file to the user data directory, keeping the one before as its backup. */
export function writeJson(name: string, value: unknown): void {
  const file = join(app.getPath('userData'), name)
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  const fd = openSync(tmp, 'w', 0o600)
  try {
    writeFileSync(fd, JSON.stringify(value, null, 2), 'utf8')
    // On the disk before it takes the place of the file, so a crash can't leave half of it
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
  if (existsSync(file)) {
    // A file not read this time is checked first: one that can't be read is kept, not written over
    let ok = sound.has(file)
    if (!ok) {
      try {
        parse(file)
        ok = true
      } catch {
        moveAside(file)
      }
    }
    if (ok) {
      try {
        copyFileSync(file, `${file}.bak`)
      } catch (err) {
        console.error(`Failed to back up ${name}:`, err)
      }
    }
  }
  renameSync(tmp, file)
  sound.add(file)
}

export type { SecretProtection }

export function secretProtection(): SecretProtection {
  // Development aid: as on a computer without a keychain
  if (!app.isPackaged && process.env.HUBBUB_NO_KEYCHAIN) return 'none'
  try {
    if (!safeStorage.isEncryptionAvailable()) return 'none'
    if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
      return 'weak'
    return 'keychain'
  } catch {
    return 'none'
  }
}

/**
 * Whether a private key (OpenPGP, S/MIME) may be kept: under the keychain, or else only locked with its own
 * passphrase. An app password can be revoked on the server; a private key that leaks can't be taken back.
 */
export function mayKeepPrivateKey(protection: SecretProtection, lockedWithPassphrase: boolean): boolean {
  return protection === 'keychain' || lockedWithPassphrase
}

/** What to tell when a private key isn't kept for that reason */
export const NO_KEYCHAIN_FOR_KEY =
  'Passwords on this computer are not protected by the system keychain, so a private key is only kept locked with its passphrase'

let warned = false

/**
 * Encrypts a secret with the OS keychain (macOS Keychain, Windows DPAPI, libsecret/kwallet on Linux).
 * Without one the secret is stored readable, and `encrypted` says so; Settings shows a warning then
 * (see secretProtection).
 */
export function encryptSecret(plain: string): { value: string; encrypted: boolean } {
  const protection = secretProtection()
  if (protection !== 'keychain' && !warned) {
    warned = true
    console.warn(
      protection === 'none'
        ? 'No system keychain: passwords are stored unencrypted'
        : 'No system keyring (basic_text): passwords are stored with weak protection only'
    )
  }
  if (protection !== 'none') {
    return { value: safeStorage.encryptString(plain).toString('base64'), encrypted: true }
  }
  return { value: Buffer.from(plain, 'utf8').toString('base64'), encrypted: false }
}

export function decryptSecret(value: string, encrypted: boolean): string {
  const buf = Buffer.from(value, 'base64')
  return encrypted ? safeStorage.decryptString(buf) : buf.toString('utf8')
}
