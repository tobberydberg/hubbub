import { describe, expect, it } from 'vitest'
import { crumbs, folderBadge, parseEntries, parseFolder } from './files'

// Shaped like Nextcloud's answer to a PROPFIND of /Documents
const xml = `<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns" xmlns:nc="http://nextcloud.org/ns">
<d:response><d:href>/remote.php/dav/files/alice/Documents/</d:href><d:propstat><d:prop>
<d:resourcetype><d:collection/></d:resourcetype><oc:fileid>10</oc:fileid><oc:permissions>RGDNVCK</oc:permissions>
</d:prop></d:propstat></d:response>
<d:response><d:href>/remote.php/dav/files/alice/Documents/Plan%20%26%20budget.pdf</d:href><d:propstat><d:prop>
<d:resourcetype/><d:getcontenttype>application/pdf</d:getcontenttype><d:getcontentlength>2048</d:getcontentlength>
<d:getlastmodified>Tue, 24 Nov 2026 10:00:00 GMT</d:getlastmodified><oc:fileid>12</oc:fileid>
<nc:has-preview>true</nc:has-preview><oc:permissions>RGDNVW</oc:permissions>
</d:prop></d:propstat></d:response>
<d:response><d:href>/remote.php/dav/files/alice/Documents/Archive/</d:href><d:propstat><d:prop>
<d:resourcetype><d:collection/></d:resourcetype><oc:fileid>11</oc:fileid><oc:size>4096</oc:size>
<oc:permissions>GDNVCK</oc:permissions>
</d:prop></d:propstat></d:response>
</d:multistatus>`

describe('parseFolder', () => {
  it('lists folders first, without the folder itself, with decoded paths', () => {
    const files = parseFolder(xml, 'alice')
    expect(files.map((f) => f.path)).toEqual(['/Documents/Archive', '/Documents/Plan & budget.pdf'])
    expect(files[1]).toMatchObject({
      name: 'Plan & budget.pdf',
      folder: false,
      fileId: '12',
      mime: 'application/pdf',
      size: 2048,
      hasPreview: true,
      shareable: true
    })
    expect(files[0]).toMatchObject({ folder: true, size: 4096, shareable: false })
  })
})

describe('parseEntries', () => {
  it('reads favorites, shares, the owner and what you may do', () => {
    const one = `<d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns" xmlns:nc="http://nextcloud.org/ns">
<d:response><d:href>/remote.php/dav/files/alice/From%20Bob/Board.whiteboard</d:href><d:propstat><d:prop>
<d:resourcetype/><oc:fileid>20</oc:fileid><oc:permissions>SRGNVW</oc:permissions><oc:favorite>1</oc:favorite>
<oc:share-types><oc:share-type>3</oc:share-type><oc:share-type>10</oc:share-type></oc:share-types>
<oc:owner-id>bob</oc:owner-id><oc:owner-display-name>Bob &amp; Co</oc:owner-display-name>
</d:prop></d:propstat></d:response>
<d:response><d:href>/remote.php/dav/files/alice/Mine.txt</d:href><d:propstat><d:prop>
<d:resourcetype/><oc:favorite>0</oc:favorite><oc:share-types/><oc:owner-id>alice</oc:owner-id>
</d:prop></d:propstat></d:response>
</d:multistatus>`
    const [board, mine] = parseEntries(one, 'alice')
    expect(board).toMatchObject({
      favorite: true,
      shareTypes: [3, 10],
      owner: { id: 'bob', name: 'Bob & Co' },
      may: { delete: false, rename: true, move: true, create: false }
    })
    expect(mine).toMatchObject({ favorite: false, shareTypes: [], owner: undefined, may: undefined })
  })
})

describe('crumbs', () => {
  it('starts at home', () => {
    expect(crumbs('/')).toEqual([{ name: 'Home', path: '/' }])
    expect(crumbs('/Documents/Archive').map((c) => c.path)).toEqual(['/', '/Documents', '/Documents/Archive'])
  })
})

describe('folderBadge', () => {
  it('marks a public link before people, and folders shared with you', () => {
    expect(folderBadge({ shareTypes: [0, 3] })).toBe('link')
    expect(folderBadge({ shareTypes: [0] })).toBe('shared')
    expect(folderBadge({ shareTypes: [10] })).toBe('shared')
    expect(folderBadge({ shareTypes: [], owner: { id: 'bob', name: 'Bob' } })).toBe('shared')
    expect(folderBadge({ shareTypes: [] })).toBeUndefined()
    expect(folderBadge({})).toBeUndefined()
  })
})
