import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

const dir = mkdtempSync(join(tmpdir(), 'hubbub-meetpw-'))
const keychain = { on: true }
// A stand-in for the keychain: reversible, and nothing like the plain text
vi.mock('electron', () => ({
  app: { getPath: () => dir },
  safeStorage: {
    isEncryptionAvailable: () => keychain.on,
    encryptString: (s: string) => Buffer.from(`enc:${[...s].reverse().join('')}`),
    decryptString: (b: Buffer) => [...b.toString().slice(4)].reverse().join('')
  }
}))
vi.mock('./accounts', () => ({ getAccount: (id: string) => (id.startsWith('acc') ? { id } : undefined) }))

const handlers = new Map<string, (...args: unknown[]) => unknown>()
const { registerMeetingPasswordIpc, forgetMeetingPasswordsOf } = await import('./meeting-passwords')
registerMeetingPasswordIpc((channel, fn) => handlers.set(channel, fn as (...args: unknown[]) => unknown))
const call = (channel: string, ...args: unknown[]): unknown => handlers.get(`meetingPw:${channel}`)!(...args)
const onDisk = (): string => readFileSync(join(dir, 'meeting-passwords.json'), 'utf8')

afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('kept meeting passwords', () => {
  it('keeps them per account and conversation, encrypted, and gives one back when asked', () => {
    expect(call('keep', 'acc-1', 'abc123', 'Plum-Kite-4471', true)).toBe(true)
    expect(call('keep', 'acc-2', 'abc123', 'Fern-Lamp-9032', false)).toBe(true)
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

  it('keeps nothing without the keychain, rather than keeping it readable', () => {
    keychain.on = false
    expect(call('keep', 'acc-1', 'def456', 'Gale-Opal-5520', false)).toBe(false)
    expect(call('get', 'acc-2', 'abc123')).toBeNull()
    keychain.on = true
    expect(onDisk()).not.toContain('Gale-Opal-5520')
  })

  it('refuses unknown accounts, odd tokens and multi-line passwords', () => {
    expect(() => call('keep', 'other', 'abc123', 'x', false)).toThrow()
    expect(() => call('get', 'acc-1', '../x')).toThrow()
    expect(() => call('keep', 'acc-1', 'abc123', 'a\nb', false)).toThrow()
  })

  it('remembers a password set again elsewhere, without any password', () => {
    call('keep', 'acc-1', 'ghi789', 'Reed-Coal-3381', true)
    call('forget', 'acc-1', 'ghi789', true)
    expect(call('get', 'acc-1', 'ghi789')).toBeNull()
    expect(call('list', 'acc-1')).toEqual([
      { token: 'ghi789', invite: false, at: expect.any(Number), elsewhere: true }
    ])
    call('keep', 'acc-1', 'ghi789', 'Reed-Coal-3382', false)
    expect(call('get', 'acc-1', 'ghi789')).toBe('Reed-Coal-3382')
    call('forget', 'acc-1', 'ghi789')
  })

  it('forgets an account’s passwords with the account', () => {
    forgetMeetingPasswordsOf('acc-2')
    expect(call('list', 'acc-2')).toEqual([])
  })
})
