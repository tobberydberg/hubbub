import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

const dir = mkdtempSync(join(tmpdir(), 'hubbub-log-'))
vi.mock('electron', () => ({ app: { getPath: () => dir } }))
const quiet = { log: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
Object.assign(console, quiet)

const { formatEntry, initLog, log, logDir, logFromWindow, recentLog } = await import('./log')
const read = (name = 'hubbub.log'): string => readFileSync(join(dir, 'logs', name), 'utf8')

afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('the log', () => {
  it('writes nothing before it’s started', () => {
    log('info', 'main', 'too early')
    expect(existsSync(join(dir, 'logs'))).toBe(false)
  })

  it('writes entries with their time, level and source, to a file only the user can read', () => {
    initLog()
    expect(logDir()).toBe(join(dir, 'logs'))
    log('warn', 'main', 'Something odd', { status: 500 })
    expect(read()).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z WARN {2}\[main\] Something odd \{"status":500\}\n$/)
    if (process.platform !== 'win32')
      expect(statSync(join(dir, 'logs', 'hubbub.log')).mode & 0o777).toBe(0o600)
  })

  it('takes what the main process prints, and still prints it', () => {
    console.error('[mail] sync failed', new Error('HTTP 502'))
    console.log('[screenshot-js]', '{"steps":[]}')
    expect(quiet.error).toHaveBeenCalledTimes(1)
    expect(read()).toMatch(/ERROR \[main\] \[mail\] sync failed Error: HTTP 502\n {4}\s+at /)
    expect(read()).not.toContain('screenshot-js')
  })

  it('never writes a secret', () => {
    console.warn('request failed', {
      url: 'https://alice:hunter2@cloud.example.com/x?token=t0k3n',
      headers: { Authorization: 'Basic YWxpY2U6aHVudGVyMg==' },
      body: 'Dear all, the offer is 1 million.'
    })
    logFromWindow('error', 'Unhandled: Error: bad password=hunter2 at https://cloud.example.com/a?b=c')
    const text = read()
    for (const secret of ['hunter2', 't0k3n', 'YWxpY2U6', 'offer', 'b=c']) expect(text).not.toContain(secret)
    expect(text).toContain(
      '[window] Unhandled: Error: bad password=<redacted> at https://cloud.example.com/a?<redacted>'
    )
  })

  it('cuts an endless entry, and sets in what follows a line break', () => {
    const entry = formatEntry('info', 'main', ['x'.repeat(20_000)])
    expect(entry.length).toBeLessThan(8200)
    expect(formatEntry('error', 'window', ['one\ntwo'], new Date(0))).toBe(
      '1970-01-01T00:00:00.000Z ERROR [window] one\n    two\n'
    )
  })

  it('keeps five files of a megabyte at most, dropping the oldest', () => {
    const line = 'y'.repeat(7000)
    for (let i = 0; i < 1000; i++) log('info', 'main', `${i} ${line}`)
    const files = readdirSync(join(dir, 'logs')).sort()
    expect(files).toEqual(['hubbub.1.log', 'hubbub.2.log', 'hubbub.3.log', 'hubbub.4.log', 'hubbub.log'])
    for (const f of files) expect(statSync(join(dir, 'logs', f)).size).toBeLessThanOrEqual(1024 * 1024)
    expect(read().includes('[main] 999 y')).toBe(true)
    // The first ones are gone
    expect(files.some((f) => read(f).includes('[main] 0 y'))).toBe(false)
  }, 60_000)

  it('gives the newest entries, in order and in whole lines', () => {
    const recent = recentLog(20_000)
    expect(recent.length).toBeLessThanOrEqual(20_000)
    expect(recent).toMatch(/^\d{4}-/)
    expect(recent.trimEnd().endsWith('y')).toBe(true)
    expect(recent.includes('[main] 999 y')).toBe(true)
    expect(recent.indexOf('[main] 998 y')).toBeLessThan(recent.indexOf('[main] 999 y'))
  })

  it('drops what a window reports beyond 120 a minute', () => {
    for (let i = 0; i < 500; i++) logFromWindow('error', `flood ${i}`, 1_000_000)
    const text = read()
    expect(text.includes('flood 119')).toBe(true)
    expect(text.includes('flood 120')).toBe(false)
    expect(text.match(/leaving the rest out/g)).toHaveLength(1)
    logFromWindow('error', 'after a while', 1_070_000)
    expect(read().includes('after a while')).toBe(true)
    logFromWindow('error', { not: 'text' })
  })
})
