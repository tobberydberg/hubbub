import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { GraphRequest, GraphResponse } from '@shared/microsoft'

// The company directory against a Graph that answers as Microsoft's does: a page of everyone, the next
// page by Graph's own link, searching with the header it needs, the people you work with, and waiting
// when Graph throttles (nothing more is asked until it said)

type Handler = (req: GraphRequest) => GraphResponse
let handle: Handler
const asked: GraphRequest[] = []
const nextcloudUsers = vi.hoisted(() => ({
  list: [] as { id: string; name: string; email?: string }[],
  calls: 0
}))
vi.mock('@renderer/api/nextcloud', () => ({
  nextcloud: () => ({
    users: async (search: string) => {
      nextcloudUsers.calls++
      return {
        users: nextcloudUsers.list.filter((u) => u.email?.toLowerCase().includes(search.toLowerCase())),
        count: 0
      }
    }
  })
}))

const ok = (data: unknown): GraphResponse => ({ ok: true, status: 200, data })

let dir: typeof import('./ms-directory')

beforeEach(async () => {
  vi.resetModules()
  asked.length = 0
  nextcloudUsers.list = []
  nextcloudUsers.calls = 0
  vi.stubGlobal('window', {
    hubbub: {
      microsoft: {
        graph: async (_ms: string, req: GraphRequest) => {
          asked.push(req)
          return handle(req)
        }
      }
    }
  })
  dir = await import('./ms-directory')
})

describe('directoryPage', () => {
  it('reads a page by name, then the next by Graph’s link with the same header', async () => {
    handle = (req) =>
      req.path === '/users'
        ? ok({
            '@odata.count': 3,
            value: [
              { id: 'u1', displayName: 'Ann', mail: 'ann@x.test' },
              { id: 'u2', displayName: '' }
            ],
            '@odata.nextLink': 'https://graph.microsoft.com/v1.0/users?$skiptoken=2'
          })
        : ok({ value: [{ id: 'u3', displayName: 'Cy', mail: 'cy@x.test' }] })
    const first = await dir.directoryPage('ms1', '')
    expect(first).toEqual({
      people: [{ id: 'u1', name: 'Ann', email: 'ann@x.test', phones: [] }],
      next: 'https://graph.microsoft.com/v1.0/users?$skiptoken=2',
      count: 3
    })
    expect(asked[0].headers).toEqual({ ConsistencyLevel: 'eventual' })
    expect(asked[0].query).toMatchObject({ $orderby: 'displayName', $count: 'true' })
    const second = await dir.directoryPage('ms1', '', first.next)
    expect(second.people.map((p) => p.name)).toEqual(['Cy'])
    expect(asked[1]).toMatchObject({ path: first.next, headers: { ConsistencyLevel: 'eventual' } })
    expect(asked[1].query).toBeUndefined()
  })

  it('searches with what’s typed, quotes escaped', async () => {
    handle = () => ok({ value: [] })
    await dir.directoryPage('ms1', 'O"Brien')
    expect(asked[0].query?.$search).toBe('"displayName:O\\"Brien" OR "mail:O\\"Brien"')
  })

  it('waits when Graph throttles: nothing more is asked of it until then', async () => {
    handle = () => ({ ok: false, status: 429, data: null, error: 'Too many requests', retryAfter: 30 })
    await expect(dir.directoryPage('ms1', 'a')).rejects.toMatchObject({ status: 429 })
    await expect(dir.directoryPage('ms1', 'ab')).rejects.toMatchObject({ status: 429 })
    expect(asked).toHaveLength(1)
    // Another account isn't held up
    handle = () => ok({ value: [] })
    await expect(dir.directoryPage('ms2', 'a')).resolves.toMatchObject({ people: [] })
  })
})

describe('workedWith and personDetails', () => {
  const people = [
    {
      id: 'p1',
      displayName: 'Ann Lee',
      jobTitle: 'Developer',
      scoredEmailAddresses: [{ address: 'ann@x.test' }],
      personType: { class: 'Person' }
    },
    { id: 'g1', displayName: 'All', personType: { class: 'Group' } }
  ]

  it('gives the people you work with (no groups), once for the same search', async () => {
    handle = () => ok({ value: people })
    const a = await dir.workedWith('ms1', 'Ann')
    const b = await dir.workedWith('ms1', 'ann ')
    expect(a.map((p) => p.name)).toEqual(['Ann Lee'])
    expect(b).toBe(a)
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ path: '/me/people', query: { $search: '"Ann"' } })
  })

  it('adds what the People API knows to someone from the directory', async () => {
    handle = () => ok({ value: people })
    const d = await dir.personDetails('ms1', { id: 'u1', name: 'Ann Lee', email: 'ann@x.test', phones: [] })
    expect(d).toMatchObject({ id: 'u1', title: 'Developer', workedWith: true })
    // Without an address, or one known already: nothing asked
    const n = asked.length
    await dir.personDetails('ms1', { id: 'u2', name: 'Room', phones: [] })
    await dir.personDetails('ms1', d)
    expect(asked).toHaveLength(n)
  })

  it('leaves someone as they are when the People API can’t be read', async () => {
    handle = () => ({ ok: false, status: 403, data: null, error: 'Access is denied' })
    const p = { id: 'u1', name: 'Ann', email: 'ann@x.test', phones: [] }
    expect(await dir.personDetails('ms1', p)).toEqual(p)
  })
})

describe('orgName', () => {
  it('reads the organization’s name once', async () => {
    handle = () => ok({ value: [{ displayName: ' Contoso ' }] })
    expect(await dir.orgName('ms1')).toBe('Contoso')
    expect(await dir.orgName('ms1')).toBe('Contoso')
    expect(asked).toHaveLength(1)
  })
  it('null when it can’t be read, and asked again next time', async () => {
    handle = () => ({ ok: false, status: 403, data: null, error: 'denied' })
    expect(await dir.orgName('ms1')).toBeNull()
    handle = () => ok({ value: [] })
    expect(await dir.orgName('ms1')).toBeNull()
    expect(asked).toHaveLength(2)
  })
})

describe('serverUserByEmail', () => {
  it('finds the Nextcloud user with exactly that address', async () => {
    nextcloudUsers.list = [
      { id: 'alice2', name: 'A', email: 'alice@example.test.other' },
      { id: 'alice', name: 'Alice', email: 'Alice@Example.test' }
    ]
    expect(await dir.serverUserByEmail('srv', 'alice@example.test')).toBe('alice')
    expect(await dir.serverUserByEmail('srv', 'nobody@example.test')).toBeUndefined()
  })
})
