import type { FileChange } from '@shared/ipc'
import { accountSession, authHeaders, type Credentials } from './http'

// The user's Nextcloud files over WebDAV, for Files in Hubbub: folders, favorites, searching by name or
// kind, and organizing (new folders, moving, copying, deleting to the trash, favorites). Every path is
// one in the user's own files: nothing outside them can be reached from here.

const PROPS = `<d:prop>
    <d:displayname/>
    <d:resourcetype/>
    <d:getcontenttype/>
    <d:getcontentlength/>
    <d:getlastmodified/>
    <d:getetag/>
    <oc:fileid/>
    <oc:size/>
    <oc:permissions/>
    <oc:favorite/>
    <oc:share-types/>
    <oc:owner-id/>
    <oc:owner-display-name/>
    <nc:has-preview/>
  </d:prop>`

const NS = 'xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns" xmlns:nc="http://nextcloud.org/ns"'

const root = (creds: Credentials, userId: string): string =>
  `${creds.serverUrl.replace(/\/+$/, '')}/remote.php/dav/files/${encodeURIComponent(userId)}`

/** A path in the user's files as its URL; an error for anything that could leave them */
export function fileUrl(creds: Credentials, userId: string, path: string): string {
  if (typeof path !== 'string') throw new Error('Invalid path')
  const parts = path.split('/').filter(Boolean)
  if (parts.some((p) => p === '..' || p === '.' || p.includes('\\') || p.includes('\0')))
    throw new Error('Invalid path')
  return `${root(creds, userId)}/${parts.map((p) => encodeURIComponent(p)).join('/')}`
}

async function dav(
  creds: Credentials,
  url: string,
  method: string,
  headers: Record<string, string> = {},
  body?: string
): Promise<Response> {
  return accountSession(creds.id).fetch(url, {
    method,
    headers: {
      ...authHeaders(creds),
      ...(body ? { 'Content-Type': 'application/xml; charset=utf-8' } : {}),
      ...headers
    },
    body
  })
}

function check(res: Response, what: string): void {
  if (res.ok || res.status === 207) return
  const reason =
    res.status === 403
      ? 'you may not change this'
      : res.status === 404
        ? 'it isn’t there any more'
        : res.status === 412
          ? 'something with that name is already there'
          : res.status === 423
            ? 'it’s open and locked elsewhere'
            : res.status === 507
              ? 'there’s no space left'
              : `HTTP ${res.status}`
  throw new Error(`${what}: ${reason}`)
}

/** A folder's entries (PROPFIND, depth 1), the folder itself first, as WebDAV XML */
export async function filesList(creds: Credentials, userId: string, path: string): Promise<string> {
  const url = fileUrl(creds, userId, path).replace(/\/?$/, '/')
  const res = await dav(
    creds,
    url,
    'PROPFIND',
    { Depth: '1' },
    `<?xml version="1.0"?><d:propfind ${NS}>${PROPS}</d:propfind>`
  )
  check(res, 'The folder couldn’t be read')
  return res.text()
}

/** Your favorite files and folders, wherever they are */
export async function filesFavorites(creds: Credentials, userId: string): Promise<string> {
  const res = await dav(
    creds,
    `${root(creds, userId)}/`,
    'REPORT',
    {},
    `<?xml version="1.0"?><oc:filter-files ${NS}>${PROPS}<oc:filter-rules><oc:favorite>1</oc:favorite></oc:filter-rules></oc:filter-files>`
  )
  check(res, 'Your favorites couldn’t be read')
  return res.text()
}

const escapeXml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * Files whose name contains the words, or (with `mime`) of a kind, anywhere in your files; newest first.
 * Nextcloud's own search: the same as in Files on the web.
 */
export async function filesSearch(
  creds: Credentials,
  userId: string,
  query: { name?: string; mime?: string; limit?: number }
): Promise<string> {
  const where = query.mime
    ? `<d:eq><d:prop><d:getcontenttype/></d:prop><d:literal>${escapeXml(query.mime)}</d:literal></d:eq>`
    : `<d:like><d:prop><d:displayname/></d:prop><d:literal>%${escapeXml((query.name ?? '').replace(/[%_]/g, ''))}%</d:literal></d:like>`
  const limit = Math.min(200, Math.max(1, Math.floor(query.limit ?? 100)))
  const res = await dav(
    creds,
    `${creds.serverUrl.replace(/\/+$/, '')}/remote.php/dav/`,
    'SEARCH',
    { 'Content-Type': 'text/xml; charset=utf-8' },
    `<?xml version="1.0"?>
<d:searchrequest ${NS}>
  <d:basicsearch>
    <d:select>${PROPS}</d:select>
    <d:from><d:scope><d:href>/files/${encodeURIComponent(userId)}</d:href><d:depth>infinity</d:depth></d:scope></d:from>
    <d:where>${where}</d:where>
    <d:orderby><d:order><d:prop><d:getlastmodified/></d:prop><d:descending/></d:order></d:orderby>
    <d:limit><d:nresults>${limit}</d:nresults></d:limit>
  </d:basicsearch>
</d:searchrequest>`
  )
  check(res, 'The search didn’t work')
  return res.text()
}

/** Changes your files: a new folder, moving or copying (never over something there), deleting, favorites */
export async function filesChange(creds: Credentials, userId: string, change: FileChange): Promise<void> {
  const url = fileUrl(creds, userId, change.path)
  if (url === `${root(creds, userId)}/`) throw new Error('Your home folder can’t be changed')
  switch (change.kind) {
    case 'mkdir':
      return check(await dav(creds, url, 'MKCOL'), 'The folder couldn’t be made')
    case 'move':
    case 'copy': {
      const to = fileUrl(creds, userId, change.to)
      if (to === url) return
      const res = await dav(creds, url, change.kind.toUpperCase(), { Destination: to, Overwrite: 'F' })
      return check(res, change.kind === 'move' ? 'It couldn’t be moved' : 'It couldn’t be copied')
    }
    case 'delete':
      // To Nextcloud's trash, where it can be restored
      return check(await dav(creds, url, 'DELETE'), 'It couldn’t be deleted')
    case 'favorite':
      return check(
        await dav(
          creds,
          url,
          'PROPPATCH',
          {},
          `<?xml version="1.0"?><d:propertyupdate ${NS}><d:set><d:prop><oc:favorite>${change.on ? 1 : 0}</oc:favorite></d:prop></d:set></d:propertyupdate>`
        ),
        'The favorite couldn’t be changed'
      )
  }
}
