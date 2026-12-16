import { t } from '@renderer/i18n'
import { decode, element, text } from './calendars'

// The user's Nextcloud files from WebDAV (PROPFIND, SEARCH, REPORT): for picking files to share and for
// Files in Hubbub.

export interface DavFile {
  /** Path in the user's files, e.g. "/Documents/Plan.pdf" */
  path: string
  name: string
  folder: boolean
  fileId?: string
  mime?: string
  size?: number
  /** ms */
  modified?: number
  hasPreview: boolean
  /** Whether it may be shared on (the share permission, R) */
  shareable: boolean
  favorite?: boolean
  /** Shared by you with others (the kinds of shares: 0 people, 1 groups, 3 links, 10 conversations, …) */
  shareTypes?: number[]
  /** Who it belongs to, when it's someone else's (shared with you) */
  owner?: { id: string; name: string }
  /** What you may do with it: delete (D), rename (N), move (V), add files into a folder (C, K) */
  may?: { delete: boolean; rename: boolean; move: boolean; create: boolean }
}

/** The entries of a folder (not the folder itself), folders first, then by name */
export function parseFolder(xml: string, userId: string): DavFile[] {
  const files = parseEntries(xml, userId)
  // The first response is the folder itself
  const self = files.shift()
  return files
    .filter((f) => f.path !== self?.path)
    .sort(
      (a, b) =>
        Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name, undefined, { numeric: true })
    )
}

/** The files in a WebDAV response, in its order (a search's results, newest first) */
export function parseEntries(xml: string, userId: string): DavFile[] {
  const root = `/remote.php/dav/files/${encodeURIComponent(userId)}`
  const files: DavFile[] = []
  for (const response of element('response', xml)) {
    const href = decode(text('href', response))
    const i = href.indexOf(root)
    if (i === -1) continue
    const path = decodeURIComponent(href.slice(i + root.length)).replace(/\/+$/, '') || '/'
    const folder = element('collection', text('resourcetype', response)).length > 0
    const size = Number(text('getcontentlength', response) || text('size', response))
    const modified = Date.parse(text('getlastmodified', response))
    const permissions = text('permissions', response)
    const ownerId = decode(text('owner-id', response))
    files.push({
      path,
      name: path.split('/').pop() || '/',
      folder,
      fileId: text('fileid', response) || undefined,
      mime: folder ? undefined : decode(text('getcontenttype', response)) || undefined,
      size: Number.isFinite(size) ? size : undefined,
      modified: Number.isNaN(modified) ? undefined : modified,
      hasPreview: text('has-preview', response) === 'true',
      // Without the property (older servers) assume it can be shared
      shareable: !permissions || permissions.includes('R'),
      favorite: text('favorite', response) === '1',
      shareTypes: element('share-type', text('share-types', response))
        .map((t) => Number(t.replace(/<[^>]*>/g, '').trim()))
        .filter((n) => Number.isFinite(n)),
      owner:
        ownerId && ownerId !== userId
          ? { id: ownerId, name: decode(text('owner-display-name', response)) || ownerId }
          : undefined,
      may: permissions
        ? {
            delete: permissions.includes('D'),
            rename: permissions.includes('N'),
            move: permissions.includes('V'),
            create: permissions.includes('C') || permissions.includes('K')
          }
        : undefined
    })
  }
  return files
}

/** A share that's a public link (Nextcloud's share type 3) */
const LINK_SHARE = 3

/**
 * The badge a folder is drawn with: a public link, else shared (with people, groups or conversations, by
 * you, or someone else's shared with you), else none
 */
export function folderBadge(f: { shareTypes?: number[]; owner?: unknown }): 'link' | 'shared' | undefined {
  if (f.shareTypes?.includes(LINK_SHARE)) return 'link'
  if (f.shareTypes?.length || f.owner) return 'shared'
  return undefined
}

/** The folders on the way to a path: [{ name: 'Home', path: '/' }, { name: 'Documents', path: '/Documents' }] */
export function crumbs(path: string): { name: string; path: string }[] {
  const parts = path.split('/').filter(Boolean)
  return [
    { name: t('files:picker.home'), path: '/' },
    ...parts.map((name, i) => ({ name, path: `/${parts.slice(0, i + 1).join('/')}` }))
  ]
}
