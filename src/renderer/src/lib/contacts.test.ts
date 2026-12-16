import { describe, expect, it } from 'vitest'
import {
  draftOf,
  inGroup,
  mergeEveryone,
  parseAddressBooks,
  parseContacts,
  readAddressBook,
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

describe('readAddressBook', () => {
  it('names a card without a name by its nickname, company, email or phone', () => {
    const { contacts } = readAddressBook(
      report([
        vcard(['UID:n', 'N:;;;;', 'FN:', 'NICKNAME:Buddy,Pal']),
        vcard(['UID:o', 'N:;;;;', 'FN:', 'ORG:Acme AB;', 'X-ABShowAs:COMPANY', 'TEL:+46 31 1']),
        vcard(['UID:t', 'N:;;;;', 'FN:', 'TEL;TYPE=CELL:+46 76 001 12 34']),
        vcard(['UID:x', 'FN:', 'NOTE:nothing else'])
      ]),
      book
    )
    expect(contacts.map((c) => [c.name, c.nameFrom])).toEqual([
      ['Buddy', 'nickname'],
      ['Acme AB', 'organization'],
      ['+46 76 001 12 34', 'phone'],
      ['No name', 'none']
    ])
    // Editing one of them doesn't take the company or number for a first name
    expect(draftOf(contacts[1]).firstName).toBe('')
  })

  it('names by all of N, in reading order', () => {
    const [c] = parseContacts(report([vcard(['UID:a', 'N:Berg;Anna;Maria;Dr;PhD'])]), book)
    expect(c.name).toBe('Dr Anna Maria Berg PhD')
  })

  it('keeps a card whose field can’t be read, without that field', () => {
    const { contacts, unreadable } = readAddressBook(
      report([
        vcard(['UID:b', 'FN:Old Friend', 'BDAY;VALUE=text:circa 1960', 'EMAIL:old@example.org']),
        vcard(['UID:r', 'FN:Rev Odd', 'REV:20261203T00025Z'])
      ]),
      book
    )
    expect(unreadable).toBe(0)
    expect(contacts.map((c) => [c.name, c.birthday, c.emails[0]?.value])).toEqual([
      ['Old Friend', undefined, 'old@example.org'],
      ['Rev Odd', undefined, undefined]
    ])
  })

  it('reads what it can of a card with a line it can’t read', () => {
    const { contacts, unreadable } = readAddressBook(
      report([
        vcard(['UID:q', 'FN:Quote Card', 'EMAIL;TYPE="work:a@b.example', 'TEL:+46 70 1']),
        vcard(['UID:e', 'FN:Empty Param', 'X-FOO;:v', 'EMAIL:e@b.example'])
      ]),
      book
    )
    expect(unreadable).toBe(0)
    expect(contacts.map((c) => [c.name, c.emails.map((e) => e.value), c.phones.length])).toEqual([
      ['Quote Card', [], 1],
      ['Empty Param', ['e@b.example'], 0]
    ])
  })

  it('counts the cards it can’t read instead of leaving them out silently', () => {
    const { contacts, unreadable } = readAddressBook(
      report([
        vcard(['UID:ok', 'FN:Fine']),
        'BEGIN:VCARD&#13;\nVERSION:3.0&#13;\nbroken line&#13;\nEND:VCARD'
      ]),
      book
    )
    expect(contacts.map((c) => c.name)).toEqual(['Fine'])
    expect(unreadable).toBe(1)
  })

  it('reads Apple groups as groups of their members, not as people', () => {
    const { contacts, groups } = readAddressBook(
      report([
        vcard([
          'UID:A1',
          'FN:Anna Berg',
          'item1.EMAIL;type=INTERNET;type=pref:anna@example.org',
          'item1.X-ABLabel:_$!<Other>!$_'
        ]),
        vcard(['UID:B2', 'FN:Bo Ek']),
        vcard([
          'UID:G1',
          'N:Family',
          'FN:Family',
          'X-ADDRESSBOOKSERVER-KIND:group',
          'X-ADDRESSBOOKSERVER-MEMBER:urn:uuid:a1'
        ])
      ]),
      book
    )
    expect(groups).toBe(1)
    expect(contacts.map((c) => [c.name, c.memberOf])).toEqual([
      ['Anna Berg', ['Family']],
      ['Bo Ek', undefined]
    ])
    expect(contacts[0].emails).toEqual([{ value: 'anna@example.org', type: undefined }])
    expect(inGroup(contacts[0], 'Family')).toBe(true)
    expect(inGroup(contacts[1], 'Family')).toBe(false)
  })

  it('reads a picture whose type is written as a media type', () => {
    const [c] = parseContacts(
      report([vcard(['UID:p', 'FN:P', 'PHOTO;ENCODING=b;TYPE=image/png:iVBORw0K'])]),
      book
    )
    expect(c.photo).toBe('data:image/png;base64,iVBORw0K')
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

  it('finds a number however it’s spaced', () => {
    const phones = parseContacts(report([vcard(['UID:t', 'FN:', 'TEL:+46 70 111 22 33'])]), book)
    expect(searchContacts(phones, '0701112').map((c) => c.name)).toEqual(['+46 70 111 22 33'])
    expect(searchContacts(phones, '111 22').length).toBe(1)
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

  it('adds the recently contacted that are no one already listed, and leaves out server users’ cards', () => {
    const recent = card('Recent', ['r@example.org'], { recent: true })
    const again = card('Again', ['R@example.org'], { recent: true })
    const ownToo = card('Zoe (recent)', ['zoe@example.org'], { recent: true })
    const userToo = card('Ben (recent)', ['ben@example.com'], { recent: true })
    // Nextcloud keeps a user you shared with by their Cloud ID, without an address
    const cloud = card('Anna (recent)', [], { recent: true, cloudId: 'anna@https://cloud.example' })
    const { all } = mergeEveryone(
      [recent, again, ownToo, userToo, cloud, card('Zoe', ['zoe@example.org']), { ...anna }],
      [ben, anna]
    )
    expect(all.map((c) => [c.name, c.recent])).toEqual([
      ['Anna Berg', false],
      ['Ben Okafor', false],
      ['Recent', true],
      ['Zoe', false]
    ])
  })

  it('leaves you out of the recently contacted, by address or Cloud ID', () => {
    const byMail = card('Me (recent)', ['Me@example.org'], { recent: true })
    const byCloud = card('Me (cloud)', [], { recent: true, cloudId: 'me@https://cloud.example' })
    const other = card('Recent', ['r@example.org'], { recent: true })
    const { all } = mergeEveryone([byMail, byCloud, other], [], { userId: 'me', emails: ['me@example.org'] })
    expect(all.map((c) => c.name)).toEqual(['Recent'])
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
