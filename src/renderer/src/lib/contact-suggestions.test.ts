import { describe, expect, it } from 'vitest'
import type { Contact } from './contacts'
import { isMachine, splitName, suggestionsFrom } from './contact-suggestions'

const contact = (email: string, recent = false): Contact =>
  ({
    uid: email,
    name: email,
    emails: [{ value: email }],
    phones: [],
    book: 'b',
    recent,
    groups: []
  }) as Contact

describe('suggestionsFrom', () => {
  const senders = [
    { address: 'anna@atlas.test', name: 'Anna Berg', count: 3, last: 3 },
    { address: 'Ben@Atlas.test', name: 'Ben', count: 12, last: 1 },
    { address: 'no-reply@github.test', count: 40, last: 9 },
    { address: 'me@here.test', count: 50, last: 9 },
    { address: 'known@x.test', count: 20, last: 9 },
    { address: 'recently@x.test', count: 2, last: 9 },
    { address: 'gone@x.test', count: 30, last: 9 },
    { address: 'chloe@x.test', name: 'Chloé', count: 3, last: 7 }
  ]
  it('ranks by how many mails, then the newest, without known, own, machine or hidden addresses', () => {
    const list = suggestionsFrom(
      senders,
      [contact('KNOWN@x.test'), contact('recently@x.test', true)],
      ['me@here.test'],
      ['gone@x.test']
    )
    expect(list.map((s) => s.address)).toEqual([
      'ben@atlas.test',
      'chloe@x.test',
      'anna@atlas.test',
      'recently@x.test'
    ])
  })
})

describe('isMachine', () => {
  it('tells machines from people', () => {
    expect(isMachine('noreply@x.test')).toBe(true)
    expect(isMachine('notifications+abc@github.test')).toBe(true)
    expect(isMachine('mailer-daemon@x.test')).toBe(true)
    expect(isMachine('anna@atlas.test')).toBe(false)
    expect(isMachine('nora@x.test')).toBe(false)
    expect(isMachine('nextcloud@x.test', 'Bob Test via Nextcloud')).toBe(true)
    expect(isMachine('comments-noreply@docs.test', 'Anna (via Google Docs)')).toBe(true)
    expect(isMachine('anna@x.test', 'Anna Viala')).toBe(false)
  })
})

describe('splitName', () => {
  it('splits names as people write them', () => {
    expect(splitName('Anna Berg', 'a@x.test')).toEqual({ firstName: 'Anna', lastName: 'Berg' })
    expect(splitName('Berg, Anna', 'a@x.test')).toEqual({ firstName: 'Anna', lastName: 'Berg' })
    expect(splitName('"Anna Maria Berg"', 'a@x.test')).toEqual({ firstName: 'Anna Maria', lastName: 'Berg' })
    expect(splitName(undefined, 'anna.berg@x.test')).toEqual({ firstName: 'Anna', lastName: 'Berg' })
    expect(splitName('', 'ben@x.test')).toEqual({ firstName: 'Ben', lastName: '' })
  })
})
