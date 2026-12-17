import { beforeEach, describe, expect, it, vi } from 'vitest'

// The people on a server where its sharing search lists only some of them (limited to your groups) but its
// address book of its users ("Accounts") can be read: everyone in that book is listed too, without pictures,
// and someone whose whole card was already read stays as read

const sharing = vi.hoisted(() => ({ users: [] as { id: string; name: string; email?: string }[] }))
vi.mock('@renderer/api/nextcloud', () => ({
  nextcloud: () => ({
    users: async () => ({ users: sharing.users, count: sharing.users.length })
  })
}))

const SYSTEM = '/remote.php/dav/addressbooks/users/me/z-server-generated--system/'
const books = `<d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav"><d:response><d:href>${SYSTEM}</d:href><d:propstat><d:prop><d:displayname>Accounts</d:displayname><d:resourcetype><d:collection/><card:addressbook/></d:resourcetype></d:prop></d:propstat></d:response></d:multistatus>`
const vcard = (lines: string[]): string =>
  ['BEGIN:VCARD', 'VERSION:3.0', ...lines, 'END:VCARD'].join('&#13;\n')
const report = (cards: string[]): string =>
  `<d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav">${cards
    .map(
      (c, i) =>
        `<d:response><d:href>${SYSTEM}${i}.vcf</d:href><d:propstat><d:prop><card:address-data>${c}</card:address-data></d:prop></d:propstat></d:response>`
    )
    .join('')}</d:multistatus>`

const asked: { href: string; uid?: string; listOnly?: boolean }[] = []
let accountsBook: () => string

let people: typeof import('./server-people')
let store: typeof import('@renderer/store/contacts')

beforeEach(async () => {
  vi.resetModules()
  asked.length = 0
  sharing.users = [
    { id: 'anna', name: 'Anna Berg', email: 'anna@example.com' },
    { id: 'ben', name: 'Ben Okafor' }
  ]
  accountsBook = () =>
    report([
      vcard(['UID:anna', 'FN:Anna Berg', 'EMAIL:anna@example.com', 'ORG:Example AB']),
      vcard(['UID:ben', 'FN:Ben Okafor', 'EMAIL:ben@example.com']),
      vcard(['UID:carl', 'FN:Carl Ek', 'EMAIL:carl@example.com', 'TEL:+46 70 000 00 00']),
      vcard(['UID:dana', 'FN:Dana Lind'])
    ])
  vi.stubGlobal('window', {
    hubbub: {
      addressBooks: async () => books,
      contacts: async (_a: string, href: string, uid?: string, listOnly?: boolean) => {
        asked.push({ href, uid, listOnly })
        return accountsBook()
      }
    }
  })
  const { useApp } = await import('@renderer/store/app')
  useApp.setState({ accounts: { a1: {} as never } })
  store = await import('@renderer/store/contacts')
  people = await import('./server-people')
})

const listed = () =>
  store
    .contactsOf('a1')
    .people.map((p) => p.userId)
    .sort()

describe('loadServerPeople', () => {
  it('lists everyone in the server’s address book, also those its sharing search leaves out', async () => {
    await people.loadServerPeople('a1')
    expect(listed()).toEqual(['anna', 'ben', 'carl', 'dana'])
    // Read once, whole, without pictures
    expect(asked).toEqual([{ href: SYSTEM, uid: undefined, listOnly: true }])
    const carl = store.contactsOf('a1').people.find((p) => p.userId === 'carl')!
    expect(carl).toMatchObject({ name: 'Carl Ek', phones: [{ value: '+46 70 000 00 00' }] })
    expect(carl.vcard).toBeUndefined()
    // Ben's address comes from his card, which the search didn't give
    expect(store.contactsOf('a1').people.find((p) => p.userId === 'ben')!.emails).toEqual([
      expect.objectContaining({ value: 'ben@example.com' })
    ])
    // Everyone is read, so a search needn't ask the server
    expect(store.contactsOf('a1').peopleState).toMatchObject({ complete: true, loading: false })
  })

  it('keeps to the sharing search where the address book can’t be read', async () => {
    accountsBook = () => {
      throw new Error('HTTP 403')
    }
    await people.loadServerPeople('a1')
    expect(listed()).toEqual(['anna', 'ben'])
    expect(store.contactsOf('a1').peopleState).toMatchObject({ complete: true, loading: false })
    expect(store.contactsOf('a1').peopleState?.error).toBeUndefined()
  })

  it('keeps someone whose whole card was read as it was, when everyone is read again', async () => {
    await people.loadServerPeople('a1')
    // Opened: their whole card is read
    store.updateContacts('a1', (c) => {
      c.books = [{ href: SYSTEM, name: 'Accounts', generated: 'system' }]
    })
    const book = accountsBook
    accountsBook = () =>
      report([vcard(['UID:carl', 'FN:Carl Ek', 'EMAIL:carl@example.com', 'NOTE:Read whole', 'TITLE:Lead'])])
    await people.loadPersonCard('a1', 'carl')
    const carl = () => store.contactsOf('a1').people.find((p) => p.userId === 'carl')!
    expect(carl().note).toBe('Read whole')
    // Read again a while later: Carl's card isn't swapped for the shorter one listed
    accountsBook = book
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now + 11 * 60_000)
    await people.loadServerPeople('a1')
    expect(listed()).toEqual(['anna', 'ben', 'carl', 'dana'])
    expect(carl()).toMatchObject({ note: 'Read whole', title: 'Lead' })
    vi.restoreAllMocks()
  })
})
