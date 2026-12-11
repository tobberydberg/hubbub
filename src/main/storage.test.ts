import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const dir = mkdtempSync(join(tmpdir(), 'hubbub-storage-'))
/** `key`: the one encrypting now; `known`: those it can still read (it was changed from k1 when not k1) */
const keychain = { available: true, backend: 'gnome_libsecret', key: 'k1', known: ['k1'] }
// A stand-in for the keychain. As Electron documents, what the old encryptString wrote is read by
// decryptStringAsync: both use the same key. Only encryptString of the old calls is here, to write as
// 0.15.0 did; the module calling any other would fail.
vi.mock('electron', () => ({
  app: { getPath: () => dir, isPackaged: true },
  safeStorage: {
    isAsyncEncryptionAvailable: vi.fn(async () => keychain.available),
    getSelectedStorageBackend: () => keychain.backend,
    encryptString: (s: string) => Buffer.from(`k1:${s}`),
    encryptStringAsync: vi.fn(async (s: string) => Buffer.from(`${keychain.key}:${s}`)),
    decryptStringAsync: vi.fn(async (b: Buffer) => {
      const [key, ...rest] = b.toString().split(':')
      if (!keychain.known.includes(key)) throw new Error('Error while decrypting the ciphertext provided')
      return { result: rest.join(':'), shouldReEncrypt: key !== keychain.key }
    })
  }
}))
const { safeStorage } = await import('electron')
vi.spyOn(console, 'error').mockImplementation(() => undefined)
vi.spyOn(console, 'warn').mockImplementation(() => undefined)

/** The module afresh, as after a restart: nothing remembered about the files */
const restart = async (): Promise<typeof import('./storage')> => {
  vi.resetModules()
  return import('./storage')
}
const at = (name: string): string => join(dir, name)
const aside = (name: string): string[] => readdirSync(dir).filter((f) => f.startsWith(`${name}.corrupt-`))

beforeEach(() => {
  for (const f of readdirSync(dir)) rmSync(at(f), { recursive: true, force: true })
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('readJson and writeJson', () => {
  it('gives the fallback for a file that isn’t there, and what was written after', async () => {
    const { readJson, writeJson } = await restart()
    expect(readJson('a.json', [])).toEqual([])
    writeJson('a.json', [{ id: 1 }])
    expect(readJson('a.json', [])).toEqual([{ id: 1 }])
    expect(existsSync(at('a.json.tmp'))).toBe(false)
    if (process.platform !== 'win32') expect(statSync(at('a.json')).mode & 0o777).toBe(0o600)
  })

  it('keeps the file from before as the backup on each write', async () => {
    const { writeJson } = await restart()
    writeJson('a.json', { n: 1 })
    expect(existsSync(at('a.json.bak'))).toBe(false)
    writeJson('a.json', { n: 2 })
    expect(JSON.parse(readFileSync(at('a.json.bak'), 'utf8'))).toEqual({ n: 1 })
    writeJson('a.json', { n: 3 })
    expect(JSON.parse(readFileSync(at('a.json.bak'), 'utf8'))).toEqual({ n: 2 })
    expect(JSON.parse(readFileSync(at('a.json'), 'utf8'))).toEqual({ n: 3 })
  })

  it('restores from the backup when the file can’t be read, and keeps the broken one', async () => {
    let s = await restart()
    s.writeJson('accounts.json', { accounts: ['first'] })
    s.writeJson('accounts.json', { accounts: ['first', 'second'] })
    writeFileSync(at('accounts.json'), '{"accounts": ["first", "sec')
    s = await restart()
    expect(s.readJson('accounts.json', { accounts: [] })).toEqual({ accounts: ['first'] })
    // Put back, so it's there for the next start too; the broken one is next to it
    expect(JSON.parse(readFileSync(at('accounts.json'), 'utf8'))).toEqual({ accounts: ['first'] })
    expect(aside('accounts.json')).toHaveLength(1)
    expect(readFileSync(at(aside('accounts.json')[0]), 'utf8')).toBe('{"accounts": ["first", "sec')
  })

  it('never writes over a file it couldn’t read, with or without a backup', async () => {
    writeFileSync(at('accounts.json'), 'not json at all')
    let s = await restart()
    expect(s.readJson('accounts.json', { accounts: [] })).toEqual({ accounts: [] })
    s.writeJson('accounts.json', { accounts: [] })
    expect(aside('accounts.json')).toHaveLength(1)
    expect(readFileSync(at(aside('accounts.json')[0]), 'utf8')).toBe('not json at all')

    // Written without having been read first this time
    writeFileSync(at('other.json'), '{{{')
    s = await restart()
    s.writeJson('other.json', { fresh: true })
    expect(readFileSync(at(aside('other.json')[0]), 'utf8')).toBe('{{{')
    expect(existsSync(at('other.json.bak'))).toBe(false)
    expect(s.readJson('other.json', null)).toEqual({ fresh: true })
  })

  it('doesn’t take a broken file as the backup', async () => {
    let s = await restart()
    s.writeJson('a.json', { n: 1 })
    s.writeJson('a.json', { n: 2 })
    writeFileSync(at('a.json'), '')
    s = await restart()
    s.writeJson('a.json', { n: 3 })
    expect(JSON.parse(readFileSync(at('a.json.bak'), 'utf8'))).toEqual({ n: 1 })
  })

  it('gives the fallback when the backup can’t be read either', async () => {
    writeFileSync(at('a.json'), 'x')
    writeFileSync(at('a.json.bak'), 'y')
    const s = await restart()
    expect(s.readJson('a.json', 'fallback')).toBe('fallback')
    expect(readFileSync(at('a.json.bak'), 'utf8')).toBe('y')
  })
})

describe('how secrets are protected', () => {
  const onLinux = async <T>(fn: () => T | Promise<T>): Promise<T> => {
    const real = process.platform
    Object.defineProperty(process, 'platform', { value: 'linux' })
    try {
      return await fn()
    } finally {
      Object.defineProperty(process, 'platform', { value: real })
    }
  }

  beforeEach(() => {
    Object.assign(keychain, { available: true, backend: 'gnome_libsecret', key: 'k1', known: ['k1'] })
    vi.mocked(safeStorage.decryptStringAsync).mockClear()
    vi.mocked(safeStorage.encryptStringAsync).mockClear()
  })

  it('is the keychain when there is one, and a secret encrypted is read right after', async () => {
    const s = await restart()
    await onLinux(() => s.unlockSecrets([]))
    expect(s.secretProtection()).toBe('keychain')
    const secret = await s.encryptSecret('app-password')
    expect(secret.encrypted).toBe(true)
    expect(Buffer.from(secret.value, 'base64').toString()).not.toBe('app-password')
    expect(s.decryptSecret(secret.value, secret.encrypted)).toBe('app-password')
    // Without asking the keychain: it was kept as it was encrypted
    expect(safeStorage.decryptStringAsync).not.toHaveBeenCalled()
  })

  it('is weak on Linux without a keyring, though Chromium calls it encrypted', async () => {
    keychain.backend = 'basic_text'
    const s = await restart()
    await onLinux(() => s.unlockSecrets([]))
    expect(s.secretProtection()).toBe('weak')
    expect((await s.encryptSecret('app-password')).encrypted).toBe(true)
    // Elsewhere there is no such backend to ask about
    if (process.platform !== 'linux') {
      const other = await restart()
      await other.unlockSecrets([])
      expect(other.secretProtection()).toBe('keychain')
    }
  })

  it('is none without encryption, and the secret is then marked as not encrypted', async () => {
    keychain.available = false
    const s = await restart()
    await s.unlockSecrets([])
    expect(s.secretProtection()).toBe('none')
    const secret = await s.encryptSecret('app-password')
    expect(secret).toEqual({ value: Buffer.from('app-password').toString('base64'), encrypted: false })
    expect(s.decryptSecret(secret.value, secret.encrypted)).toBe('app-password')
    expect(safeStorage.encryptStringAsync).not.toHaveBeenCalled()
  })

  /** Secrets kept in a file, the way accounts.json and the others keep theirs */
  const keeperOf = (
    s: typeof import('./storage'),
    name: string
  ): import('./storage').SecretKeeper & { all: () => { value: string; encrypted: boolean }[] } => {
    const all = (): { value: string; encrypted: boolean }[] => s.readJson(name, [])
    return {
      all,
      secrets: () => all().flatMap((x) => (x.encrypted ? [x.value] : [])),
      replace: vi.fn((old: string, fresh: string) => {
        s.writeJson(
          name,
          all().map((x) => (x.encrypted && x.value === old ? { ...x, value: fresh } : x))
        )
      })
    }
  }

  it('reads the secrets 0.15.0 saved, encrypted and not, after a restart', async () => {
    const old = safeStorage.encryptString('app-password').toString('base64')
    const plain = Buffer.from('mail-password').toString('base64')
    writeFileSync(
      at('kept.json'),
      JSON.stringify([
        { value: old, encrypted: true },
        { value: plain, encrypted: false }
      ])
    )
    const s = await restart()
    const keeper = keeperOf(s, 'kept.json')
    await s.unlockSecrets([keeper])
    expect(s.decryptSecret(old, true)).toBe('app-password')
    expect(s.decryptSecret(plain, false)).toBe('mail-password')
    // The same key: nothing is written again
    expect(keeper.replace).not.toHaveBeenCalled()
    expect(safeStorage.decryptStringAsync).toHaveBeenCalledTimes(1)
  })

  it('keeps failing for a secret the keychain can’t read, and reads the others', async () => {
    const other = Buffer.from('k9:from-another-computer').toString('base64')
    const mine = safeStorage.encryptString('app-password').toString('base64')
    writeFileSync(
      at('kept.json'),
      JSON.stringify([
        { value: other, encrypted: true },
        { value: mine, encrypted: true }
      ])
    )
    const s = await restart()
    await s.unlockSecrets([keeperOf(s, 'kept.json')])
    expect(() => s.decryptSecret(other, true)).toThrow(/decrypting/)
    expect(() => s.decryptSecret(other, true)).toThrow(/decrypting/)
    expect(s.decryptSecret(mine, true)).toBe('app-password')
    // One nobody had at startup isn't read either
    expect(() => s.decryptSecret(Buffer.from('k1:later').toString('base64'), true)).toThrow()
  })

  it('encrypts again what the keychain asks to, and its keeper saves it in place of the old', async () => {
    const old = safeStorage.encryptString('app-password').toString('base64')
    writeFileSync(at('a.json'), JSON.stringify([{ value: old, encrypted: true }]))
    // The same secret kept in two places
    writeFileSync(at('b.json'), JSON.stringify([{ value: old, encrypted: true }]))
    Object.assign(keychain, { key: 'k2', known: ['k1', 'k2'] })
    const s = await restart()
    const a = keeperOf(s, 'a.json')
    const b = keeperOf(s, 'b.json')
    await s.unlockSecrets([a, b])
    const fresh = a.all()[0].value
    expect(fresh).not.toBe(old)
    expect(Buffer.from(fresh, 'base64').toString()).toBe('k2:app-password')
    expect(b.all()[0].value).toBe(fresh)
    expect(safeStorage.encryptStringAsync).toHaveBeenCalledTimes(1)
    expect(s.decryptSecret(fresh, true)).toBe('app-password')

    // And after the next start, it's read without being written again
    const again = await restart()
    const c = keeperOf(again, 'a.json')
    await again.unlockSecrets([c])
    expect(again.decryptSecret(fresh, true)).toBe('app-password')
    expect(c.replace).not.toHaveBeenCalled()
  })

  it('starts anyway when a keeper, or encrypting again, fails: the old value is read and kept', async () => {
    const old = safeStorage.encryptString('app-password').toString('base64')
    writeFileSync(at('a.json'), JSON.stringify([{ value: old, encrypted: true }]))
    Object.assign(keychain, { key: 'k2', known: ['k1', 'k2'] })
    let s = await restart()
    const broken = { secrets: () => JSON.parse('{') as string[], replace: vi.fn() }
    const refusing = {
      ...keeperOf(s, 'a.json'),
      replace: vi.fn(() => {
        throw new Error('disk full')
      })
    }
    await s.unlockSecrets([broken, refusing, keeperOf(s, 'a.json')])
    expect(s.decryptSecret(old, true)).toBe('app-password')
    // Not saved by the first; the second, with the same secret, still was
    expect(refusing.replace).toHaveBeenCalledTimes(1)
    expect(keeperOf(s, 'a.json').all()[0].value).not.toBe(old)

    writeFileSync(at('a.json'), JSON.stringify([{ value: old, encrypted: true }]))
    vi.mocked(safeStorage.encryptStringAsync).mockRejectedValueOnce(new Error('no key'))
    s = await restart()
    const keeper = keeperOf(s, 'a.json')
    // The same secret again in a second keeper, already read: read once
    await s.unlockSecrets([keeper, keeperOf(s, 'a.json')])
    expect(s.decryptSecret(old, true)).toBe('app-password')
    expect(keeper.all()[0].value).toBe(old)
  })

  it('is none when the keychain can’t say, and is found when encrypting comes first', async () => {
    vi.mocked(safeStorage.isAsyncEncryptionAvailable).mockRejectedValueOnce(new Error('no'))
    let s = await restart()
    expect((await s.encryptSecret('app-password')).encrypted).toBe(false)
    expect(s.secretProtection()).toBe('none')
    s = await restart()
    expect((await s.encryptSecret('app-password')).encrypted).toBe(true)
    expect(s.secretProtection()).toBe('keychain')
  })

  it('keeps a private key only under the keychain, or locked with its passphrase', async () => {
    const { mayKeepPrivateKey } = await restart()
    expect(mayKeepPrivateKey('keychain', false)).toBe(true)
    expect(mayKeepPrivateKey('keychain', true)).toBe(true)
    expect(mayKeepPrivateKey('weak', false)).toBe(false)
    expect(mayKeepPrivateKey('none', false)).toBe(false)
    expect(mayKeepPrivateKey('weak', true)).toBe(true)
    expect(mayKeepPrivateKey('none', true)).toBe(true)
  })
})
