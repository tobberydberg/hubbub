import { app, shell } from 'electron'
import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { OpenApp } from '@shared/ipc'
import { opensInApp } from '@shared/open-file'
import {
  applicationDirs,
  desktopCandidates,
  exeName,
  expandEnv,
  linuxMime,
  openWithListOf,
  parseDesktopEntry,
  parseGioMime,
  parseMacApps,
  parseRegSubkeys,
  parseRegValues,
  windowsCommand,
  type ListedApp
} from './open-with-parse'

// The apps on this computer that open a kind of file (Word, Pages, LibreOffice, …), as the system lists
// them, and opening one of Hubbub's own copies (a file from Files, a mail's attachment) in one of them.
// macOS asks LaunchServices (through osascript, no native module), Windows the registry (reg), Linux
// gio and the .desktop files. The lists are kept (they rarely change) until Settings asks again.
//
// The window only ever names an app by the id from such a list, and the file is never the window's: an
// app that isn't on the system's list for the file's kind (taken away, or never there) opens nothing of
// its own: the file opens in the default app instead. Anything that fails does the same.

/** How an app is started with a file */
type Launch =
  | { kind: 'mac'; path: string }
  | { kind: 'win'; command: string }
  | { kind: 'linux'; desktop: string; id: string }

interface Entry {
  app: OpenApp
  launch: Launch
}

const lists = new Map<string, Promise<Entry[]>>()

const run = (cmd: string, args: string[], timeout = 4000): Promise<string> =>
  new Promise((resolve, reject) =>
    execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) =>
      err ? reject(err) : resolve(String(stdout))
    )
  )

const validExt = (ext: string): boolean => /^[a-z0-9]{1,12}$/.test(ext) && opensInApp(`file.${ext}`)

/** The apps this computer lists for files with this extension, the default first; [] when it can't tell */
export async function appsFor(ext: string): Promise<OpenApp[]> {
  return (await entriesFor(String(ext).toLowerCase())).map((e) => e.app)
}

/** Forgets the lists, so they're asked again (Settings opened: an app may have come or gone) */
export function refreshApps(): void {
  lists.clear()
}

function entriesFor(ext: string): Promise<Entry[]> {
  if (!validExt(ext)) return Promise.resolve([])
  let list = lists.get(ext)
  if (!list) {
    list = listApps(ext).catch((err) => {
      console.warn('[open-with] listing apps for', ext, err)
      return []
    })
    lists.set(ext, list)
  }
  return list
}

async function listApps(ext: string): Promise<Entry[]> {
  const entries =
    process.platform === 'darwin'
      ? await macApps(ext)
      : process.platform === 'win32'
        ? await windowsApps(ext)
        : process.platform === 'linux'
          ? await linuxApps(ext)
          : []
  // The default first, then by name
  return entries.sort(
    (a, b) => Number(!!b.app.isDefault) - Number(!!a.app.isDefault) || a.app.name.localeCompare(b.app.name)
  )
}

/** An app's icon, small, as a data: URL; none when the system has none */
async function iconOf(path: string): Promise<string | undefined> {
  try {
    const icon = await app.getFileIcon(path, { size: 'normal' })
    return icon.isEmpty() ? undefined : icon.toDataURL()
  } catch {
    return undefined
  }
}

/** An empty file of the kind, in Hubbub's own folder: the system goes by its extension */
async function probe(ext: string): Promise<string> {
  const dir = join(app.getPath('userData'), 'Opened files', 'probe')
  await fs.mkdir(dir, { recursive: true, mode: 0o700 })
  const path = join(dir, `file.${ext}`)
  await fs.writeFile(path, '')
  return path
}

// macOS

const MAC_SCRIPT = `ObjC.import('AppKit');
function run(argv) {
  const ws = $.NSWorkspace.sharedWorkspace;
  const url = $.NSURL.fileURLWithPath(argv[0]);
  const def = ws.URLForApplicationToOpenURL(url);
  const defPath = def && !def.isNil() ? ObjC.unwrap(def.path) : '';
  const list = ws.URLsForApplicationsToOpenURL(url);
  const out = [];
  for (let i = 0; i < (list ? list.count : 0); i++) {
    const p = ObjC.unwrap(list.objectAtIndex(i).path);
    out.push({ path: p, name: ObjC.unwrap($.NSFileManager.defaultManager.displayNameAtPath(p)), default: p === defPath });
  }
  return JSON.stringify(out);
}`

async function macApps(ext: string): Promise<Entry[]> {
  const out = await run('osascript', ['-l', 'JavaScript', '-e', MAC_SCRIPT, await probe(ext)])
  return Promise.all(
    parseMacApps(out).map(async (a: ListedApp) => ({
      app: { id: a.id, name: a.name, isDefault: a.isDefault, icon: await iconOf(a.id) },
      launch: { kind: 'mac' as const, path: a.id }
    }))
  )
}

// Windows

const reg = (key: string, ...args: string[]): Promise<string> =>
  run('reg', ['query', key, ...args]).catch(() => '')

async function windowsApps(ext: string): Promise<Entry[]> {
  const fileExts = `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.${ext}`
  const [own, progids, userProgids, userList, list, choice, mui] = await Promise.all([
    reg(`HKCR\\.${ext}`, '/ve'),
    reg(`HKCR\\.${ext}\\OpenWithProgids`),
    reg(`${fileExts}\\OpenWithProgids`),
    reg(`${fileExts}\\OpenWithList`),
    reg(`HKCR\\.${ext}\\OpenWithList`),
    reg(`${fileExts}\\UserChoice`, '/v', 'ProgId'),
    reg('HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\Shell\\MuiCache')
  ])
  const defaultProgid = parseRegValues(choice).get('ProgId')?.data || parseRegValues(own).get('')?.data || ''
  const names = parseRegValues(mui)
  const progidNames = new Set(
    [defaultProgid, ...parseRegValues(progids).keys(), ...parseRegValues(userProgids).keys()].filter(Boolean)
  )
  const exes = new Set([
    ...openWithListOf(parseRegValues(userList)),
    ...parseRegSubkeys(list, `HKEY_CLASSES_ROOT\\.${ext}\\OpenWithList`).filter((e) => /\.exe$/i.test(e))
  ])
  const found: { key: string; command: string; isDefault: boolean; friendly?: string }[] = []
  const commandOf = async (key: string): Promise<string> => {
    const v = parseRegValues(await reg(`HKCR\\${key}\\shell\\open\\command`, '/ve')).get('')
    return v ? (v.type === 'REG_EXPAND_SZ' ? expandEnv(v.data, process.env) : v.data) : ''
  }
  await Promise.all([
    ...[...progidNames].map(async (p) => {
      const command = await commandOf(p)
      if (command) found.push({ key: `progid:${p}`, command, isDefault: p === defaultProgid })
    }),
    ...[...exes].map(async (exe) => {
      const command = await commandOf(`Applications\\${exe}`)
      const friendly = parseRegValues(await reg(`HKCR\\Applications\\${exe}`, '/v', 'FriendlyAppName')).get(
        'FriendlyAppName'
      )?.data
      if (command) found.push({ key: `app:${exe.toLowerCase()}`, command, isDefault: false, friendly })
    })
  ])
  const entries: Entry[] = []
  for (const f of found.sort((a, b) => Number(b.isDefault) - Number(a.isDefault))) {
    const cmd = windowsCommand(f.command, 'file')
    if (!cmd) continue
    // The same program by two names (a ProgID and its .exe): once
    if (
      entries.some(
        (e) =>
          e.launch.kind === 'win' &&
          windowsCommand(e.launch.command, 'file')?.exe.toLowerCase() === cmd.exe.toLowerCase()
      )
    )
      continue
    const name = names.get(`${cmd.exe}.FriendlyAppName`)?.data || f.friendly || exeName(cmd.exe)
    entries.push({
      app: { id: f.key, name: name.slice(0, 80), isDefault: f.isDefault, icon: await iconOf(cmd.exe) },
      launch: { kind: 'win', command: f.command }
    })
  }
  return entries
}

// Linux

async function linuxApps(ext: string): Promise<Entry[]> {
  const mime = linuxMime(ext)
  if (!mime) return []
  let listed = parseGioMime(await run('gio', ['mime', mime]).catch(() => ''))
  if (!listed.apps.length) {
    const def = (await run('xdg-mime', ['query', 'default', mime]).catch(() => '')).trim()
    listed = /^[\w.+-]+\.desktop$/.test(def) ? { default: def, apps: [def] } : { apps: [] }
  }
  const dirs = applicationDirs(process.env, homedir())
  const entries: Entry[] = []
  for (const id of listed.apps) {
    for (const file of desktopCandidates(id, dirs)) {
      const text = await fs.readFile(file, 'utf8').catch(() => null)
      if (text === null) continue
      const entry = parseDesktopEntry(text)
      if (entry && !entry.hidden)
        entries.push({
          app: { id, name: entry.name, isDefault: id === listed.default },
          launch: { kind: 'linux', desktop: file, id }
        })
      break
    }
  }
  return entries
}

// Opening

const extensionOf = (path: string): string => /\.([^./\\]+)$/.exec(path)?.[1]?.toLowerCase() ?? ''

async function start(launch: Launch, path: string): Promise<void> {
  if (launch.kind === 'mac') {
    await run('open', ['-a', launch.path, path], 10_000)
    return
  }
  if (launch.kind === 'win') {
    const cmd = windowsCommand(launch.command, path)
    if (!cmd) throw new Error('No command')
    await new Promise<void>((resolve, reject) => {
      const child = execFile(cmd.exe, cmd.args, { windowsHide: false })
      child.once('error', reject)
      child.once('spawn', () => {
        child.unref()
        resolve()
      })
    })
    return
  }
  try {
    await run('gio', ['launch', launch.desktop, path], 10_000)
  } catch {
    await run('gtk-launch', [launch.id.replace(/\.desktop$/, ''), path], 10_000)
  }
}

/**
 * Opens one of Hubbub's own files: in the app chosen (an id from the system's list for its kind), else in
 * the default app. The app's name when it was the one chosen, null for the default app.
 */
export async function openIn(path: string, appId?: string | null): Promise<string | null> {
  const ext = extensionOf(path)
  const entry = appId ? (await entriesFor(ext)).find((e) => e.app.id === appId) : undefined
  // For the automated checks (development builds only): listed in this file rather than opened
  const testLog = !app.isPackaged && process.env.HUBBUB_TEST_OPEN_LOG
  if (testLog) {
    await fs.appendFile(testLog, `${path}${entry ? `\twith ${entry.app.name}` : ''}\n`)
    return entry?.app.name ?? null
  }
  if (entry) {
    try {
      await start(entry.launch, path)
      return entry.app.name
    } catch (err) {
      console.warn('[open-with] opening in', entry.app.name, err)
    }
  }
  const error = await shell.openPath(path)
  if (error) throw new Error(error)
  return null
}
