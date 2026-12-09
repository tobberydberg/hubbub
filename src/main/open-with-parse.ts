// Reading what the system says about the apps that open a kind of file: the output of osascript on macOS,
// of reg on Windows and of gio on Linux, and the apps' own descriptions (a command line, a .desktop file).
// Only parsing here, so it can be tested on every system; main/open-with.ts asks and opens.

/** An app the system lists for a kind of file, as the system names it */
export interface ListedApp {
  /** macOS: the app's path; Windows: its command line; Linux: its .desktop file's id */
  id: string
  name: string
  isDefault: boolean
}

const clean = (name: unknown): string =>
  typeof name === 'string'
    ? name
        .replace(/\.app$/i, '')
        .replace(/[\r\n\t]/g, ' ')
        .trim()
        .slice(0, 80)
    : ''

/**
 * macOS's own go-betweens for some kinds, by the app they hand the file to: .ics files open in
 * "CalendarFileHandler", which passes them on to Calendar
 */
const MAC_HELPERS: Record<string, string> = { CalendarFileHandler: 'Calendar' }

/** An app's name as people know it */
export const macAppName = (name: string): string => MAC_HELPERS[name] ?? name

/** The apps from the macOS script's JSON ([{path, name, default}]), each once (by path, and by name) */
export function parseMacApps(out: string): ListedApp[] {
  let rows: unknown
  try {
    rows = JSON.parse(out)
  } catch {
    return []
  }
  if (!Array.isArray(rows)) return []
  const apps: ListedApp[] = []
  for (const r of rows as { path?: unknown; name?: unknown; default?: unknown }[]) {
    const path = typeof r?.path === 'string' ? r.path : ''
    const name = macAppName(clean(r?.name))
    // Only an app bundle, by its full path
    if (!path.startsWith('/') || !/\.app\/?$/i.test(path) || !name) continue
    // The same app twice (another copy, or a helper named as the app it hands over to): the first
    if (apps.some((a) => a.id === path || a.name === name)) continue
    apps.push({ id: path, name, isDefault: r.default === true })
  }
  return apps
}

// Windows

/** A registry key's values from `reg query`, by name ('' for the key's default value) */
export function parseRegValues(out: string): Map<string, { type: string; data: string }> {
  const values = new Map<string, { type: string; data: string }>()
  for (const line of out.split(/\r?\n/)) {
    const m = /^ {4}(.+?) {4}(REG_[A-Z_]+)(?: {4}(.*))?$/.exec(line)
    if (!m) continue
    const name = m[1] === '(Default)' || m[1] === '(Standard)' ? '' : m[1]
    values.set(name, { type: m[2], data: (m[3] ?? '').trim() })
  }
  return values
}

/** The subkeys `reg query` lists under a key, by their last part */
export function parseRegSubkeys(out: string, key: string): string[] {
  const prefix = `${key.toLowerCase()}\\`
  return out
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.toLowerCase().startsWith(prefix) && !l.slice(prefix.length).includes('\\'))
    .map((l) => l.slice(prefix.length))
    .filter(Boolean)
}

/** The programs of a FileExts\.ext\OpenWithList key ("a" … "z" name them; MRUList is their order) */
export function openWithListOf(values: Map<string, { data: string }>): string[] {
  return [...values]
    .filter(([name, v]) => /^[a-z]$/i.test(name) && /\.exe$/i.test(v.data))
    .map(([, v]) => v.data)
}

/** %VARIABLES% in a command written as REG_EXPAND_SZ, from the environment (left as they are if unset) */
export function expandEnv(text: string, env: Record<string, string | undefined>): string {
  const lower = new Map(Object.entries(env).map(([k, v]) => [k.toLowerCase(), v]))
  return text.replace(
    /%([A-Za-z_][A-Za-z0-9_()]*)%/g,
    (all, name: string) => lower.get(name.toLowerCase()) ?? all
  )
}

/**
 * An "open" command from the registry as a program and its arguments, the file put where it says (%1, %L,
 * %V); after the others when it doesn't say. Null when it isn't a program's command line.
 */
export function windowsCommand(command: string, file: string): { exe: string; args: string[] } | null {
  const line = command.trim()
  let exe: string
  let rest: string
  if (line.startsWith('"')) {
    const end = line.indexOf('"', 1)
    if (end < 0) return null
    exe = line.slice(1, end)
    rest = line.slice(end + 1)
  } else {
    // Unquoted, a path may have spaces: up to its .exe
    const m = /^(.+?\.exe)(?=\s|$)/i.exec(line)
    if (!m) return null
    exe = m[1]
    rest = line.slice(m[1].length)
  }
  if (!/^[a-z]:\\|^\\\\/i.test(exe) || !/\.exe$/i.test(exe)) return null
  const args: string[] = []
  let placed = false
  for (const token of rest.match(/"[^"]*"|\S+/g) ?? []) {
    const raw = token.startsWith('"') ? token.slice(1, -1) : token
    if (/^%[1lLvV]$/.test(raw)) {
      args.push(file)
      placed = true
    } else if (/^%[\w*~]$/.test(raw)) {
      // Further files, a URL, an item id, a folder or window: none here
      continue
    } else if (/%[1lL]/.test(raw)) {
      args.push(raw.replace(/%[1lL]/g, file))
      placed = true
    } else args.push(raw)
  }
  if (!placed) args.push(file)
  return { exe, args }
}

/** The program's file name, as the fall-back for its name ("soffice") */
export const exeName = (exe: string): string => (exe.split(/[\\/]/).pop() ?? exe).replace(/\.exe$/i, '')

// Linux

/** What `gio mime <type>` says: the default app and the others, as .desktop ids */
export function parseGioMime(out: string): { default?: string; apps: string[] } {
  let def: string | undefined
  const apps: string[] = []
  let inList = false
  for (const line of out.split(/\r?\n/)) {
    const d = /^Default application for .*?:\s*(\S+\.desktop)\s*$/.exec(line)
    if (d) {
      def = d[1]
      continue
    }
    if (/^(Registered|Recommended) applications:/.test(line)) {
      inList = true
      continue
    }
    if (/^\S/.test(line)) inList = false
    const id = line.trim()
    if (inList && /^[\w.+-]+\.desktop$/.test(id) && !apps.includes(id)) apps.push(id)
  }
  if (def && !apps.includes(def)) apps.unshift(def)
  return { default: def, apps }
}

/** A .desktop file's name, and whether it may be shown (Hidden=true: it's been taken away) */
export function parseDesktopEntry(text: string): { name: string; hidden: boolean } | null {
  let inEntry = false
  let name = ''
  let hidden = false
  for (const line of text.split(/\r?\n/)) {
    const group = /^\[(.+)\]\s*$/.exec(line)
    if (group) {
      inEntry = group[1] === 'Desktop Entry'
      continue
    }
    if (!inEntry) continue
    const m = /^([A-Za-z0-9-]+)\s*=\s*(.*)$/.exec(line)
    if (!m) continue
    if (m[1] === 'Name' && !name) name = clean(m[2])
    if (m[1] === 'Hidden' && /^true$/i.test(m[2].trim())) hidden = true
  }
  return name ? { name, hidden } : null
}

/** Where a .desktop id's file may be, in the folders given: "kde4-dolphin.desktop" may be kde4/dolphin.desktop */
export function desktopCandidates(id: string, dirs: string[]): string[] {
  const variants = [id]
  for (let i = id.indexOf('-'); i > 0; i = id.indexOf('-', i + 1))
    variants.push(`${id.slice(0, i)}/${id.slice(i + 1)}`)
  return dirs.flatMap((d) => variants.map((v) => `${d.replace(/\/+$/, '')}/${v}`))
}

/** The folders .desktop files are in, as the XDG base directories say */
export function applicationDirs(env: Record<string, string | undefined>, home: string): string[] {
  const dataHome = env.XDG_DATA_HOME || `${home}/.local/share`
  const dataDirs = (env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':').filter(Boolean)
  return [
    `${dataHome}/applications`,
    ...dataDirs.map((d) => `${d.replace(/\/+$/, '')}/applications`),
    `${home}/.local/share/flatpak/exports/share/applications`,
    '/var/lib/flatpak/exports/share/applications'
  ].filter((d, i, all) => all.indexOf(d) === i)
}

/** The media type the Linux desktop goes by for an extension, for the kinds Hubbub opens outside */
const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  dot: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  dotx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.template',
  odt: 'application/vnd.oasis.opendocument.text',
  ott: 'application/vnd.oasis.opendocument.text-template',
  odg: 'application/vnd.oasis.opendocument.graphics',
  rtf: 'application/rtf',
  xls: 'application/vnd.ms-excel',
  xlt: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xltx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.template',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  ots: 'application/vnd.oasis.opendocument.spreadsheet-template',
  ppt: 'application/vnd.ms-powerpoint',
  pps: 'application/vnd.ms-powerpoint',
  pot: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ppsx: 'application/vnd.openxmlformats-officedocument.presentationml.slideshow',
  potx: 'application/vnd.openxmlformats-officedocument.presentationml.template',
  odp: 'application/vnd.oasis.opendocument.presentation',
  otp: 'application/vnd.oasis.opendocument.presentation-template',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jpe: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  heic: 'image/heic',
  heif: 'image/heif',
  avif: 'image/avif',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/x-wav',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  aif: 'audio/x-aiff',
  aiff: 'audio/x-aiff',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
  webm: 'video/webm',
  avi: 'video/x-msvideo',
  wmv: 'video/x-ms-wmv',
  mpg: 'video/mpeg',
  mpeg: 'video/mpeg',
  ogv: 'video/ogg',
  ics: 'text/calendar',
  vcf: 'text/vcard',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  zip: 'application/zip',
  epub: 'application/epub+zip',
  eml: 'message/rfc822'
}

export const linuxMime = (ext: string): string | undefined => MIME[ext.toLowerCase()]
