import { describe, expect, it } from 'vitest'
import { groupByOwner, ownerKey, ownFirstByOwner } from './calendar-owners'

const cal = (name: string, sharedBy?: string, sharedById?: string, federated?: boolean) => ({
  name,
  ...(sharedBy ? { sharedBy } : {}),
  ...(sharedById ? { sharedById } : {}),
  ...(federated ? { federated } : {})
})

describe('groupByOwner', () => {
  it('groups by who shared them, the people and their calendars A–Z', () => {
    const groups = groupByOwner([
      cal('Personal'),
      cal('On-call', 'Team Calendar Bot', 'teambot'),
      cal('Holidays', 'Anna Andersson', 'anna'),
      cal('work', 'Bob Berg', 'bob'),
      cal('Family', 'Anna Andersson', 'anna'),
      cal('Birthdays', 'Bob Berg', 'bob')
    ])
    expect(groups.map((g) => [g.name, g.items.map((c) => c.name)])).toEqual([
      ['Anna Andersson', ['Family', 'Holidays']],
      ['Bob Berg', ['Birthdays', 'work']],
      ['Team Calendar Bot', ['On-call']]
    ])
    expect(groups.map((g) => g.key)).toEqual(['user:anna', 'user:bob', 'user:teambot'])
  })

  it('leaves out your own calendars, and has nothing for none shared', () => {
    expect(groupByOwner([cal('Personal'), cal('Work')])).toEqual([])
    expect(groupByOwner([])).toEqual([])
  })

  it('keeps two people of the same name apart, by their user ids', () => {
    const groups = groupByOwner([cal('A', 'Sam Lee', 'sam2'), cal('B', 'Sam Lee', 'sam1')])
    expect(groups.map((g) => [g.key, g.items.map((c) => c.name)])).toEqual([
      ['user:sam1', ['B']],
      ['user:sam2', ['A']]
    ])
  })

  it('groups a calendar from another server apart from this server’s people', () => {
    const groups = groupByOwner([
      cal('Team rota', 'Another server', undefined, true),
      cal('Rota', 'Another server', undefined, true),
      cal('Family', 'Anna Andersson', 'anna'),
      cal('Lunch', 'Another server', 'another')
    ])
    expect(groups.map((g) => [g.key, g.federated, g.items.map((c) => c.name)])).toEqual([
      ['user:anna', false, ['Family']],
      ['user:another', false, ['Lunch']],
      ['remote:', true, ['Rota', 'Team rota']]
    ])
    // The same person on another server is someone else
    expect(ownerKey(cal('X', 'Anna', 'anna', true))).not.toBe(ownerKey(cal('X', 'Anna', 'anna')))
  })

  it('sorts in the language the app speaks', () => {
    const shared = [cal('x', 'Örjan', 'o'), cal('y', 'Zoe', 'z'), cal('z', 'Åsa', 'a')]
    expect(groupByOwner(shared, 'sv').map((g) => g.name)).toEqual(['Zoe', 'Åsa', 'Örjan'])
    expect(groupByOwner(shared, 'en').map((g) => g.name)).toEqual(['Åsa', 'Örjan', 'Zoe'])
  })

  it('sorts names with numbers as people read them, ignoring case', () => {
    const groups = groupByOwner([
      cal('Team 10', 'bob', 'bob'),
      cal('team 9', 'Bob', 'bob'),
      cal('Alpha', 'bob', 'bob')
    ])
    expect(groups[0].items.map((c) => c.name)).toEqual(['Alpha', 'team 9', 'Team 10'])
  })

  it('groups by name when there is no user id', () => {
    const groups = groupByOwner([cal('A', 'Bob Berg'), cal('B', 'bob berg')])
    expect(groups).toHaveLength(1)
    expect(groups[0].key).toBe('user:bob berg')
  })

  it('doesn’t change what it was given', () => {
    const list = [cal('B', 'Bob', 'bob'), cal('A', 'Bob', 'bob')]
    groupByOwner(list)
    expect(list.map((c) => c.name)).toEqual(['B', 'A'])
  })
})

describe('ownFirstByOwner', () => {
  it('keeps your own first, as they were, then the shared ones by person', () => {
    expect(
      ownFirstByOwner([
        cal('Work'),
        cal('Holidays', 'Bob Berg', 'bob'),
        cal('Family', 'Anna Andersson', 'anna'),
        cal('Personal')
      ]).map((c) => c.name)
    ).toEqual(['Work', 'Personal', 'Family', 'Holidays'])
  })
})
