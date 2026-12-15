import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

const dir = mkdtempSync(join(tmpdir(), 'hubbub-chat-outbox-'))
vi.mock('electron', () => ({ app: { getPath: () => dir } }))

const { clearCopies, clearOtherCopies, copyPath, dropCopy, keepCopy, keepOnlyCopies, readCopy } =
  await import('./chat-outbox')

afterAll(() => rmSync(dir, { recursive: true, force: true }))

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text)
const copies = (accountId: string): string[] =>
  existsSync(join(dir, 'chat-outbox', accountId)) ? readdirSync(join(dir, 'chat-outbox', accountId)) : []

describe('chat outbox copies', () => {
  it('keeps a copy per file, per server, and reads it back', () => {
    expect(keepCopy('acc-1', 'f1', 'Report.pdf', bytes('pdf'))).toEqual({ name: 'Report.pdf', size: 3 })
    expect(readCopy('acc-1', 'f1', 'Report.pdf')?.toString()).toBe('pdf')
    expect(readCopy('acc-2', 'f1', 'Report.pdf')).toBeNull()
    expect(copyPath('acc-1', 'f1', 'Report.pdf')).toBe(join(dir, 'chat-outbox', 'acc-1', 'f1', 'Report.pdf'))
  })

  it('takes an ArrayBuffer as the page sends it', () => {
    const data = bytes('png').buffer as ArrayBuffer
    expect(keepCopy('acc-1', 'f2', 'Photo.png', data)).toEqual({ name: 'Photo.png', size: 3 })
  })

  it('keeps names that can’t leave their folder', () => {
    expect(keepCopy('acc-1', 'f3', '../../escape.txt', bytes('x')).name).toBe('escape.txt')
    expect(keepCopy('acc-1', 'f4', '..\\..\\win.txt', bytes('x')).name).toBe('win.txt')
    expect(keepCopy('acc-1', 'f5', '..', bytes('x')).name).toBe('download')
    expect(keepCopy('acc-1', 'f6', 'a:b?.txt', bytes('x')).name).toBe('a_b_.txt')
    expect(existsSync(join(dir, 'escape.txt'))).toBe(false)
    expect(existsSync(join(dir, 'chat-outbox', 'escape.txt'))).toBe(false)
  })

  it('refuses servers and ids that would be paths', () => {
    expect(() => keepCopy('..', 'f1', 'a.txt', bytes('x'))).toThrow()
    expect(() => keepCopy('../x', 'f1', 'a.txt', bytes('x'))).toThrow()
    expect(() => keepCopy('acc-1', '../f1', 'a.txt', bytes('x'))).toThrow()
    expect(() => keepCopy('acc-1', 'f/1', 'a.txt', bytes('x'))).toThrow()
    expect(() => readCopy('acc-1', '..', 'a.txt')).toThrow()
    expect(() => dropCopy('acc-1', '')).toThrow()
  })

  it('replaces a copy kept again under the same id', () => {
    keepCopy('acc-3', 'f1', 'old.txt', bytes('old'))
    keepCopy('acc-3', 'f1', 'new.txt', bytes('new'))
    expect(readdirSync(join(dir, 'chat-outbox', 'acc-3', 'f1'))).toEqual(['new.txt'])
  })

  it('drops a copy once its message is sent', () => {
    keepCopy('acc-4', 'f1', 'a.txt', bytes('a'))
    dropCopy('acc-4', 'f1')
    expect(copies('acc-4')).toEqual([])
    // Gone already: nothing to do
    expect(() => dropCopy('acc-4', 'f1')).not.toThrow()
  })

  it('cleans up the copies nothing refers to', () => {
    for (const id of ['k1', 'k2', 'k3']) keepCopy('acc-5', id, `${id}.txt`, bytes(id))
    expect(keepOnlyCopies('acc-5', ['k2'])).toBe(2)
    expect(copies('acc-5')).toEqual(['k2'])
    expect(keepOnlyCopies('nobody', [])).toBe(0)
  })

  it('takes a removed server’s copies away, also one removed while Hubbub wasn’t running', () => {
    keepCopy('acc-6', 'f1', 'a.txt', bytes('a'))
    keepCopy('acc-7', 'f1', 'a.txt', bytes('a'))
    keepCopy('acc-8', 'f1', 'a.txt', bytes('a'))
    clearCopies('acc-6')
    expect(copies('acc-6')).toEqual([])
    clearOtherCopies(['acc-1', 'acc-3', 'acc-5', 'acc-7'])
    expect(copies('acc-7')).toEqual(['f1'])
    expect(copies('acc-8')).toEqual([])
    expect(readCopy('acc-1', 'f1', 'Report.pdf')?.toString()).toBe('pdf')
  })
})
