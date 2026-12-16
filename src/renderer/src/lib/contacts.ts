import ICAL from 'ical.js'
import { t } from '@renderer/i18n'
import { decode, element, text } from './calendars'

// Your Nextcloud address books (CardDAV): the people you keep in Nextcloud Contacts, including
// those outside the server, for inviting them and for their card.

export interface AddressBook {
  href: string
  name: string
  /** Nextcloud's own: the server's users, or the people you were recently in contact with */
  generated: 'system' | 'recent' | null
}

export interface ContactValue {
  value: string
  /** "work", "home", "cell", … */
  type?: string
}

export interface Contact {
  uid: string
  name: string
  emails: ContactValue[]
  phones: ContactValue[]
  organization?: string
  title?: string
  address?: string
  website?: string
  note?: string
  /** data: URL of the contact's picture */
  photo?: string
  /** The address book it is in */
  book: string
  recent: boolean
  /** Where the card is (its .vcf), its version (ETag) and the card itself, for changing it */
  href?: string
  etag?: string
  vcard?: string
  firstName?: string
  lastName?: string
  /** The address in its parts, for editing */
  addressParts?: AddressParts
  /** YYYY-MM-DD (or --MM-DD without a year) */
  birthday?: string
  /** The contact's groups (CATEGORIES) */
  groups: string[]
  /**
   * Groups the contact is in as Apple Contacts keeps them (a group card listing its members), read only:
   * shown and filtered by like `groups`, never written back as CATEGORIES
   */
  memberOf?: string[]
  /** Where the name shown comes from, when the card has no name of its own: a nickname, the company, … */
  nameFrom?: 'nickname' | 'organization' | 'email' | 'phone' | 'none'
  /** One of the server's users (in its Accounts book): their user id */
  userId?: string
  /** A card of yours about one of the server's users (X-HUBBUB-USERID), as a VIP card says who */
  linkedUser?: string
  /** Their Federated Cloud ID ("bob@cloud.example"), as Nextcloud's recently contacted cards have it */
  cloudId?: string
}

export interface AddressParts {
  street: string
  city: string
  region: string
  code: string
  country: string
}

export function parseAddressBooks(xml: string): AddressBook[] {
  const books: AddressBook[] = []
  for (const response of element('response', xml)) {
    if (!element('addressbook', text('resourcetype', response)).length) continue
    const href = decode(text('href', response))
    const uri = decodeURIComponent(href.replace(/\/+$/, '').split('/').pop() ?? '')
    books.push({
      href,
      name: decode(text('displayname', response)) || uri,
      generated:
        uri === 'z-server-generated--system'
          ? 'system'
          : uri.startsWith('z-app-generated--')
            ? 'recent'
            : null
    })
  }
  return books
}

const typeOf = (p: ICAL.Property): string | undefined => {
  const t = p.getParameter('type')
  const list = (Array.isArray(t) ? t : t ? [t] : [])
    .map((x) => String(x).toLowerCase())
    .filter((x) => x !== 'pref' && x !== 'internet' && x !== 'voice')
  return list[0]
}

const values = (card: ICAL.Component, name: string): ContactValue[] =>
  card
    .getAllProperties(name)
    .map((p) => ({
      value: String(p.getFirstValue() ?? '')
        .replace(/^(mailto|tel):/i, '')
        .trim(),
      type: typeOf(p)
    }))
    .filter((v) => v.value)

function photoOf(card: ICAL.Component): string | undefined {
  const p = card.getFirstProperty('photo')
  if (!p) return undefined
  const v = String(p.getFirstValue() ?? '')
  if (v.startsWith('data:image/')) return v
  // vCard 3: PHOTO;ENCODING=b;TYPE=JPEG:<base64>
  const encoding = String(p.getParameter('encoding') ?? '').toLowerCase()
  if (encoding === 'b' || encoding === 'base64') {
    // TYPE=JPEG, or (as Nextcloud's web app writes it) TYPE=image/jpeg
    const type = String(p.getParameter('type') ?? 'jpeg')
      .toLowerCase()
      .replace(/^image\//, '')
    return `data:image/${type};base64,${v.replace(/\s+/g, '')}`
  }
  return undefined
}

function addressPartsOf(card: ICAL.Component): AddressParts | undefined {
  const v = card.getFirstPropertyValue('adr') as unknown
  if (!v) return undefined
  // post office box, extended, street, city, region, postal code, country
  const parts = (Array.isArray(v) ? v : String(v).split(';')).map((x) =>
    (Array.isArray(x) ? x.join(' ') : String(x ?? '')).trim()
  )
  const [, , street = '', city = '', region = '', code = '', country = ''] = parts
  return { street, city, region, code, country }
}

/** An address on one line: "Street 1, 123 45 City, Region, Country" */
export function formatAddress(a: AddressParts | undefined): string | undefined {
  if (!a) return undefined
  return (
    [a.street, [a.code, a.city].filter(Boolean).join(' '), a.region, a.country].filter(Boolean).join(', ') ||
    undefined
  )
}

const listOf = (v: unknown): string[] =>
  (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]).map((x) => String(x))

/** What one address book's cards gave: the contacts, and the cards that aren't (groups, unreadable ones) */
export interface AddressBookRead {
  contacts: Contact[]
  /** Cards that couldn't be read at all (shown as a count, never dropped silently) */
  unreadable: number
  /** Apple Contacts' group cards: not people, their names given to their members (memberOf) */
  groups: number
}

/**
 * A value read from a card, or `fallback` when it can't be: ical.js reads a value's type when it's
 * asked for, and a card with one it can't read (BDAY;VALUE=text:circa 1960) loses that field, not the card
 */
function safe<T>(read: () => T, fallback: T): T {
  try {
    return read()
  } catch {
    return fallback
  }
}

const stringOf = (card: ICAL.Component, name: string): string =>
  safe(() => String(card.getFirstPropertyValue(name) ?? '').trim(), '')

/** A group card of Apple Contacts (X-ADDRESSBOOKSERVER-KIND) or vCard 4 (KIND:group) */
const isGroupCard = (card: ICAL.Component): boolean =>
  [stringOf(card, 'x-addressbookserver-kind'), stringOf(card, 'kind')].some(
    (k) => k.toLowerCase() === 'group'
  )

/** A card's UID as a group's members name it ("urn:uuid:…" or the UID itself) */
const memberKey = (uid: string): string =>
  uid
    .trim()
    .replace(/^urn:uuid:/i, '')
    .toLowerCase()

/** A line that says who a card is about, with a value */
const WHO = /^(?:[\w-]+\.)?(?:FN|N|NICKNAME|ORG|EMAIL|TEL)(?:;[^:]*)?:.*[^;\s]/i

/** One line of a card on its own, as ical.js reads it (to find the lines it can't) */
const lineReads = (line: string): boolean => {
  try {
    ICAL.parse(`BEGIN:VCARD\r\nVERSION:3.0\r\n${line}\r\nEND:VCARD`)
    return true
  } catch {
    return false
  }
}

/**
 * A card read, or what can be read of it: Nextcloud keeps cards other apps wrote as they were written, and
 * a line ical.js can't read (an unclosed quote, an empty parameter) is left out rather than the whole card
 */
function cardOf(data: string): ICAL.Component | null {
  try {
    return new ICAL.Component(ICAL.parse(data))
  } catch {
    const lines = data
      .replace(/\r?\n[ \t]/g, '')
      .split(/\r?\n/)
      .filter((l) => l.trim())
    const body = lines.filter((l) => !/^(BEGIN|END):VCARD$/i.test(l.trim()))
    const kept = body.filter(lineReads)
    // Nothing left out, or nothing left that says who it is: not a card that can be shown
    if (kept.length === body.length || !kept.some((l) => WHO.test(l))) return null
    try {
      return new ICAL.Component(ICAL.parse(['BEGIN:VCARD', ...kept, 'END:VCARD'].join('\r\n')))
    } catch {
      return null
    }
  }
}

/** The contacts of an address book from a CardDAV REPORT */
export function parseContacts(xml: string, book: AddressBook): Contact[] {
  return readAddressBook(xml, book).contacts
}

/**
 * The contacts of an address book from a CardDAV REPORT, every card accounted for: a card without a name
 * is named by its nickname, company, email or phone; an Apple group card names a group of its members;
 * one that can't be read is counted
 */
export function readAddressBook(xml: string, book: AddressBook): AddressBookRead {
  const contacts: Contact[] = []
  const groups: { name: string; members: string[] }[] = []
  let unreadable = 0
  for (const response of element('response', xml)) {
    const data = decode(text('address-data', response))
    if (!data.includes('BEGIN:VCARD')) continue
    const card = cardOf(data)
    if (!card) {
      unreadable++
      continue
    }
    if (isGroupCard(card)) {
      groups.push({
        name: stringOf(card, 'fn') || stringOf(card, 'n').replace(/;+/g, ' ').trim(),
        members: safe(
          () =>
            card
              .getAllProperties('x-addressbookserver-member')
              .concat(card.getAllProperties('member'))
              .map((p) => memberKey(String(p.getFirstValue() ?? ''))),
          []
        )
      })
      continue
    }
    try {
      contacts.push(contactOf(card, data, response, book, contacts.length))
    } catch {
      unreadable++
    }
  }
  // Apple's groups: each member gets the group's name
  for (const g of groups) {
    if (!g.name) continue
    const members = new Set(g.members)
    for (const c of contacts)
      if (members.has(memberKey(c.uid))) c.memberOf = [...new Set([...(c.memberOf ?? []), g.name])]
  }
  return { contacts, unreadable, groups: groups.length }
}

function contactOf(
  card: ICAL.Component,
  data: string,
  response: string,
  book: AddressBook,
  index: number
): Contact {
  const org = safe(() => card.getFirstPropertyValue('org') as unknown, undefined)
  const n = safe(() => card.getFirstPropertyValue('n') as unknown, undefined)
  // family, given, additional, prefixes, suffixes
  const nParts = Array.isArray(n)
    ? n.map((x) => (Array.isArray(x) ? x.join(' ') : String(x ?? '')).trim())
    : typeof n === 'string'
      ? n.split(';').map((x) => x.trim())
      : []
  const fromN = [nParts[3], nParts[1], nParts[2], nParts[0], nParts[4]].filter(Boolean).join(' ')
  const parts = safe(() => addressPartsOf(card), undefined)
  const bday = safe(() => card.getFirstPropertyValue('bday') as unknown, undefined)
  const uid = stringOf(card, 'uid')
  const emails = safe(() => values(card, 'email'), [])
  const phones = safe(() => values(card, 'tel'), [])
  const organization =
    (Array.isArray(org)
      ? org.filter(Boolean).join(', ')
      : String(org ?? '')
          .split(';')
          .filter(Boolean)
          .join(', ')) || undefined
  const nickname = stringOf(card, 'nickname').split(',')[0]?.trim()
  // The card's name, else what it has: a nickname, the company, an address, a number
  const named: [Contact['nameFrom'], string | undefined][] = [
    [undefined, stringOf(card, 'fn') || fromN],
    ['nickname', nickname],
    ['organization', organization],
    ['email', emails[0]?.value],
    ['phone', phones[0]?.value]
  ]
  const [nameFrom, name] = named.find(([, v]) => v) ?? ['none', t('contacts:list.noName')]
  return {
    uid: uid || `${book.href}#${index}`,
    name: name!,
    ...(nameFrom ? { nameFrom } : {}),
    emails,
    phones,
    organization,
    title: stringOf(card, 'title') || undefined,
    address: formatAddress(parts),
    addressParts: parts,
    website: stringOf(card, 'url') || undefined,
    note: stringOf(card, 'note') || undefined,
    photo: safe(() => photoOf(card), undefined),
    book: book.href,
    recent: book.generated === 'recent',
    href: decode(text('href', response)) || undefined,
    etag: decode(text('getetag', response)) || undefined,
    vcard: data,
    firstName: nParts[1] || undefined,
    lastName: nParts[0] || undefined,
    birthday: bday ? dateOnly(String(bday)) : undefined,
    groups: safe(
      () =>
        card
          .getAllProperties('categories')
          .flatMap((p) => p.getValues().flatMap(listOf))
          .map((g) => g.trim())
          .filter(Boolean),
      []
    ),
    userId: book.generated === 'system' && uid ? uid : undefined,
    linkedUser: stringOf(card, 'x-hubbub-userid') || undefined,
    cloudId: stringOf(card, 'cloud') || undefined
  }
}

/** In a group: one of the card's own (CATEGORIES), or an Apple Contacts group it's a member of */
export const inGroup = (c: Contact, name: string): boolean =>
  c.groups.includes(name) || !!c.memberOf?.includes(name)

/** A birthday as YYYY-MM-DD (or --MM-DD), from vCard's forms (19850412, 1985-04-12T00:00:00, --0412) */
function dateOnly(v: string): string | undefined {
  const m = /^(\d{4}|--)-?(\d{2})-?(\d{2})/.exec(v.trim())
  return m ? `${m[1]}-${m[2]}-${m[3]}`.replace(/^---/, '--') : undefined
}

/** Contacts whose name, email, company or phone matches the search, best first */
export function searchContacts(contacts: Contact[], query: string, limit = 8): Contact[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  // A number is found however it's spaced or written: 070-111 22 finds +46 70 111 22 33 (the leading 0
  // is the one dialled at home instead of the country's code)
  const digits = /^[\d\s+()./-]{3,}$/.test(q) ? q.replace(/\D/g, '').replace(/^0(?=\d{3})/, '') : ''
  const scored: [number, Contact][] = []
  for (const c of contacts) {
    const name = c.name.toLowerCase()
    let score = 0
    if (name.startsWith(q)) score = 4
    else if (name.split(/\s+/).some((w) => w.startsWith(q))) score = 3
    else if (c.emails.some((e) => e.value.toLowerCase().startsWith(q))) score = 2
    else if (
      name.includes(q) ||
      c.emails.some((e) => e.value.toLowerCase().includes(q)) ||
      c.organization?.toLowerCase().includes(q) ||
      (digits.length >= 3 && c.phones.some((p) => p.value.replace(/\D/g, '').includes(digits)))
    )
      score = 1
    if (score) scored.push([score - (c.recent ? 0.5 : 0), c])
  }
  return scored
    .sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name))
    .slice(0, limit)
    .map(([, c]) => c)
}

/** One of the server's users as a contact, in the server's own address book (`book`) */
export function serverPerson(u: { id: string; name: string; email?: string }, book: string): Contact {
  return {
    uid: u.id,
    name: u.name || u.id,
    emails: u.email ? [{ value: u.email }] : [],
    phones: [],
    book,
    recent: false,
    groups: [],
    userId: u.id
  }
}

const byContactName = (a: Contact, b: Contact): number =>
  a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })

/**
 * Everyone, as one list: your own contacts, the server's users, and the recently contacted that are
 * neither (by their addresses; marked `recent`). Someone who is both a contact and a user is one entry:
 * your contact, with their user id for messages and calls. A card is matched to the user it is about
 * (X-HUBBUB-USERID), else by an email address. `server` is the server's users alone, with the same entries
 * for those you keep a contact for. You (`me`) are never among the recently contacted.
 */
export function mergeEveryone(
  saved: Contact[],
  people: Contact[],
  me?: { userId?: string; emails: string[] }
): { all: Contact[]; server: Contact[] } {
  const byUser = new Map<string, Contact>()
  const byEmail = new Map<string, Contact>()
  for (const p of people) {
    if (!p.userId) continue
    byUser.set(p.userId, p)
    for (const e of p.emails) byEmail.set(e.value.toLowerCase(), p)
  }
  /** The merged entry for each user that has one */
  const merged = new Map<string, Contact>()
  const own: Contact[] = []
  const recent: Contact[] = []
  for (const c of saved) {
    if (c.userId) continue
    if (c.recent) {
      recent.push(c)
      continue
    }
    const person =
      (c.linkedUser && byUser.get(c.linkedUser)) ||
      c.emails.map((e) => byEmail.get(e.value.toLowerCase())).find(Boolean)
    if (!person?.userId) {
      own.push(c)
      continue
    }
    const entry: Contact = { ...c, userId: person.userId }
    own.push(entry)
    if (!merged.has(person.userId)) merged.set(person.userId, entry)
  }
  const server = people.filter((p) => p.userId).map((p) => merged.get(p.userId!) ?? p)
  const all = [...own, ...people.filter((p) => p.userId && !merged.has(p.userId))]
  // The recently contacted that aren't someone already listed (nor each other, by address). One of the
  // server's users has their Cloud ID there ("bob@cloud.example"), often with no address
  const known = new Set(all.flatMap((c) => c.emails.map((e) => e.value.toLowerCase())))
  const mine = new Set(me?.emails.map((e) => e.toLowerCase()))
  for (const c of recent) {
    const keys = c.emails.map((e) => e.value.toLowerCase())
    const cloudUser = c.cloudId?.slice(0, c.cloudId.lastIndexOf('@'))
    if (keys.some((k) => known.has(k) || mine.has(k))) continue
    if (cloudUser && (byUser.has(cloudUser) || cloudUser === me?.userId)) continue
    for (const k of keys) known.add(k)
    all.push(c)
  }
  return { all: all.sort(byContactName), server: server.sort(byContactName) }
}

/** What the contact form edits */
export interface ContactDraft {
  firstName: string
  lastName: string
  organization: string
  title: string
  emails: ContactValue[]
  phones: ContactValue[]
  address: AddressParts
  website: string
  note: string
  birthday: string
  groups: string[]
}

export const emptyAddress = (): AddressParts => ({ street: '', city: '', region: '', code: '', country: '' })

export function draftOf(c: Contact | undefined): ContactDraft {
  return {
    // A card without a name of its own is shown by its company or number: that isn't a first name
    firstName: c?.firstName ?? (c && !c.lastName && !c.nameFrom ? c.name : ''),
    lastName: c?.lastName ?? '',
    organization: c?.organization ?? '',
    title: c?.title ?? '',
    emails: c?.emails.map((e) => ({ ...e })) ?? [],
    phones: c?.phones.map((p) => ({ ...p })) ?? [],
    address: { ...emptyAddress(), ...c?.addressParts },
    website: c?.website ?? '',
    note: c?.note ?? '',
    birthday: c?.birthday ?? '',
    groups: [...(c?.groups ?? [])]
  }
}

/** The name a draft shows as: first and last name, else the company, else the first email address */
export const draftName = (d: ContactDraft): string =>
  [d.firstName.trim(), d.lastName.trim()].filter(Boolean).join(' ') ||
  d.organization.trim() ||
  d.emails.find((e) => e.value.trim())?.value.trim() ||
  ''

const stamp = (now: Date): string => now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')

/**
 * The vCard for a draft: the contact's card with the form's fields changed, keeping everything the form
 * doesn't show (pictures, anniversaries, Nextcloud's own fields); a new card (vCard 3.0, as Nextcloud
 * Contacts makes them) when there is none.
 */
export function writeVcard(
  draft: ContactDraft,
  base?: string,
  now = new Date(),
  newUid: string = crypto.randomUUID()
): string {
  const card = base
    ? new ICAL.Component(ICAL.parse(base))
    : new ICAL.Component(
        ICAL.parse(
          `BEGIN:VCARD\r\nVERSION:3.0\r\nPRODID:-//Hubbub//Contacts//EN\r\nUID:${newUid}\r\nEND:VCARD`
        )
      )
  const set = (name: string, value: string | string[] | null): void => {
    if (
      value === null ||
      (typeof value === 'string' && !value.trim()) ||
      (Array.isArray(value) && !value.some((v) => v.trim()))
    ) {
      card.removeAllProperties(name)
    } else {
      const p = card.getFirstProperty(name) ?? card.addPropertyWithValue(name, '')
      p.setValue(value as string)
    }
  }
  const many = (name: string, list: ContactValue[], prefix = ''): void => {
    card.removeAllProperties(name)
    for (const v of list) {
      if (!v.value.trim()) continue
      const p = new ICAL.Property(name, card)
      p.setValue(`${prefix}${v.value.trim()}`)
      if (v.type) p.setParameter('type', v.type.toUpperCase())
      card.addProperty(p)
    }
  }
  const fn = draftName(draft)
  set('fn', fn)
  set('n', [draft.lastName.trim(), draft.firstName.trim(), '', '', ''])
  set('org', draft.organization.trim() ? [draft.organization.trim()] : null)
  set('title', draft.title)
  many('email', draft.emails)
  many('tel', draft.phones)
  const a = draft.address
  const hasAddress = [a.street, a.city, a.region, a.code, a.country].some((x) => x.trim())
  // Keeps the address's kind (TYPE=HOME, …) when there was one
  if (hasAddress)
    set('adr', ['', '', a.street.trim(), a.city.trim(), a.region.trim(), a.code.trim(), a.country.trim()])
  else card.removeAllProperties('adr')
  set('url', draft.website)
  set('note', draft.note)
  if (/^(\d{4}|--)-\d{2}-\d{2}$/.test(draft.birthday)) {
    card.removeAllProperties('bday')
    const p = new ICAL.Property('bday', card)
    p.setValue(
      draft.birthday.startsWith('--') ? draft.birthday.replace(/-/g, '').replace(/^/, '--') : draft.birthday
    )
    card.addProperty(p)
  } else card.removeAllProperties('bday')
  card.removeAllProperties('categories')
  const groups = [...new Set(draft.groups.map((g) => g.trim()).filter(Boolean))]
  if (groups.length) {
    const p = new ICAL.Property('categories', card)
    p.setValues(groups)
    card.addProperty(p)
  }
  set('rev', stamp(now))
  return card.toString()
}
