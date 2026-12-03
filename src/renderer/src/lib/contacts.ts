import ICAL from 'ical.js'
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
  /** One of the server's users (in its Accounts book): their user id */
  userId?: string
  /** A card of yours about one of the server's users (X-HUBBUB-USERID), as a VIP card says who */
  linkedUser?: string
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
    const type = String(p.getParameter('type') ?? 'jpeg').toLowerCase()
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

/** The contacts of an address book from a CardDAV REPORT */
export function parseContacts(xml: string, book: AddressBook): Contact[] {
  const contacts: Contact[] = []
  for (const response of element('response', xml)) {
    const data = decode(text('address-data', response))
    if (!data.includes('BEGIN:VCARD')) continue
    let card: ICAL.Component
    try {
      card = new ICAL.Component(ICAL.parse(data))
    } catch {
      continue
    }
    const org = card.getFirstPropertyValue('org') as unknown
    const n = card.getFirstPropertyValue('n') as unknown
    const nParts = Array.isArray(n) ? n.map((x) => (Array.isArray(x) ? x.join(' ') : String(x ?? ''))) : []
    const fromN = [nParts[1], nParts[0]].filter(Boolean).join(' ')
    const parts = addressPartsOf(card)
    const bday = card.getFirstPropertyValue('bday') as unknown
    const uid = String(card.getFirstPropertyValue('uid') ?? '')
    const emails = values(card, 'email')
    const name = String(card.getFirstPropertyValue('fn') ?? '').trim() || fromN || emails[0]?.value
    if (!name) continue
    contacts.push({
      uid: uid || `${book.href}#${contacts.length}`,
      name,
      emails,
      phones: values(card, 'tel'),
      organization:
        (Array.isArray(org)
          ? org.filter(Boolean).join(', ')
          : String(org ?? '')
              .split(';')
              .filter(Boolean)
              .join(', ')) || undefined,
      title: String(card.getFirstPropertyValue('title') ?? '') || undefined,
      address: formatAddress(parts),
      addressParts: parts,
      website: String(card.getFirstPropertyValue('url') ?? '') || undefined,
      note: String(card.getFirstPropertyValue('note') ?? '') || undefined,
      photo: photoOf(card),
      book: book.href,
      recent: book.generated === 'recent',
      href: decode(text('href', response)) || undefined,
      etag: decode(text('getetag', response)) || undefined,
      vcard: data,
      firstName: nParts[1] || undefined,
      lastName: nParts[0] || undefined,
      birthday: bday ? dateOnly(String(bday)) : undefined,
      groups: card
        .getAllProperties('categories')
        .flatMap((p) => p.getValues().flatMap(listOf))
        .map((g) => g.trim())
        .filter(Boolean),
      userId: book.generated === 'system' && uid ? uid : undefined,
      linkedUser: String(card.getFirstPropertyValue('x-hubbub-userid') ?? '') || undefined
    })
  }
  return contacts
}

/** A birthday as YYYY-MM-DD (or --MM-DD), from vCard's forms (19850412, 1985-04-12T00:00:00, --0412) */
function dateOnly(v: string): string | undefined {
  const m = /^(\d{4}|--)-?(\d{2})-?(\d{2})/.exec(v.trim())
  return m ? `${m[1]}-${m[2]}-${m[3]}`.replace(/^---/, '--') : undefined
}

/** Contacts whose name, email, company or phone matches the search, best first */
export function searchContacts(contacts: Contact[], query: string, limit = 8): Contact[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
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
      c.organization?.toLowerCase().includes(q)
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
 * Everyone, as one list: your own contacts (not the recently contacted) and the server's users. Someone
 * who is both is one entry: your contact, with their user id for messages and calls. A card is matched
 * to the user it is about (X-HUBBUB-USERID), else by an email address. `server` is the server's users
 * alone, with the same entries for those you keep a contact for.
 */
export function mergeEveryone(saved: Contact[], people: Contact[]): { all: Contact[]; server: Contact[] } {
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
  for (const c of saved) {
    if (c.recent || c.userId) continue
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
    firstName: c?.firstName ?? (c && !c.lastName ? c.name : ''),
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
