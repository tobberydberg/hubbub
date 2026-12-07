import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const dir = mkdtempSync(join(tmpdir(), 'hubbub-storage-'))
vi.mock('electron', () => ({ app: { getPath: () => dir }, safeStorage: {} }))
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
