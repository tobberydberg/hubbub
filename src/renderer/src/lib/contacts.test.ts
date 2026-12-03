import { describe, expect, it } from 'vitest'
import {
  mergeEveryone,
  parseAddressBooks,
  parseContacts,
  searchContacts,
  serverPerson,
  type AddressBook,
  type Contact
} from './contacts'

const books = `<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav">
<d:response><d:href>/remote.php/dav/addressbooks/users/alice/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response>
<d:response><d:href>/remote.php/dav/addressbooks/users/alice/contacts/</d:href><d:propstat><d:prop><d:displayname>Contacts</d:displayname><d:resourcetype><d:collection/><card:addressbook/></d:resourcetype></d:prop></d:propstat></d:response>
<d:response><d:href>/remote.php/dav/addressbooks/users/alice/z-server-generated--system/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/><card:addressbook/></d:resourcetype></d:prop></d:propstat></d:response>
<d:response><d:href>/remote.php/dav/addressbooks/users/alice/z-app-generated--contactsinteraction--recent/</d:href><d:propstat><d:prop><d:displayname>Recently contacted</d:displayname><d:resourcetype><d:collection/><card:addressbook/></d:resourcetype></d:prop></d:propstat></d:response>
</d:multistatus>`

const vcard = (lines: string[]): string =>
  ['BEGIN:VCARD', 'VERSION:3.0', ...lines, 'END:VCARD'].join('&#13;\n').replace(/</g, '&lt;')

const report = (cards: string[]): string =>
  `<d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav">${cards
    .map(
      (c, i) =>
        `<d:response><d:href>/c/${i}.vcf</d:href><d:propstat><d:prop><card:address-data>${c}</card:address-data></d:prop></d:propstat></d:response>`
    )
    .join('')}</d:multistatus>`

const book: AddressBook = { href: '/c/', name: 'Contacts', generated: null }

describe('parseAddressBooks', () => {
  it('lists address books and marks Nextcloud’s own', () => {
    expect(parseAddressBooks(books).map((b) => [b.name, b.generated])).toEqual([
      ['Contacts', null],
      ['z-server-generated--system', 'system'],
      ['Recently contacted', 'recent']
    ])
  })
})

describe('parseContacts', () => {
  it('reads names, emails, phones, company, title and address', () => {
    const [c] = parseContacts(
      report([
        vcard([
          'UID:erik-1',
          'FN:Erik Partner',
          'ORG:Partner Corp;Sales',
          'TITLE:Solutions Architect',
          'EMAIL;TYPE=WORK:erik@partner.example',
          'TEL;TYPE=CELL,VOICE:+46 70 111 22 33',
          'ADR;TYPE=WORK:;;Main Street 1;Gothenburg;;41101;Sweden',
          'URL:https://partner.example'
        ])
      ]),
      book
    )
    expect(c).toMatchObject({
      uid: 'erik-1',
      name: 'Erik Partner',
      organization: 'Partner Corp, Sales',
      title: 'Solutions Architect',
      emails: [{ value: 'erik@partner.example', type: 'work' }],
      phones: [{ value: '+46 70 111 22 33', type: 'cell' }],
      address: 'Main Street 1, 41101 Gothenburg, Sweden',
      website: 'https://partner.example'
    })
  })

  it('names a contact by N or email when FN is missing', () => {
    const list = parseContacts(
      report([vcard(['UID:a', 'N:Doe;Jane;;;']), vcard(['UID:b', 'EMAIL:x@y.example'])]),
      book
    )
    expect(list.map((c) => c.name)).toEqual(['Jane Doe', 'x@y.example'])
  })
})

describe('searchContacts', () => {
  const list = parseContacts(
    report([
      vcard(['UID:1', 'FN:Maria Customer', 'EMAIL:maria@customer.example', 'ORG:Customer AB']),
      vcard(['UID:2', 'FN:Anna Marsh', 'EMAIL:anna@x.example']),
      vcard(['UID:3', 'FN:Erik Partner', 'EMAIL:erik@partner.example'])
    ]),
    book
  )
  it('ranks name starts first, then words, emails and companies', () => {
    expect(searchContacts(list, 'mar').map((c) => c.name)).toEqual(['Maria Customer', 'Anna Marsh'])
    expect(searchContacts(list, 'customer ab').map((c) => c.name)).toEqual(['Maria Customer'])
    expect(searchContacts(list, 'erik@').map((c) => c.name)).toEqual(['Erik Partner'])
    expect(searchContacts(list, ' ')).toEqual([])
  })
})

describe('mergeEveryone', () => {
  const book = '/remote.php/dav/addressbooks/users/me/contacts/'
  const system = '/remote.php/dav/addressbooks/users/me/z-server-generated--system/'
  const card = (name: string, emails: string[], extra: Partial<Contact> = {}): Contact => ({
    uid: name,
    name,
    emails: emails.map((value) => ({ value })),
    phones: [{ value: '+46 70 000 00 00' }],
    book,
    recent: false,
    groups: [],
    href: `${book}${name}.vcf`,
    ...extra
  })
  const anna = serverPerson({ id: 'anna', name: 'Anna Berg', email: 'anna@example.com' }, system)
  const ben = serverPerson({ id: 'ben', name: 'Ben Okafor', email: 'ben@example.com' }, system)
  const carl = serverPerson({ id: 'carl', name: 'Carl' }, system)

  it('lists your contacts and the server users together, by name', () => {
    const { all } = mergeEveryone([card('Zoe', ['zoe@example.org'])], [ben, anna])
    expect(all.map((c) => c.name)).toEqual(['Anna Berg', 'Ben Okafor', 'Zoe'])
  })

  it('merges a contact with the server user of the same address, keeping your details', () => {
    const mine = card('Anna B.', ['ANNA@example.com'])
    const { all, server } = mergeEveryone([mine], [anna, ben])
    expect(all).toHaveLength(2)
    const merged = all.find((c) => c.userId === 'anna')!
    expect(merged.name).toBe('Anna B.')
    expect(merged.href).toBe(mine.href)
    expect(merged.phones).toEqual(mine.phones)
    // The server's list shows the same entry
    expect(server.find((c) => c.userId === 'anna')).toBe(merged)
  })

  it('merges by the user a card is about, without an address', () => {
    const { all } = mergeEveryone([card('Carl C', [], { linkedUser: 'carl' })], [carl])
    expect(all).toHaveLength(1)
    expect(all[0]).toMatchObject({ name: 'Carl C', userId: 'carl' })
  })

  it('leaves out the recently contacted, and server users read from the address book', () => {
    const recent = card('Recent', ['r@example.org'], { recent: true })
    const { all } = mergeEveryone([recent, { ...anna }], [ben])
    expect(all.map((c) => c.name)).toEqual(['Ben Okafor'])
  })

  it('shows two of your cards for one user both with the user', () => {
    const { all, server } = mergeEveryone(
      [card('Ben work', ['ben@example.com']), card('Ben home', ['x@example.org', 'ben@example.com'])],
      [ben]
    )
    expect(all.map((c) => c.userId)).toEqual(['ben', 'ben'])
    expect(server).toHaveLength(1)
  })
})
