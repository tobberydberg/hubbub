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

/**
 * Whoever keeps secrets in their files: what they keep (the encrypted ones, as stored), and how to keep one
 * written again in place of the one before (see unlockSecrets)
 */
export interface SecretKeeper {
  secrets(): string[]
  replace(old: string, fresh: string): void
}

/** How secrets are protected here: found once, at startup (see unlockSecrets) */
let protection: SecretProtection | undefined

async function findProtection(): Promise<SecretProtection> {
  // Development aid: as on a computer without a keychain
  if (!app.isPackaged && process.env.HUBBUB_NO_KEYCHAIN) return 'none'
  try {
    if (!(await safeStorage.isAsyncEncryptionAvailable())) return 'none'
    if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
      return 'weak'
    return 'keychain'
  } catch {
    return 'none'
  }
}

/** How secrets are protected here; known once unlockSecrets has run */
export function secretProtection(): SecretProtection {
  return protection ?? 'none'
}

/**
 * Whether a private key (OpenPGP, S/MIME) may be kept: under the keychain, or else only locked with its own
 * passphrase. An app password can be revoked on the server; a private key that leaks can't be taken back.
 */
export function mayKeepPrivateKey(protection: SecretProtection, lockedWithPassphrase: boolean): boolean {
  return protection === 'keychain' || lockedWithPassphrase
}

// Electron's safeStorage now asks the keychain only asynchronously, but secrets are read where nothing can
// wait (getCredentials). So each encrypted secret is read once, at startup, and kept here by its stored value;
// one encrypted since is kept here as it's written. One that couldn't be read keeps its error.
const opened = new Map<string, string | Error>()

/**
 * Reads every encrypted secret the keepers have, before anything needs one. One the keychain wants
 * encrypted again (its key changed) is, and its keeper keeps the new value in place of the old.
 */
export async function unlockSecrets(keepers: SecretKeeper[]): Promise<void> {
  protection ??= await findProtection()
  /** Encrypted again, by the value before: the same secret can be kept in more than one place */
  const renewed = new Map<string, string>()
  for (const keeper of keepers) {
    let values: string[]
    try {
      values = keeper.secrets()
    } catch (err) {
      console.error('Failed to list kept secrets:', err)
      continue
    }
    for (const value of new Set(values)) {
      const fresh = renewed.get(value)
      if (fresh) {
        keep(keeper, value, fresh)
        continue
      }
      if (opened.has(value)) continue
      let plain: string
      try {
        const read = await safeStorage.decryptStringAsync(Buffer.from(value, 'base64'))
        plain = read.result
        opened.set(value, plain)
        if (!read.shouldReEncrypt) continue
      } catch (err) {
        // Kept under another keychain (a copied profile), or none now: it fails where it's used, as before
        opened.set(value, err instanceof Error ? err : new Error(String(err)))
        continue
      }
      try {
        const fresh = (await safeStorage.encryptStringAsync(plain)).toString('base64')
        opened.set(fresh, plain)
        renewed.set(value, fresh)
        keep(keeper, value, fresh)
      } catch (err) {
        console.error('Failed to encrypt a secret again:', err)
      }
    }
  }
}

function keep(keeper: SecretKeeper, old: string, fresh: string): void {
  try {
    keeper.replace(old, fresh)
  } catch (err) {
    // The one before is still read with the old key: it's encrypted again next time
    console.error('Failed to keep a secret encrypted again:', err)
  }
}

let warned = false

/**
 * Encrypts a secret with the OS keychain (macOS Keychain, Windows DPAPI, libsecret/kwallet on Linux).
 * Without one the secret is stored readable, and `encrypted` says so; Settings shows a warning then
 * (see secretProtection).
 */
export async function encryptSecret(plain: string): Promise<{ value: string; encrypted: boolean }> {
  protection ??= await findProtection()
  if (protection !== 'keychain' && !warned) {
    warned = true
    console.warn(
      protection === 'none'
        ? 'No system keychain: passwords are stored unencrypted'
        : 'No system keyring (basic_text): passwords are stored with weak protection only'
    )
  }
  if (protection !== 'none') {
    const value = (await safeStorage.encryptStringAsync(plain)).toString('base64')
    // Read right after, without asking the keychain
    opened.set(value, plain)
    return { value, encrypted: true }
  }
  return { value: Buffer.from(plain, 'utf8').toString('base64'), encrypted: false }
}

/** A secret as it was stored; an encrypted one is one read at startup or encrypted since */
export function decryptSecret(value: string, encrypted: boolean): string {
  if (!encrypted) return Buffer.from(value, 'base64').toString('utf8')
  const plain = opened.get(value)
  if (plain instanceof Error) throw plain
  if (plain === undefined) throw new Error('A secret not read at startup')
  return plain
}
