import type { GraphRequest } from '@shared/microsoft'
import type { MailAddress } from '@shared/mail'
import type { Contact, ContactValue } from './contacts'

// A Microsoft 365 organization's directory, as Hubbub reads it from Graph: everyone in it (/users, with the
// User.ReadBasic.All permission: their names, addresses and pictures only) and the people you work with
// (/me/people, with People.Read: also their job title, department, office and phones). Searched as you
// type: the directory of a large organization is never read whole.

/** Someone in the directory (User.ReadBasic.All reads no more than these) */
export interface GraphUser {
  id: string
  displayName?: string | null
  givenName?: string | null
  surname?: string | null
  mail?: string | null
  userPrincipalName?: string | null
}

/** Someone you work with, as the People API ranks them */
export interface GraphPerson {
  id: string
  displayName?: string | null
  givenName?: string | null
  surname?: string | null
  jobTitle?: string | null
  department?: string | null
  officeLocation?: string | null
  companyName?: string | null
  userPrincipalName?: string | null
  scoredEmailAddresses?: { address?: string | null; relevanceScore?: number | null }[] | null
  phones?: { type?: string | null; number?: string | null }[] | null
  personType?: { class?: string | null; subclass?: string | null } | null
}

/** A person from the directory or the People API, as Hubbub shows them */
export interface DirectoryPerson {
  /** Their id in the directory (or the People API's) */
  id: string
  name: string
  email?: string
  firstName?: string
  lastName?: string
  title?: string
  department?: string
  office?: string
  company?: string
  phones: ContactValue[]
  /** From the People API: someone you work with, with what it tells of them */
  workedWith?: boolean
}

/** Only what's shown is asked for */
export const USER_FIELDS = 'id,displayName,givenName,surname,mail,userPrincipalName'
export const PEOPLE_FIELDS =
  'id,displayName,givenName,surname,jobTitle,department,officeLocation,companyName,userPrincipalName,scoredEmailAddresses,phones,personType'

/** A page of the directory */
export const DIRECTORY_PAGE = 50

/** The words typed, for inside a quoted $search value: quotes and backslashes escaped, spaces tidied */
export function searchTerm(query: string): string {
  return query
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[\\"]/g, (c) => `\\${c}`)
}

/**
 * The request for a page of the directory: everyone by name, or those whose name or address has a word
 * starting with what's typed. Searching and counting need ConsistencyLevel: eventual.
 */
export function directoryRequest(
  query: string,
  top = DIRECTORY_PAGE
): Required<Pick<GraphRequest, 'query' | 'headers'>> {
  const term = searchTerm(query)
  return {
    query: {
      ...(term ? { $search: `"displayName:${term}" OR "mail:${term}"` } : {}),
      $select: USER_FIELDS,
      $orderby: 'displayName',
      $top: top,
      $count: 'true'
    },
    headers: { ConsistencyLevel: 'eventual' }
  }
}

/** The request for the people you work with who match what's typed (best first) */
export function peopleRequest(query: string, top = 10): Pick<GraphRequest, 'query'> {
  const term = searchTerm(query)
  return { query: { ...(term ? { $search: `"${term}"` } : {}), $select: PEOPLE_FIELDS, $top: top } }
}

const clean = (v: string | null | undefined): string | undefined => v?.trim() || undefined

/** An address to write to: the mail, else a sign-in name that is one (a guest's has #EXT# in it) */
const addressOf = (mail?: string | null, upn?: string | null): string | undefined => {
  const m = clean(mail)
  if (m) return m
  const u = clean(upn)
  return u && /^[^@\s#]+@[^@\s]+\.[^@\s]+$/.test(u) ? u : undefined
}

export function directoryPerson(u: GraphUser): DirectoryPerson | null {
  const email = addressOf(u.mail, u.userPrincipalName)
  const firstName = clean(u.givenName)
  const lastName = clean(u.surname)
  const name = clean(u.displayName) || [firstName, lastName].filter(Boolean).join(' ') || email
  if (!u.id || !name) return null
  return {
    id: u.id,
    name,
    ...(email ? { email } : {}),
    ...(firstName ? { firstName } : {}),
    ...(lastName ? { lastName } : {}),
    phones: []
  }
}

/** Graph's kinds of phone, as a contact's types */
const PHONE_TYPES: Record<string, string> = {
  business: 'work',
  mobile: 'cell',
  home: 'home',
  homeFax: 'fax',
  businessFax: 'fax',
  otherFax: 'fax',
  pager: 'pager'
}

/** Someone you work with (not a group or a list), or null */
export function personOf(p: GraphPerson): DirectoryPerson | null {
  if (p.personType?.class && p.personType.class !== 'Person') return null
  const email = addressOf(
    [...(p.scoredEmailAddresses ?? [])].sort((a, b) => (b.relevanceScore ?? 0) - (a.relevanceScore ?? 0))[0]
      ?.address,
    p.userPrincipalName
  )
  const base = directoryPerson({ ...p, mail: email })
  if (!base) return null
  const phones = (p.phones ?? [])
    .filter((x) => clean(x.number))
    .map((x) => ({ value: clean(x.number)!, type: PHONE_TYPES[x.type ?? ''] ?? 'other' }))
  const title = clean(p.jobTitle)
  const department = clean(p.department)
  const office = clean(p.officeLocation)
  const company = clean(p.companyName)
  return {
    ...base,
    ...(title ? { title } : {}),
    ...(department ? { department } : {}),
    ...(office ? { office } : {}),
    ...(company ? { company } : {}),
    phones,
    workedWith: true
  }
}

const key = (email: string | undefined): string => email?.toLowerCase() ?? ''

/**
 * Someone from the directory with what the People API tells of them (job title, department, office,
 * phones), when it knows them by the same address
 */
export function withDetails(person: DirectoryPerson, known: DirectoryPerson[]): DirectoryPerson {
  const k = key(person.email)
  const p = k ? known.find((x) => key(x.email) === k) : undefined
  if (!p) return person
  return {
    ...p,
    ...person,
    phones: person.phones.length ? person.phones : p.phones,
    workedWith: true
  }
}

/**
 * Suggestions to write to or invite, after your own: each list in order (the people you work with before
 * the rest of the directory), each address once, none of `exclude`, at most `limit`
 */
export function rankSuggestions(
  lists: DirectoryPerson[][],
  exclude: Set<string> = new Set(),
  limit = 8
): (MailAddress & { title?: string })[] {
  const seen = new Set(exclude)
  const out: (MailAddress & { title?: string })[] = []
  for (const list of lists)
    for (const p of list) {
      const k = key(p.email)
      if (!k || seen.has(k)) continue
      seen.add(k)
      out.push({ name: p.name, email: p.email!, ...(p.title ? { title: p.title } : {}) })
      if (out.length >= limit) return out
    }
  return out
}

/** As a contact (read-only, in no address book of yours), for what works with contacts */
export function directoryContact(p: DirectoryPerson, book: string): Contact {
  return {
    uid: p.id,
    name: p.name,
    emails: p.email ? [{ value: p.email, type: 'work' }] : [],
    phones: p.phones,
    ...(p.company || p.department
      ? { organization: [p.company, p.department].filter(Boolean).join(' · ') }
      : {}),
    ...(p.title ? { title: p.title } : {}),
    ...(p.office ? { address: p.office } : {}),
    ...(p.firstName ? { firstName: p.firstName } : {}),
    ...(p.lastName ? { lastName: p.lastName } : {}),
    book,
    recent: false,
    groups: []
  }
}
