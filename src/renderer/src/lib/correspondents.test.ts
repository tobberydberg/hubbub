import { describe, expect, it } from 'vitest'
import {
  isNoReply,
  matchCorrespondents,
  noteMessage,
  noteSender,
  trimIndex,
  type CorrespondentIndex
} from './correspondents'

const DAY = 86_400_000
const now = Date.UTC(2026, 11, 3)
const own = new Set(['me@example.test', 'alias@example.test'])
const me = { email: 'me@example.test', name: 'Me' }

describe('noteMessage', () => {
  it('notes who you wrote to, and who wrote to you, once per message', () => {
    const index: CorrespondentIndex = new Map()
    const sent = {
      from: [me],
      to: [{ email: 'Anna@Example.com', name: 'Anna Berg' }],
      cc: [{ email: 'alias@example.test' }],
      date: now - DAY
    }
    expect(noteMessage(index, sent, own)).toBe(true)
    // The same message read again
    expect(noteMessage(index, sent, own)).toBe(false)
    noteMessage(
      index,
      { from: [{ email: 'erik@partner.example', name: '"Erik Lund"' }], to: [me], cc: [], date: now },
      own
    )
    noteMessage(index, { from: [{ email: 'erik@partner.example' }], to: [me], cc: [], date: now + 1 }, own)
    expect(index.get('anna@example.com')).toEqual({
      email: 'anna@example.com',
      name: 'Anna Berg',
      count: 1,
      last: now - DAY,
      wrote: true
    })
    expect(index.get('erik@partner.example')).toMatchObject({ name: 'Erik Lund', count: 2, wrote: false })
    expect(index.has('alias@example.test')).toBe(false)
  })

  it('takes a scan’s count without adding it up twice', () => {
    const index: CorrespondentIndex = new Map()
    const s = { address: 'Bo@x.test', name: 'Bo', count: 5, last: now }
    noteSender(index, s, own)
    noteSender(index, s, own)
    expect(index.get('bo@x.test')?.count).toBe(5)
  })
})

describe('matchCorrespondents', () => {
  const index: CorrespondentIndex = new Map()
  const add = (email: string, name: string, count: number, daysAgo: number, wrote: boolean): void =>
    void index.set(email, { email, name, count, last: now - daysAgo * DAY, wrote })
  add('karin.lind@example.com', 'Karin Lind', 2, 3, false)
  add('karl@example.com', 'Karl Berg', 1, 200, true)
  add('mikael@karlstad.example', 'Mikael Ek', 40, 1, false)
  add('noreply@karlsson.example', 'Karlsson', 90, 0, false)
  add('me@example.test', 'Me', 99, 0, true)
  add('erik.karlberg@example.com', 'Erik Karlberg', 10, 2, false)
  add('lena@example.com', 'Léna Åkesson', 3, 5, false)

  const q = (text: string, exclude?: Set<string>): string[] =>
    matchCorrespondents(index.values(), text, { own, now, exclude }).map((a) => a.email)

  it('puts word starts first, then who you wrote to, then the most and latest', () => {
    expect(q('kar')).toEqual([
      'karl@example.com',
      'erik.karlberg@example.com',
      'karin.lind@example.com',
      'mikael@karlstad.example'
    ])
  })

  it('finds by name and address, without accents, and leaves out what’s excluded', () => {
    expect(q('ake')).toEqual(['lena@example.com'])
    expect(q('lind@')).toEqual(['karin.lind@example.com'])
    expect(q('kar', new Set(['karl@example.com']))[0]).toBe('erik.karlberg@example.com')
  })

  it('skips no-reply and your own addresses', () => {
    expect(q('karlsson')).toEqual([])
    expect(q('me@')).toEqual([])
    expect(isNoReply('no-reply+x@a.test')).toBe(true)
    expect(isNoReply('info@a.test')).toBe(false)
  })
})

describe('trimIndex', () => {
  it('keeps who you wrote to, then the most mailed with', () => {
    const index: CorrespondentIndex = new Map()
    index.set('a@x', { email: 'a@x', count: 50, last: now, wrote: false })
    index.set('b@x', { email: 'b@x', count: 1, last: now - 300 * DAY, wrote: true })
    index.set('c@x', { email: 'c@x', count: 2, last: now, wrote: false })
    trimIndex(index, 2, now)
    expect([...index.keys()]).toEqual(['b@x', 'a@x'])
  })
})
