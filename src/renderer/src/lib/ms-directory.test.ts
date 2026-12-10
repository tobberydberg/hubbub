import { describe, expect, it } from 'vitest'
import {
  DIRECTORY_PAGE,
  directoryContact,
  directoryPerson,
  directoryRequest,
  peopleRequest,
  personOf,
  rankSuggestions,
  searchTerm,
  withDetails,
  type DirectoryPerson
} from './ms-directory'

const person = (name: string, email?: string, more: Partial<DirectoryPerson> = {}): DirectoryPerson => ({
  id: name,
  name,
  ...(email ? { email } : {}),
  phones: [],
  ...more
})

describe('searchTerm', () => {
  it('escapes quotes and backslashes, so what’s typed stays inside the quoted value', () => {
    expect(searchTerm('Dana "DJ"')).toBe('Dana \\"DJ\\"')
    expect(searchTerm('a\\b')).toBe('a\\\\b')
    expect(searchTerm('"')).toBe('\\"')
  })
  it('tidies spaces', () => {
    expect(searchTerm('  ann   lee ')).toBe('ann lee')
    expect(searchTerm('   ')).toBe('')
  })
})

describe('directoryRequest', () => {
  it('lists everyone by name a page at a time, with only the fields shown', () => {
    const r = directoryRequest('')
    expect(r.query).toEqual({
      $select: 'id,displayName,givenName,surname,mail,userPrincipalName',
      $orderby: 'displayName',
      $top: DIRECTORY_PAGE,
      $count: 'true'
    })
    expect(r.headers).toEqual({ ConsistencyLevel: 'eventual' })
  })
  it('searches names and addresses, with the header Graph needs for it', () => {
    const r = directoryRequest(' ann ', 10)
    expect(r.query.$search).toBe('"displayName:ann" OR "mail:ann"')
    expect(r.query.$top).toBe(10)
    expect(r.query.$count).toBe('true')
    expect(r.headers.ConsistencyLevel).toBe('eventual')
  })
  it('keeps a quote typed inside the search', () => {
    expect(directoryRequest('O"Brien').query.$search).toBe('"displayName:O\\"Brien" OR "mail:O\\"Brien"')
  })
})

describe('peopleRequest', () => {
  it('searches the people you work with by what’s typed', () => {
    const r = peopleRequest('ann "x"', 5)
    expect(r.query).toMatchObject({ $search: '"ann \\"x\\""', $top: 5 })
    expect(String(r.query?.$select)).toContain('scoredEmailAddresses')
  })
  it('without a search, the most relevant', () => {
    expect(peopleRequest('').query).not.toHaveProperty('$search')
  })
})

describe('directoryPerson', () => {
  it('maps what the directory gives', () => {
    expect(
      directoryPerson({
        id: 'u1',
        displayName: ' Ann Lee ',
        givenName: 'Ann',
        surname: 'Lee',
        mail: 'ann@contoso.test',
        userPrincipalName: 'ann@contoso.test'
      })
    ).toEqual({
      id: 'u1',
      name: 'Ann Lee',
      email: 'ann@contoso.test',
      firstName: 'Ann',
      lastName: 'Lee',
      phones: []
    })
  })
  it('names someone from their first and last name, or their address, when there is no display name', () => {
    expect(directoryPerson({ id: 'u', givenName: 'Ann', surname: 'Lee' })?.name).toBe('Ann Lee')
    expect(directoryPerson({ id: 'u', mail: 'x@y.test' })?.name).toBe('x@y.test')
    expect(directoryPerson({ id: 'u' })).toBeNull()
    expect(directoryPerson({ id: '', displayName: 'X' })).toBeNull()
  })
  it('takes the sign-in name as the address when there is no mail, but not a guest’s', () => {
    expect(directoryPerson({ id: 'u', displayName: 'A', userPrincipalName: 'a@contoso.test' })?.email).toBe(
      'a@contoso.test'
    )
    expect(
      directoryPerson({ id: 'u', displayName: 'G', userPrincipalName: 'g_other.test#EXT#@contoso.test' })
    ).not.toHaveProperty('email')
    expect(
      directoryPerson({ id: 'u', displayName: 'R', mail: '  ', userPrincipalName: 'room' })
    ).not.toHaveProperty('email')
  })
})

describe('personOf', () => {
  it('maps someone you work with, with their details and their best address', () => {
    expect(
      personOf({
        id: 'p1',
        displayName: 'Ann Lee',
        jobTitle: 'Developer',
        department: 'Engineering',
        officeLocation: 'Stockholm',
        companyName: 'Contoso',
        scoredEmailAddresses: [
          { address: 'old@contoso.test', relevanceScore: 2 },
          { address: 'ann@contoso.test', relevanceScore: 9 }
        ],
        phones: [
          { type: 'business', number: '+46 8 1' },
          { type: 'mobile', number: '+46 70 2' },
          { type: 'businessFax', number: '+46 8 3' },
          { type: 'radio', number: '+46 8 4' },
          { type: 'home', number: ' ' }
        ],
        personType: { class: 'Person', subclass: 'OrganizationUser' }
      })
    ).toEqual({
      id: 'p1',
      name: 'Ann Lee',
      email: 'ann@contoso.test',
      title: 'Developer',
      department: 'Engineering',
      office: 'Stockholm',
      company: 'Contoso',
      phones: [
        { value: '+46 8 1', type: 'work' },
        { value: '+46 70 2', type: 'cell' },
        { value: '+46 8 3', type: 'fax' },
        { value: '+46 8 4', type: 'other' }
      ],
      workedWith: true
    })
  })
  it('leaves out groups, and takes someone without a kind', () => {
    expect(personOf({ id: 'g', displayName: 'All staff', personType: { class: 'Group' } })).toBeNull()
    expect(personOf({ id: 'p', displayName: 'Pat' })).toMatchObject({ name: 'Pat', phones: [] })
    expect(personOf({ id: 'p', personType: { class: 'Person' } })).toBeNull()
  })
})

describe('withDetails', () => {
  const known = [
    person('Ann Lee', 'ANN@contoso.test', { title: 'Developer', phones: [{ value: '1', type: 'work' }] })
  ]
  it('adds what the People API knows of the same address', () => {
    const d = withDetails(person('Ann Lee (Sales)', 'ann@contoso.test', { id: 'u1' }), known)
    expect(d).toMatchObject({ id: 'u1', name: 'Ann Lee (Sales)', title: 'Developer', workedWith: true })
    expect(d.phones).toEqual([{ value: '1', type: 'work' }])
  })
  it('leaves someone else, or someone without an address, as they are', () => {
    const p = person('Bo', 'bo@contoso.test')
    expect(withDetails(p, known)).toBe(p)
    const q = person('No address')
    expect(withDetails(q, known)).toBe(q)
  })
})

describe('rankSuggestions', () => {
  it('keeps the lists’ order: the people you work with before the rest of the directory', () => {
    const r = rankSuggestions([
      [person('Bo', 'bo@x.test', { title: 'Boss' })],
      [person('Ann', 'ann@x.test'), person('Bo again', 'BO@x.test')]
    ])
    expect(r).toEqual([
      { name: 'Bo', email: 'bo@x.test', title: 'Boss' },
      { name: 'Ann', email: 'ann@x.test' }
    ])
  })
  it('leaves out addresses already suggested (your own contacts) or chosen, and those without one', () => {
    const r = rankSuggestions(
      [[person('Ann', 'Ann@x.test'), person('Room')], [person('Cy', 'cy@x.test')]],
      new Set(['ann@x.test'])
    )
    expect(r.map((x) => x.email)).toEqual(['cy@x.test'])
  })
  it('stops at the limit', () => {
    const many = Array.from({ length: 20 }, (_, i) => person(`P${i}`, `p${i}@x.test`))
    expect(rankSuggestions([many], undefined, 3)).toHaveLength(3)
    expect(rankSuggestions([many])).toHaveLength(8)
  })
})

describe('directoryContact', () => {
  it('is a read-only contact with what the person has', () => {
    const c = directoryContact(
      person('Ann Lee', 'ann@x.test', {
        firstName: 'Ann',
        lastName: 'Lee',
        title: 'Dev',
        company: 'Contoso',
        department: 'Eng',
        office: 'Stockholm',
        phones: [{ value: '1', type: 'work' }]
      }),
      'ms:dir'
    )
    expect(c).toEqual({
      uid: 'Ann Lee',
      name: 'Ann Lee',
      emails: [{ value: 'ann@x.test', type: 'work' }],
      phones: [{ value: '1', type: 'work' }],
      organization: 'Contoso · Eng',
      title: 'Dev',
      address: 'Stockholm',
      firstName: 'Ann',
      lastName: 'Lee',
      book: 'ms:dir',
      recent: false,
      groups: []
    })
    expect(directoryContact(person('Room'), 'b')).toMatchObject({ emails: [], phones: [] })
    expect(directoryContact(person('Room'), 'b')).not.toHaveProperty('organization')
  })
})
