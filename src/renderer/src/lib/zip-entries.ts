import { unzipSync } from 'fflate'

// What's in a zip file, for the file viewer: its entries as folders and files, and which of them can be
// extracted into a folder of yours. A zip is someone else's: an entry whose name would land outside the
// folder (a way up, "..", or a path from the top, "/x" or "C:\x") is never extracted, and neither is more
// than a set number of files or bytes in all.

export interface ZipEntry {
  /** Its name in the zip, as written there */
  name: string
  /** Bytes, unpacked */
  size: number
  folder: boolean
}

/**
 * The path an entry is extracted to, under the folder (folders without the trailing slash), or null for
 * one that isn't safe: absolute, with a way up, or with characters no file name has
 */
export function safeEntryPath(name: string): string | null {
  if (!name || name.includes('\0')) return null
  const forward = name.replace(/\\/g, '/')
  if (forward.startsWith('/') || /^[a-z]:/i.test(forward)) return null
  const parts = forward.split('/').filter((p) => p !== '' && p !== '.')
  if (!parts.length || parts.some((p) => p === '..')) return null
  return parts.join('/')
}

/** Files macOS's Archive Utility adds that nobody means to extract */
const JUNK = /(^|\/)(__MACOSX(\/|$)|\.DS_Store$)/

export interface ZipNode {
  name: string
  /** Its path in the zip, made safe (the name as written when it isn't safe) */
  path: string
  folder: boolean
  /** Bytes; a folder's, all that's in it */
  size: number
  /** A folder's files, all the way down */
  files: number
  children: ZipNode[]
  /** Not extracted: its name would leave the folder */
  unsafe?: boolean
}

/** The entries as a tree: folders first, then files, each by name; folders that weren't listed added */
export function zipTree(entries: ZipEntry[]): ZipNode[] {
  const root: ZipNode = { name: '', path: '', folder: true, size: 0, files: 0, children: [] }
  const folders = new Map<string, ZipNode>([['', root]])
  const folderAt = (path: string): ZipNode => {
    const known = folders.get(path)
    if (known) return known
    const cut = path.lastIndexOf('/')
    const parent = folderAt(cut === -1 ? '' : path.slice(0, cut))
    const node: ZipNode = { name: path.slice(cut + 1), path, folder: true, size: 0, files: 0, children: [] }
    parent.children.push(node)
    folders.set(path, node)
    return node
  }
  for (const e of entries) {
    if (JUNK.test(e.name)) continue
    const safe = safeEntryPath(e.name)
    if (!safe) {
      root.children.push({
        name: e.name,
        path: e.name,
        folder: e.folder,
        size: e.size,
        files: 0,
        children: [],
        unsafe: true
      })
      continue
    }
    if (e.folder || e.name.endsWith('/')) {
      folderAt(safe)
      continue
    }
    const cut = safe.lastIndexOf('/')
    const parent = folderAt(cut === -1 ? '' : safe.slice(0, cut))
    parent.children.push({
      name: safe.slice(cut + 1),
      path: safe,
      folder: false,
      size: e.size,
      files: 0,
      children: []
    })
  }
  const total = (n: ZipNode): void => {
    for (const c of n.children) {
      if (c.folder) total(c)
      if (c.unsafe) continue
      n.size += c.size
      n.files += c.folder ? c.files : 1
    }
    n.children.sort(
      (a, b) =>
        Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name, undefined, { numeric: true })
    )
  }
  total(root)
  return root.children
}

export interface ExtractPlan {
  /** Folders to make, parents first */
  folders: string[]
  /** Files to write: the entry's name in the zip, and where under the folder */
  files: { entry: string; path: string; size: number }[]
  /** Entries left out: their names would leave the folder */
  unsafe: string[]
  /** Why nothing is extracted: too many files, or too many bytes in all */
  refused?: 'tooMany' | 'tooLarge'
}

export const EXTRACT_MAX_FILES = 500
export const EXTRACT_MAX_BYTES = 500 * 1024 * 1024

/** What extracting the zip into a folder would do; nothing at all when it's more than the caps */
export function extractPlan(
  entries: ZipEntry[],
  caps: { maxFiles: number; maxBytes: number } = { maxFiles: EXTRACT_MAX_FILES, maxBytes: EXTRACT_MAX_BYTES }
): ExtractPlan {
  const folders = new Set<string>()
  const files: ExtractPlan['files'] = []
  const unsafe: string[] = []
  const taken = new Set<string>()
  for (const e of entries) {
    if (JUNK.test(e.name)) continue
    const path = safeEntryPath(e.name)
    if (!path) {
      unsafe.push(e.name)
      continue
    }
    const parts = path.split('/')
    const dirs = e.folder || e.name.endsWith('/') ? parts.length : parts.length - 1
    for (let i = 1; i <= dirs; i++) folders.add(parts.slice(0, i).join('/'))
    if (e.folder || e.name.endsWith('/') || taken.has(path)) continue
    taken.add(path)
    files.push({ entry: e.name, path, size: e.size })
  }
  const plan: ExtractPlan = {
    folders: [...folders].sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b)),
    files,
    unsafe
  }
  if (files.length > caps.maxFiles) return { ...plan, folders: [], files: [], refused: 'tooMany' }
  if (files.reduce((n, f) => n + f.size, 0) > caps.maxBytes)
    return { ...plan, folders: [], files: [], refused: 'tooLarge' }
  return plan
}

/** A zip's entries, read from its list of contents (nothing is unpacked); throws when it isn't a zip */
export function listZip(data: Uint8Array): ZipEntry[] {
  const entries: ZipEntry[] = []
  unzipSync(data, {
    filter: (f) => {
      entries.push({ name: f.name, size: f.originalSize, folder: f.name.endsWith('/') })
      return false
    }
  })
  return entries
}

/**
 * Unpacks one entry, to the size the zip says it is (never more); null when it unpacks to another size or
 * isn't there
 */
export function unpackEntry(data: Uint8Array, name: string, size: number): Uint8Array | null {
  const out = unzipSync(data, { filter: (f) => f.name === name && f.originalSize === size })[name]
  return out && out.length === size ? out : null
}
