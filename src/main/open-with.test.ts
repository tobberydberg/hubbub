import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

// Opening Hubbub's own files in an app the window names: only an app the system listed for the file's
// kind, else the default app. The system (osascript, open) and Electron are stand-ins here.

const dir = mkdtempSync(join(tmpdir(), 'hubbub-open-with-'))
const openPath = vi.fn<(path: string) => Promise<string>>(() => Promise.resolve(''))
vi.mock('electron', () => ({
  app: {
    getPath: () => dir,
    isPackaged: true,
    getFileIcon: () => Promise.resolve({ isEmpty: () => false, toDataURL: () => 'data:image/png;base64,AA' })
  },
  shell: { openPath: (p: string) => openPath(p) }
}))
const calls: { cmd: string; args: string[] }[] = []
let listing = JSON.stringify([
  { path: '/Applications/Microsoft Word.app', name: 'Microsoft Word', default: true },
  { path: '/Applications/LibreOffice.app', name: 'LibreOffice', default: false }
])
let failOpen = false
vi.mock('node:child_process', () => ({
  execFile: (
    cmd: string,
    args: string[],
    _opts: unknown,
    done: (err: Error | null, stdout: string) => void
  ) => {
    calls.push({ cmd, args })
    if (cmd === 'osascript') done(null, listing)
    else if (cmd === 'open') done(failOpen ? new Error('no') : null, '')
    else done(new Error('unknown'), '')
  }
}))

const realPlatform = process.platform
Object.defineProperty(process, 'platform', { value: 'darwin' })
afterAll(() => Object.defineProperty(process, 'platform', { value: realPlatform }))
const { appsFor, openIn, refreshApps } = await import('./open-with')

beforeEach(() => {
  calls.length = 0
  openPath.mockClear()
  failOpen = false
  refreshApps()
})

describe('the apps for a kind of file', () => {
  it('as the system lists them, the default first, with their icons; kept until refreshed', async () => {
    const apps = await appsFor('docx')
    expect(apps.map((a) => [a.name, a.isDefault])).toEqual([
      ['Microsoft Word', true],
      ['LibreOffice', false]
    ])
    expect(apps[1].icon).toMatch(/^data:image/)
    await appsFor('DOCX')
    expect(calls.filter((c) => c.cmd === 'osascript')).toHaveLength(1)
    refreshApps()
    await appsFor('docx')
    expect(calls.filter((c) => c.cmd === 'osascript')).toHaveLength(2)
  })
  it('none for programs, scripts and what isn’t an extension', async () => {
    expect(await appsFor('exe')).toEqual([])
    expect(await appsFor('sh')).toEqual([])
    expect(await appsFor('../x')).toEqual([])
    expect(calls).toHaveLength(0)
  })
  it('none when the system can’t tell', async () => {
    listing = 'execution error'
    expect(await appsFor('pdf')).toEqual([])
    listing = JSON.stringify([
      { path: '/Applications/Microsoft Word.app', name: 'Microsoft Word', default: true },
      { path: '/Applications/LibreOffice.app', name: 'LibreOffice', default: false }
    ])
  })
})

describe('opening in an app', () => {
  const file = join(dir, 'Opened files', 'x', 'Report.docx')

  it('in the app chosen, when the system lists it for the kind', async () => {
    expect(await openIn(file, '/Applications/LibreOffice.app')).toBe('LibreOffice')
    expect(calls.at(-1)).toEqual({ cmd: 'open', args: ['-a', '/Applications/LibreOffice.app', file] })
    expect(openPath).not.toHaveBeenCalled()
  })
  it('an app the system doesn’t list for it: the default app instead, nothing else started', async () => {
    expect(await openIn(file, '/Applications/Utilities/Terminal.app')).toBeNull()
    expect(await openIn(file, '/bin/sh')).toBeNull()
    expect(calls.some((c) => c.cmd === 'open')).toBe(false)
    expect(openPath).toHaveBeenCalledTimes(2)
  })
  it('the default app when none is chosen, or when the chosen one fails', async () => {
    expect(await openIn(file)).toBeNull()
    failOpen = true
    expect(await openIn(file, '/Applications/LibreOffice.app')).toBeNull()
    expect(openPath).toHaveBeenCalledTimes(2)
  })
  it('says why when the default app can’t open it either', async () => {
    openPath.mockResolvedValueOnce('No application')
    await expect(openIn(file)).rejects.toThrow('No application')
  })
})

describe('in the automated checks', () => {
  it('listed in a file rather than opened', async () => {
    vi.resetModules()
    const log = join(dir, 'opened.log')
    process.env.HUBBUB_TEST_OPEN_LOG = log
    const electron = await import('electron')
    ;(electron.app as { isPackaged: boolean }).isPackaged = false
    const fresh = await import('./open-with')
    await fresh.openIn('/x/a.docx', '/Applications/LibreOffice.app')
    await fresh.openIn('/x/b.docx')
    expect(readFileSync(log, 'utf8')).toBe('/x/a.docx\twith LibreOffice\n/x/b.docx\n')
    expect(calls.some((c) => c.cmd === 'open')).toBe(false)
    delete process.env.HUBBUB_TEST_OPEN_LOG
  })
})
