import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

// Files opened in the computer's own app: a fake server (its fetch, uploads and versions), Electron's
// shell and the temporary folder in a folder of the test's own.

const dir = mkdtempSync(join(tmpdir(), 'hubbub-outside-'))
const openPath = vi.fn<(path: string) => Promise<string>>()
const appOn = vi.fn()
vi.mock('electron', () => ({
  app: {
    getPath: () => dir,
    on: (...args: unknown[]) => appOn(...args),
    getPreferredSystemLanguages: () => ['en']
  },
  shell: { openPath: (p: string) => openPath(p) }
}))

/** The server's file: its content and version */
const server = { body: 'v1 content', etag: '"v1"' as string | null, status: 200 }
const fetches: { url: string; init: RequestInit }[] = []
const upload =
  vi.fn<
    (
      creds: unknown,
      userId: string,
      path: string,
      data: ArrayBuffer,
      mime?: string,
      opts?: { ifMatch?: string }
    ) => Promise<{ ok: boolean; status: number; etag?: string | null; error?: string }>
  >()
vi.mock('./http', () => ({
  accountSession: () => ({
    fetch: (url: string, init: RequestInit) => {
      fetches.push({ url, init })
      return Promise.resolve(
        new Response(server.status === 200 ? server.body : null, {
          status: server.status,
          headers: { 'Content-Type': 'application/vnd.ms-powerpoint; charset=x' }
        })
      )
    }
  }),
  authHeaders: () => ({ Authorization: 'Basic secret' }),
  davUpload: (...args: Parameters<typeof upload>) => upload(...args)
}))
const fileEtag = vi.fn(() => Promise.resolve(server.etag))
vi.mock('./files', async (original) => ({
  ...(await original<typeof import('./files')>()),
  fileEtag: () => fileEtag()
}))
const execFile = vi.fn()
vi.mock('node:child_process', () => ({ execFile: (...args: unknown[]) => execFile(...args) }))

const creds = { id: 'acc', serverUrl: 'https://cloud.example.com', loginName: 'anna', appPassword: 'pw' }
const sent: unknown[][] = []
const win = { webContents: { send: (...args: unknown[]) => sent.push(args) } }
const root = join(dir, 'Opened files')
const platform = process.platform
const setPlatform = (p: string): void => void Object.defineProperty(process, 'platform', { value: p })

/** The module afresh, as Hubbub starting */
async function start(): Promise<typeof import('./files-outside')> {
  vi.resetModules()
  const m = await import('./files-outside')
  await m.initFilesOutside(
    () => win as never,
    (id) => (id === 'acc' ? { creds, userId: 'anna' } : null)
  )
  return m
}

const opened = (): string => openPath.mock.calls[openPath.mock.calls.length - 1][0]
const lastList = (): { id: string; edited: boolean; remotePath: string; name: string }[] =>
  sent.filter((s) => s[0] === 'filesOutside:changed').pop()?.[1] as never

beforeEach(() => {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  Object.assign(server, { body: 'v1 content', etag: '"v1"', status: 200 })
  fetches.length = 0
  sent.length = 0
  openPath.mockReset().mockResolvedValue('')
  upload.mockReset()
  execFile.mockReset()
  setPlatform('linux')
})
afterAll(() => {
  setPlatform(platform)
  rmSync(dir, { recursive: true, force: true })
})

describe('opening a file in the computer’s app', () => {
  it('opens a copy in a private folder of its own, under the file’s name, and says what it opened', async () => {
    const m = await start()
    expect(await m.openOutside('acc', '/Talks/Deck.pptx', 'Deck.pptx')).toEqual({ app: null, edited: false })
    const path = opened()
    expect(basename(path)).toBe('Deck.pptx')
    expect(dirname(dirname(path))).toBe(root)
    expect(readFileSync(path, 'utf8')).toBe('v1 content')
    // Windows has no such modes (the test pretends to be on Linux, so the real system is asked)
    if (platform !== 'win32') {
      expect(statSync(path).mode & 0o777).toBe(0o600)
      expect(statSync(dirname(path)).mode & 0o777).toBe(0o700)
    }
    // From the user's own files, signed in, never an old answer from the cache
    expect(fetches[0].url).toBe('https://cloud.example.com/remote.php/dav/files/anna/Talks/Deck.pptx')
    expect(fetches[0].init.headers).toMatchObject({
      Authorization: 'Basic secret',
      'Cache-Control': 'no-cache'
    })
    expect(lastList()).toEqual([expect.objectContaining({ name: 'Deck.pptx', edited: false })])
  })

  it('never opens programs, scripts or documents with macros, and says why', async () => {
    const m = await start()
    for (const name of [
      'setup.exe',
      'run.sh',
      'Tool.app',
      'x.command',
      'a.bat',
      'a.js',
      'Budget.xlsm',
      'README'
    ])
      await expect(m.openOutside('acc', `/${name}`, name), name).rejects.toThrow(/could run code/)
    // Windows drops dots and spaces at the end: not a way round it
    await expect(m.openOutside('acc', '/a.exe. ', 'a.exe. ')).rejects.toThrow(/could run code/)
    expect(fetches).toHaveLength(0)
    expect(openPath).not.toHaveBeenCalled()
  })

  it('keeps a name from the server inside its folder', async () => {
    const m = await start()
    await m.openOutside('acc', '/x/Deck.pptx', '../../Library/a:b?.pptx')
    expect(dirname(dirname(opened()))).toBe(root)
    expect(basename(opened())).toBe('a_b_.pptx')
    // A path that climbs out of the user's files isn't fetched
    await expect(m.openOutside('acc', '/../other/Deck.pptx', 'Deck.pptx')).rejects.toThrow('Invalid path')
  })

  it('takes the copy away again when the system can’t open it', async () => {
    const m = await start()
    openPath.mockResolvedValueOnce('No application knows how to open it')
    await expect(m.openOutside('acc', '/Deck.pptx', 'Deck.pptx')).rejects.toThrow('No application')
    expect(m.listOutside()).toEqual([])
    expect(readdirSync(root)).toEqual([])
  })

  it('says when the file isn’t there', async () => {
    const m = await start()
    server.status = 404
    await expect(m.openOutside('acc', '/Gone.pptx', 'Gone.pptx')).rejects.toThrow(
      /isn’t in your Nextcloud files/
    )
    await expect(m.openOutside('other', '/Gone.pptx', 'Gone.pptx')).rejects.toThrow('Unknown account')
  })

  it('opens the same copy again while the server has the same version, else the server’s new one', async () => {
    const m = await start()
    await m.openOutside('acc', '/Deck.pptx', 'Deck.pptx')
    const first = opened()
    await m.openOutside('acc', '/Deck.pptx', 'Deck.pptx')
    expect(opened()).toBe(first)
    expect(fetches).toHaveLength(1)
    // Someone saved a new version: that one, and the old copy goes
    Object.assign(server, { body: 'v2 content', etag: '"v2"' })
    await m.openOutside('acc', '/Deck.pptx', 'Deck.pptx')
    expect(opened()).not.toBe(first)
    expect(readFileSync(opened(), 'utf8')).toBe('v2 content')
    expect(existsSync(first)).toBe(false)
    expect(m.listOutside()).toHaveLength(1)
  })

  it('opens a copy with changes not saved yet again, rather than the server’s', async () => {
    const m = await start()
    await m.openOutside('acc', '/Deck.pptx', 'Deck.pptx')
    const first = opened()
    writeFileSync(first, 'my changes')
    Object.assign(server, { body: 'v2 content', etag: '"v2"' })
    expect(await m.openOutside('acc', '/Deck.pptx', 'Deck.pptx')).toEqual({ app: null, edited: true })
    expect(opened()).toBe(first)
    expect(readFileSync(first, 'utf8')).toBe('my changes')
  })

  it('opens a file once when asked twice at the same time', async () => {
    const m = await start()
    const [a, b] = await Promise.all([
      m.openOutside('acc', '/Deck.pptx', 'Deck.pptx'),
      m.openOutside('acc', '/Deck.pptx', 'Deck.pptx')
    ])
    expect(a).toBe(b)
    expect(fetches).toHaveLength(1)
  })
})

describe('changes made in the other app', () => {
  it('tells when the copy changed, and not when it was saved unchanged', async () => {
    const m = await start()
    await m.openOutside('acc', '/Deck.pptx', 'Deck.pptx')
    const id = m.listOutside()[0].id
    // Saved without a change (a new time only)
    writeFileSync(opened(), 'v1 content')
    await m.checkCopies()
    expect(m.listOutside()[0].edited).toBe(false)
    writeFileSync(opened(), 'my changes!')
    await m.checkCopy(id)
    expect(lastList()[0].edited).toBe(true)
    // And back as it was: nothing to save
    writeFileSync(opened(), 'v1 content')
    await m.checkCopy(id)
    expect(m.listOutside()[0].edited).toBe(false)
  })

  it('sees the copy saved by the other app on its own, as it replaces the file', async () => {
    const m = await start()
    await m.openOutside('acc', '/Deck.pptx', 'Deck.pptx')
    // As apps save: a new file put in place of the old one
    writeFileSync(`${opened()}.tmp`, 'saved in the app')
    renameSync(`${opened()}.tmp`, opened())
    // The watcher's event can take a while on a busy machine (CI, many processes): wait generously
    await vi.waitFor(() => expect(lastList()[0].edited).toBe(true), { timeout: 20_000, interval: 100 })
    m.quitFilesOutside()
  }, 30_000)

  it('saves them as a new version, only over the version the copy was made from', async () => {
    const m = await start()
    await m.openOutside('acc', '/Talks/Deck.pptx', 'Deck.pptx')
    const id = m.listOutside()[0].id
    writeFileSync(opened(), 'my changes')
    await m.checkCopy(id)
    upload.mockResolvedValueOnce({ ok: true, status: 204, etag: '"v2"' })
    expect(await m.saveOutside(id)).toEqual({ status: 'saved' })
    const [, userId, path, data, mime, opts] = upload.mock.calls[0]
    expect([userId, path, Buffer.from(data).toString(), mime, opts]).toEqual([
      'anna',
      '/Talks/Deck.pptx',
      'my changes',
      'application/vnd.ms-powerpoint',
      { ifMatch: '"v1"' }
    ])
    expect(m.listOutside()[0].edited).toBe(false)
    // The next save goes over the version just saved
    writeFileSync(opened(), 'more changes')
    await m.checkCopy(id)
    upload.mockResolvedValueOnce({ ok: true, status: 204 })
    server.etag = '"v3"'
    await m.saveOutside(id)
    expect(upload.mock.calls[1][5]).toEqual({ ifMatch: '"v2"' })
    // Without a version from the answer, the server is asked
    writeFileSync(opened(), 'even more')
    await m.checkCopy(id)
    upload.mockResolvedValueOnce({ ok: true, status: 204 })
    await m.saveOutside(id)
    expect(upload.mock.calls[2][5]).toEqual({ ifMatch: '"v3"' })
  })

  it('never overwrites a version someone saved meanwhile: it asks, and can save a copy next to it', async () => {
    const m = await start()
    await m.openOutside('acc', '/Talks/Deck.pptx', 'Deck.pptx')
    const id = m.listOutside()[0].id
    writeFileSync(opened(), 'my changes')
    await m.checkCopy(id)
    upload.mockResolvedValueOnce({ ok: false, status: 412 })
    expect(await m.saveOutside(id)).toEqual({ status: 'conflict' })
    expect(m.listOutside()[0].edited).toBe(true)
    // "Deck (edited copy).pptx" is taken: the next free one
    upload
      .mockResolvedValueOnce({ ok: false, status: 412 })
      .mockResolvedValueOnce({ ok: true, status: 201, etag: '"c1"' })
    expect(await m.saveOutside(id, true)).toEqual({ status: 'saved', savedAs: 'Deck (edited copy 2).pptx' })
    expect(upload.mock.calls.slice(1).map((c) => [c[2], c[5]])).toEqual([
      ['/Talks/Deck (edited copy).pptx', undefined],
      ['/Talks/Deck (edited copy 2).pptx', undefined]
    ])
    // Saves after that go to the copy
    expect(m.listOutside()[0]).toMatchObject({
      remotePath: '/Talks/Deck (edited copy 2).pptx',
      edited: false
    })
  })

  it('doesn’t overwrite when the version it was made from isn’t known', async () => {
    const m = await start()
    server.etag = null
    await m.openOutside('acc', '/Deck.pptx', 'Deck.pptx')
    writeFileSync(opened(), 'my changes')
    expect(await m.saveOutside(m.listOutside()[0].id)).toEqual({ status: 'conflict' })
    expect(upload).not.toHaveBeenCalled()
  })

  it('says when the file is gone, locked, or the save failed otherwise', async () => {
    const m = await start()
    await m.openOutside('acc', '/Deck.pptx', 'Deck.pptx')
    const id = m.listOutside()[0].id
    upload.mockResolvedValueOnce({ ok: false, status: 404 })
    expect(await m.saveOutside(id)).toEqual({ status: 'gone' })
    upload.mockResolvedValueOnce({ ok: false, status: 423 })
    await expect(m.saveOutside(id)).rejects.toThrow(/locked/)
    upload.mockResolvedValueOnce({ ok: false, status: 403 })
    await expect(m.saveOutside(id)).rejects.toThrow(/may not change/)
    upload.mockResolvedValueOnce({ ok: false, status: 507 })
    await expect(m.saveOutside(id)).rejects.toThrow(/no space/)
    upload.mockResolvedValueOnce({ ok: false, status: 500, error: 'Upload failed (HTTP 500)' })
    await expect(m.saveOutside(id)).rejects.toThrow('HTTP 500')
    upload.mockResolvedValueOnce({ ok: false, status: 502 })
    await expect(m.saveOutside(id)).rejects.toThrow('HTTP 502')
    await expect(m.saveOutside('nope')).rejects.toThrow(/isn’t there/)
  })

  it('throws a copy and its changes away when asked', async () => {
    const m = await start()
    await m.openOutside('acc', '/Deck.pptx', 'Deck.pptx')
    const path = opened()
    await m.discardOutside(m.listOutside()[0].id)
    await m.discardOutside('nope')
    expect(existsSync(dirname(path))).toBe(false)
    expect(m.listOutside()).toEqual([])
  })
})

describe('when Hubbub quits and starts', () => {
  it('takes away copies without changes, and offers those with changes again', async () => {
    const m = await start()
    await m.openOutside('acc', '/Same.pptx', 'Same.pptx')
    const same = opened()
    await m.openOutside('acc', '/Changed.pptx', 'Changed.pptx')
    const changedPath = opened()
    writeFileSync(changedPath, 'my changes')
    // Not looked at yet when Hubbub quits: kept all the same
    m.quitFilesOutside()
    expect(existsSync(same)).toBe(false)
    expect(existsSync(changedPath)).toBe(true)
    // Something left from before (Hubbub stopped while a file came)
    mkdirSync(join(root, 'leftover'))
    const again = await start()
    expect(again.listOutside()).toEqual([expect.objectContaining({ name: 'Changed.pptx', edited: true })])
    expect(readdirSync(root)).toEqual([dirname(changedPath).split(/[\\/]/).pop()])
    expect(appOn).toHaveBeenCalledWith('browser-window-focus', expect.any(Function))
    // Saved now, quitting takes it away
    upload.mockResolvedValueOnce({ ok: true, status: 204, etag: '"v2"' })
    await again.saveOutside(again.listOutside()[0].id)
    again.quitFilesOutside()
    expect(existsSync(changedPath)).toBe(false)
  })

  it('ignores a list that points elsewhere', async () => {
    mkdirSync(join(dir, 'elsewhere'), { recursive: true })
    writeFileSync(join(dir, 'elsewhere', 'a.pptx'), 'x')
    writeFileSync(
      join(dir, 'files-outside.json'),
      JSON.stringify([
        { id: '1', dir: join(dir, 'elsewhere'), name: 'a.pptx', base: 'y' },
        { id: '2', dir: join(root, '00000000-0000-0000-0000-000000000000'), name: '../a.pptx', base: 'y' },
        null
      ])
    )
    const m = await start()
    expect(m.listOutside()).toEqual([])
    expect(existsSync(join(dir, 'elsewhere', 'a.pptx'))).toBe(true)
  })
})

describe('the default app’s name', () => {
  it('is told on macOS, by the kind of file, once', async () => {
    setPlatform('darwin')
    const m = await start()
    execFile.mockImplementation((_cmd, _args, _opts, cb: (e: Error | null, out: string) => void) =>
      cb(null, 'Keynote.app\n')
    )
    expect(await m.defaultAppName('KEY')).toBe('Keynote')
    expect(await m.defaultAppName('key')).toBe('Keynote')
    expect(execFile).toHaveBeenCalledTimes(1)
    const [cmd, args] = execFile.mock.calls[0]
    expect(cmd).toBe('osascript')
    expect(args[args.length - 1]).toBe(join(root, 'probe', 'file.key'))
    // Opening tells it too
    expect((await m.openOutside('acc', '/Talk.key', 'Talk.key')).app).toBe('Keynote')
  })

  it('is null when it can’t be told', async () => {
    setPlatform('darwin')
    const m = await start()
    execFile.mockImplementationOnce((_c, _a, _o, cb: (e: Error | null, out: string) => void) =>
      cb(null, '\n')
    )
    expect(await m.defaultAppName('pdf')).toBeNull()
    execFile.mockImplementationOnce((_c, _a, _o, cb: (e: Error | null, out: string) => void) =>
      cb(new Error('no'), '')
    )
    expect(await m.defaultAppName('png')).toBeNull()
    // Programs, nonsense, and other systems: never asked
    for (const ext of ['exe', '../x', '']) expect(await m.defaultAppName(ext)).toBeNull()
    setPlatform('win32')
    expect(await m.defaultAppName('docx')).toBeNull()
    expect(execFile).toHaveBeenCalledTimes(2)
  })
})
