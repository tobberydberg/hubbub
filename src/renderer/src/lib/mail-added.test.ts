import { describe, expect, it } from 'vitest'
import {
  addedFor,
  cleanAdded,
  EVERY_SERVER,
  homeServer,
  leftOutOfUnified,
  mailAccountRows,
  moved,
  newAddedId,
  prefsWithoutAdded,
  shownIn,
  unifiedAccounts,
  withServers,
  withSkip,
  withUnified,
  type AddedMailAccount
} from './mail-added'

const A = 'added-aaaaaaaaaaaa'
const B = 'added-bbbbbbbbbbbb'
const list: AddedMailAccount[] = [
  { id: A, kind: 'google', email: 'anna@gmail.example' },
  { id: B, kind: 'other', email: 'anna@club.example', servers: ['s2'], notUnified: true }
]

describe('newAddedId', () => {
  it('makes an id of the added kind', () => {
    expect(newAddedId()).toMatch(/^added-[0-9a-f]{12}$/)
    expect(newAddedId(() => 0.99)).toBe('added-ffffffffffff')
  })
})

describe('cleanAdded', () => {
  it('keeps well-formed accounts once, in order', () => {
    expect(
      cleanAdded([
        list[0],
        { id: 'nope', kind: 'google', email: 'x' },
        { ...list[0], email: 'again' },
        { id: B, kind: 'strange', email: 7, servers: ['s2', 3], notUnified: 1 }
      ])
    ).toEqual([list[0], { id: B, kind: 'other', email: '', servers: ['s2'], notUnified: true }])
    expect(cleanAdded(undefined)).toEqual([])
  })
})

describe('where an account shows', () => {
  it('shows in every server unless chosen', () => {
    expect(shownIn(list[0], 's1')).toBe(true)
    expect(shownIn(list[1], 's1')).toBe(false)
    expect(addedFor(list, 's1').map((a) => a.id)).toEqual([A])
    expect(addedFor(list, 's2').map((a) => a.id)).toEqual([A, B])
  })

  it('belongs with the first server that shows it', () => {
    expect(homeServer(list[0], ['s1', 's2'])).toBe('s1')
    expect(homeServer(list[1], ['s1', 's2'])).toBe('s2')
    expect(homeServer(list[1], ['s1'])).toBeUndefined()
  })

  it('is chosen per account: some servers, or every one again', () => {
    const some = withServers(list, A, ['s1', 's1'])
    expect(some[0].servers).toEqual(['s1'])
    expect(withServers(some, A, null)[0]).toEqual(list[0])
    expect(some[1]).toBe(list[1])
  })
})

describe('All inboxes', () => {
  it('leaves out added accounts as chosen, and a server’s own per server', () => {
    const skip = { s1: ['7'] }
    expect(leftOutOfUnified(B, 's1', list, skip)).toBe(true)
    expect(leftOutOfUnified(A, 's1', list, skip)).toBe(false)
    expect(leftOutOfUnified('7', 's1', list, skip)).toBe(true)
    expect(leftOutOfUnified('7', 's2', list, skip)).toBe(false)
    expect(unifiedAccounts([{ id: '7' }, { id: A }, { id: B }], 's1', list, skip)).toEqual([{ id: A }])
  })

  it('takes an account in and out', () => {
    expect(withUnified(list, B, true)[1].notUnified).toBeUndefined()
    expect(withUnified(list, A, false)[0].notUnified).toBe(true)
    expect(withSkip({}, 's1', '7', false)).toEqual({ s1: ['7'] })
    expect(withSkip({ s1: ['7'] }, 's1', '7', true)).toEqual({})
    expect(withSkip({ s1: ['7', '8'] }, 's1', '7', true)).toEqual({ s1: ['8'] })
  })
})

describe('moved', () => {
  it('moves an account up or down, not past the ends', () => {
    expect(moved(list, B, -1).map((a) => a.id)).toEqual([B, A])
    expect(moved(list, A, 1).map((a) => a.id)).toEqual([B, A])
    expect(moved(list, A, -1)).toBe(list)
    expect(moved(list, 'nope', 1)).toBe(list)
  })
})

describe('prefsWithoutAdded', () => {
  it('forgets the account, its name, its addresses and its folding', () => {
    const next = prefsWithoutAdded(
      {
        mailAdded: list,
        mailAccountNames: { [EVERY_SERVER]: { [A]: 'Private', [B]: 'Club' }, s1: { '7': 'Work' } },
        mailIdentities: { [A]: [{ id: 'x' }], s1: [] },
        mailCollapsedAccounts: { s1: [A, 'unified'], s2: [] }
      },
      A
    )
    expect(next).toEqual({
      mailAdded: [list[1]],
      mailAccountNames: { [EVERY_SERVER]: { [B]: 'Club' }, s1: { '7': 'Work' } },
      mailIdentities: { s1: [] },
      mailCollapsedAccounts: { s1: ['unified'], s2: [] }
    })
  })
})

describe('mailAccountRows', () => {
  it('lists each server’s own accounts and Microsoft ones, then the added ones', () => {
    const rows = mailAccountRows({
      order: ['s1', 's2'],
      own: {
        s1: {
          kind: 'nextcloud',
          accounts: [
            { id: '7', email: 'anna@example.com' },
            { id: 'ms:m1', email: 'anna.berg@example.org' },
            { id: A, email: 'anna@gmail.example' }
          ]
        },
        s2: { kind: 'imap', accounts: [{ id: 's2', email: 'anna@club.example' }] }
      },
      microsoft: [{ id: 'm1', email: 'anna.berg@example.org', serverId: 's1' }],
      added: list,
      names: { s1: { '7': 'Work' }, [EVERY_SERVER]: { [A]: ' Private ' } }
    })
    expect(rows.map((r) => [r.key, r.kind, r.name, r.email])).toEqual([
      ['s1/7', 'nextcloud', 'Work', 'anna@example.com'],
      ['s1/ms:m1', 'microsoft', '', 'anna.berg@example.org'],
      ['s2/s2', 'imap', '', 'anna@club.example'],
      [A, 'google', 'Private', 'anna@gmail.example'],
      [B, 'other', '', 'anna@club.example']
    ])
    expect(rows[3].added).toBe(list[0])
    expect(rows[3].serverId).toBeUndefined()
  })
})
