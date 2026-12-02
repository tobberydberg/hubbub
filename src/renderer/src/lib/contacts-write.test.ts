import { describe, expect, it } from 'vitest'
import { draftOf, parseContacts, writeVcard, type AddressBook } from './contacts'

const book: AddressBook = {
  href: '/remote.php/dav/addressbooks/users/alice/contacts/',
  name: 'Contacts',
  generated: null
}

/** A card as a CardDAV REPORT returns it */
const report = (vcard: string, href = `${book.href}x.vcf`): string =>
  `<d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav"><d:response><d:href>${href}</d:href><d:propstat><d:prop><d:getetag>&quot;e1&quot;</d:getetag><card:address-data>${vcard
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')}</card:address-data></d:prop></d:propstat></d:response></d:multistatus>`

const now = new Date('2026-12-02T10:00:00Z')

describe('writeVcard', () => {
  it('makes a new card that reads back the same', () => {
    const draft = {
      ...draftOf(undefined),
      firstName: 'Anna',
      lastName: 'Berg',
      organization: 'Atlas AB',
      title: 'Engineer',
      emails: [{ value: 'anna@atlas.test', type: 'work' }],
      phones: [{ value: '+46 70 123 45 67', type: 'cell' }],
      address: { street: 'Storgatan 1', city: 'Karlstad', region: '', code: '652 25', country: 'Sweden' },
      website: 'https://atlas.test',
      note: 'Met at, the fair; twice',
      birthday: '1985-04-12',
      groups: ['Customers', 'Fika']
    }
    const vcard = writeVcard(draft, undefined, now, 'uid-1')
    expect(vcard).toContain('VERSION:3.0')
    expect(vcard).toContain('UID:uid-1')
    const [c] = parseContacts(report(vcard), book)
    expect(c).toMatchObject({
      uid: 'uid-1',
      name: 'Anna Berg',
      firstName: 'Anna',
      lastName: 'Berg',
      organization: 'Atlas AB',
      title: 'Engineer',
      emails: [{ value: 'anna@atlas.test', type: 'work' }],
      phones: [{ value: '+46 70 123 45 67', type: 'cell' }],
      address: 'Storgatan 1, 652 25 Karlstad, Sweden',
      website: 'https://atlas.test',
      note: 'Met at, the fair; twice',
      birthday: '1985-04-12',
      groups: ['Customers', 'Fika'],
      etag: '"e1"'
    })
  })

  it('changes only what the form edits, keeping the rest of the card', () => {
    const base = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'UID:keep-me',
      'FN:Bob Old',
      'N:Old;Bob;;;',
      'EMAIL;TYPE=HOME:bob@old.test',
      'PHOTO;ENCODING=b;TYPE=JPEG:AAAA',
      'X-NC-SPECIAL:kept',
      'ADR;TYPE=WORK:;;Old street 2;Oldtown;;111;Norway',
      'END:VCARD'
    ].join('\r\n')
    const [c] = parseContacts(report(base), book)
    const draft = {
      ...draftOf(c),
      lastName: 'New',
      emails: [],
      address: { ...draftOf(c).address, city: 'Newtown' }
    }
    const vcard = writeVcard(draft, c.vcard, now)
    expect(vcard).toContain('UID:keep-me')
    expect(vcard).toContain('X-NC-SPECIAL:kept')
    expect(vcard).toMatch(/PHOTO;ENCODING=b;TYPE=JPEG:AAAA/)
    expect(vcard).toMatch(/ADR;TYPE=WORK:;;Old street 2;Newtown;;111;Norway/)
    expect(vcard).not.toContain('EMAIL')
    const [after] = parseContacts(report(vcard), book)
    expect(after).toMatchObject({
      name: 'Bob New',
      lastName: 'New',
      emails: [],
      photo: 'data:image/jpeg;base64,AAAA'
    })
  })

  it('reads the server’s users as users', () => {
    const system: AddressBook = {
      href: '/remote.php/dav/addressbooks/users/alice/z-server-generated--system/',
      name: 'Accounts',
      generated: 'system'
    }
    const [c] = parseContacts(report('BEGIN:VCARD\r\nVERSION:3.0\r\nUID:bob\r\nFN:Bob\r\nEND:VCARD'), system)
    expect(c.userId).toBe('bob')
  })
})
