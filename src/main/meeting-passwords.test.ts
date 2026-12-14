import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

const dir = mkdtempSync(join(tmpdir(), 'hubbub-meetpw-'))
const keychain = { on: true }
// A stand-in for the keychain: reversible, and nothing like the plain text. What the old encryptString
// wrote is read by decryptStringAsync, as Electron documents.
const reversed = (s: string): string => [...s].reverse().join('')
vi.mock('electron', () => ({
  app: { getPath: () => dir },
  safeStorage: {
    isAsyncEncryptionAvailable: async () => keychain.on,
    // Linux asks which keyring it is: a real one, not Chromium's plain text
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: (s: string) => Buffer.from(`enc:${reversed(s)}`),
    encryptStringAsync: async (s: string) => Buffer.from(`enc:${reversed(s)}`),
    decryptStringAsync: async (b: Buffer) => {
      if (!b.toString().startsWith('enc:')) throw new Error('Error while decrypting the ciphertext provided')
      return { result: reversed(b.toString().slice(4)), shouldReEncrypt: false }
    }
  }
}))
vi.mock('./accounts', () => ({ getAccount: (id: string) => (id.startsWith('acc') ? { id } : undefined) }))
vi.spyOn(console, 'warn').mockImplementation(() => undefined)

/** Hubbub started afresh, as at startup: the passwords read from the keychain first */
const start = async (): Promise<{
  call: (channel: string, ...args: unknown[]) => unknown
  forgetMeetingPasswordsOf: (accountId: string) => void
}> => {
  vi.resetModules()
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const { unlockSecrets } = await import('./storage')
  const m = await import('./meeting-passwords')
  await unlockSecrets([m.meetingPasswordSecrets])
  m.registerMeetingPasswordIpc((channel, fn) => handlers.set(channel, fn as (...args: unknown[]) => unknown))
  return {
    call: (channel, ...args) => handlers.get(`meetingPw:${channel}`)!(...args),
    forgetMeetingPasswordsOf: m.forgetMeetingPasswordsOf
  }
}
let { call, forgetMeetingPasswordsOf } = await start()
const { safeStorage } = await import('electron')
const onDisk = (): string => readFileSync(join(dir, 'meeting-passwords.json'), 'utf8')

afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('kept meeting passwords', () => {
  it('keeps them per account and conversation, encrypted, and gives one back when asked', async () => {
    expect(await call('keep', 'acc-1', 'abc123', 'Plum-Kite-4471', true)).toBe(true)
    expect(await call('keep', 'acc-2', 'abc123', 'Fern-Lamp-9032', false)).toBe(true)
    expect(call('get', 'acc-1', 'abc123')).toBe('Plum-Kite-4471')
    expect(call('get', 'acc-2', 'abc123')).toBe('Fern-Lamp-9032')
    expect(call('get', 'acc-1', 'zzz999')).toBeNull()
    expect(call('list', 'acc-1')).toEqual([{ token: 'abc123', invite: true, at: expect.any(Number) }])
    expect(onDisk()).not.toContain('Plum-Kite-4471')
    expect(onDisk()).not.toContain('Fern-Lamp-9032')
  })

  it('changes whether the invitation gives it, and forgets one', () => {
    call('setInvite', 'acc-1', 'abc123', false)
    expect(call('list', 'acc-1')).toEqual([{ token: 'abc123', invite: false, at: expect.any(Number) }])
    call('forget', 'acc-1', 'abc123')
    expect(call('get', 'acc-1', 'abc123')).toBeNull()
    expect(call('list', 'acc-1')).toEqual([])
  })

  it('reads them after a restart, also those 0.15.0 kept, but not one from another keychain', async () => {
    const all = JSON.parse(onDisk()) as Record<string, Record<string, Record<string, unknown>>>
    const entry = { invite: false, at: 1 }
    all['acc-3'] = {
      old123: { ...entry, value: safeStorage.encryptString('Moss-Vane-2210').toString('base64') },
      far123: { ...entry, value: Buffer.from('elsewhere').toString('base64') }
    }
    writeFileSync(join(dir, 'meeting-passwords.json'), JSON.stringify(all))
    ;({ call, forgetMeetingPasswordsOf } = await start())
    expect(call('get', 'acc-2', 'abc123')).toBe('Fern-Lamp-9032')
    expect(call('get', 'acc-3', 'old123')).toBe('Moss-Vane-2210')
    expect(call('get', 'acc-3', 'far123')).toBeNull()
    forgetMeetingPasswordsOf('acc-3')
  })

  it('keeps nothing without the keychain, rather than keeping it readable', async () => {
    keychain.on = false
    ;({ call, forgetMeetingPasswordsOf } = await start())
    expect(call('available')).toBe(false)
    expect(await call('keep', 'acc-1', 'def456', 'Gale-Opal-5520', false)).toBe(false)
    expect(call('get', 'acc-2', 'abc123')).toBeNull()
    keychain.on = true
    expect(onDisk()).not.toContain('Gale-Opal-5520')
    ;({ call, forgetMeetingPasswordsOf } = await start())
  })

  it('refuses unknown accounts, odd tokens and multi-line passwords', async () => {
    expect(() => call('keep', 'other', 'abc123', 'x', false)).toThrow()
    expect(() => call('get', 'acc-1', '../x')).toThrow()
    await expect(call('keep', 'acc-1', 'abc123', 'a\nb', false)).rejects.toThrow()
  })

  it('remembers a password set again elsewhere, without any password', async () => {
    await call('keep', 'acc-1', 'ghi789', 'Reed-Coal-3381', true)
    call('forget', 'acc-1', 'ghi789', true)
    expect(call('get', 'acc-1', 'ghi789')).toBeNull()
    expect(call('list', 'acc-1')).toEqual([
      { token: 'ghi789', invite: false, at: expect.any(Number), elsewhere: true }
    ])
    await call('keep', 'acc-1', 'ghi789', 'Reed-Coal-3382', false)
    expect(call('get', 'acc-1', 'ghi789')).toBe('Reed-Coal-3382')
    call('forget', 'acc-1', 'ghi789')
  })

  it('forgets an account’s passwords with the account', () => {
    forgetMeetingPasswordsOf('acc-2')
    expect(call('list', 'acc-2')).toEqual([])
  })
})
