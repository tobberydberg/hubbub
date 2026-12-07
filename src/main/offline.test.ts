import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

const dir = mkdtempSync(join(tmpdir(), 'hubbub-offline-'))
vi.mock('electron', () => ({ app: { getPath: () => dir } }))

const {
  offlineClear,
  offlineClearKinds,
  offlineFind,
  offlineGet,
  offlineKeys,
  offlinePrune,
  offlinePut,
  offlineSetLimits,
  offlineUsage
} = await import('./offline')

afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('offline store', () => {
  it('keeps entries per server and kind, and reads them back', () => {
    expect(offlinePut('acc-1', 'notes', 'note/1', { title: 'One' })).toBe(true)
    expect(offlineGet('acc-1', 'notes', 'note/1')).toEqual({ title: 'One' })
    expect(offlineGet('acc-2', 'notes', 'note/1')).toBeNull()
    expect(offlineKeys('acc-1', 'notes')).toEqual(['note/1'])
  })

  it('refuses names that could leave its folder', () => {
    expect(() => offlinePut('../x', 'notes', 'k', 1)).toThrow()
    expect(() => offlineGet('acc-1', '../notes', 'k')).toThrow()
  })

  it('stays within a kind’s size, dropping what was used longest ago', () => {
    const big = 'x'.repeat(4 * 1024 * 1024)
    // Mail lists may take 30 MB: the tenth 4 MB entry pushes the first ones out
    for (let i = 0; i < 10; i++) offlinePut('acc-3', 'mail-list', `l${i}`, big)
    const usage = offlineUsage('acc-3')['mail-list']
    expect(usage.bytes).toBeLessThanOrEqual(30 * 1024 * 1024)
    expect(offlineGet('acc-3', 'mail-list', 'l0')).toBeNull()
    expect(offlineGet('acc-3', 'mail-list', 'l9')).toBe(big)
  })

  it('doesn’t keep an entry that is too large', () => {
    expect(offlinePut('acc-3', 'mail-body', 'huge', 'x'.repeat(6 * 1024 * 1024))).toBe(false)
  })

  it('drops what’s older than wanted, and everything of a removed server', () => {
    const now = Date.now()
    offlinePut('acc-4', 'mail-body', 'old', 'a', now - 40 * 86_400_000)
    offlinePut('acc-4', 'mail-body', 'new', 'b', now)
    // Read since: kept a while longer
    expect(offlinePrune('acc-4', 'mail-body', now + 1000)).toBe(2)
    offlinePut('acc-4', 'mail-body', 'old', 'a', now - 40 * 86_400_000)
    expect(offlinePrune('acc-4', 'mail-body', now - 30 * 86_400_000)).toBe(0)
    offlineClear('acc-4')
    expect(offlineGet('acc-4', 'mail-body', 'new')).toBeNull()
    expect(offlineKeys('acc-4', 'mail-body')).toEqual([])
  })

  it('drops what’s older by its date alone when fewer days are chosen', () => {
    const now = Date.now()
    offlinePut('acc-5', 'mail-body', 'old', 'a', now - 40 * 86_400_000)
    offlinePut('acc-5', 'mail-body', 'new', 'b', now)
    expect(offlinePrune('acc-5', 'mail-body', now - 7 * 86_400_000, true)).toBe(1)
    expect(offlineKeys('acc-5', 'mail-body')).toEqual(['new'])
  })

  it('takes the sizes set for mail, and makes what’s kept fit at once', () => {
    const mb = 'x'.repeat(1024 * 1024)
    for (let i = 0; i < 5; i++) offlinePut('acc-6', 'mail-body', `b${i}`, mb)
    offlineSetLimits({ 'mail-body': 2 * 1024 * 1024, calendar: 1 }, ['acc-6'])
    expect(offlineUsage('acc-6')['mail-body'].bytes).toBeLessThanOrEqual(2 * 1024 * 1024)
    expect(offlineGet('acc-6', 'mail-body', 'b4')).toBe(mb)
    offlineSetLimits({ 'mail-body': 200 * 1024 * 1024 }, ['acc-6'])
  })

  it('never drops mail waiting in the Outbox, which may be larger', () => {
    const big = 'x'.repeat(12 * 1024 * 1024)
    expect(offlinePut('acc-7', 'outbox', 'm1', big)).toBe(true)
    expect(offlinePut('acc-7', 'outbox', 'm2', big)).toBe(true)
    expect(offlineKeys('acc-7', 'outbox').sort()).toEqual(['m1', 'm2'])
  })

  it('clears kinds of a server, and finds words in kept texts', () => {
    offlinePut('acc-8', 'mail-body', 'k1', { body: { text: 'The Audit findings' } })
    offlinePut('acc-8', 'mail-body', 'k2', { body: { text: 'Lunch on Friday' } })
    offlinePut('acc-8', 'outbox', 'o1', 'waiting')
    expect(
      offlineFind('acc-8', 'mail-body', ['k1', 'k2', 'nope'], ['audit', 'FRIDAY', 'x-none'], 'body.text')
    ).toEqual({ k1: ['audit'], k2: ['friday'] })
    offlineClearKinds('acc-8', ['mail-body', 'mail-file'])
    expect(offlineKeys('acc-8', 'mail-body')).toEqual([])
    expect(offlineGet('acc-8', 'outbox', 'o1')).toBe('waiting')
  })

  it('keeps the changes waiting to be sent whatever their size, through clearing and pruning', () => {
    // Larger than any other kind takes in one entry
    const queue = { v: 1, changes: [{ id: 'c1', data: 'x'.repeat(6 * 1024 * 1024) }] }
    expect(offlinePut('acc-q', 'queue', 'queue', queue, 1)).toBe(true)
    for (let i = 0; i < 4; i++) offlinePut('acc-q', 'state', `s${i}`, 'y'.repeat(4 * 1024 * 1024))
    offlineSetLimits({ 'mail-body': 0, 'mail-file': 0, 'mail-list': 0 }, ['acc-q'])
    expect(offlinePrune('acc-q', 'queue', Date.now() + 1000, true)).toBe(0)
    offlineClearKinds('acc-q', ['queue', 'state'])
    expect(offlineGet('acc-q', 'state', 's3')).toBeNull()
    expect(offlineGet('acc-q', 'queue', 'queue')).toEqual(queue)
    // Only removing the server takes them away
    offlineClear('acc-q')
    expect(offlineGet('acc-q', 'queue', 'queue')).toBeNull()
  })
})
