import { describe, expect, it } from 'vitest'
import {
  isString,
  listOf,
  migrateStoredState,
  readStoredList,
  readStoredMap,
  STORED_VERSION,
  storedVersion,
  VERSION_KEY,
  withStrings
} from './stored-state'

/** localStorage in memory */
function memory(items: Record<string, string> = {}): Storage & { items: Map<string, string> } {
  const kept = new Map(Object.entries(items))
  return {
    items: kept,
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k)
  } as Storage & { items: Map<string, string> }
}

describe('migrateStoredState', () => {
  it('stamps what was kept before there was a version, changing none of it', () => {
    const drafts = JSON.stringify({ 'acc/room': 'Half a thought' })
    const store = memory({ 'hubbub-drafts': drafts })
    expect(storedVersion(store)).toBe(0)
    expect(migrateStoredState(store)).toEqual({ from: 0, to: STORED_VERSION })
    expect(store.getItem(VERSION_KEY)).toBe(String(STORED_VERSION))
    expect(store.getItem('hubbub-drafts')).toBe(drafts)
  })

  it('leaves what a later Hubbub wrote as it is, version and all', () => {
    const store = memory({ [VERSION_KEY]: String(STORED_VERSION + 3), 'hubbub-drafts': '{"a":"b"}' })
    expect(migrateStoredState(store)).toEqual({ from: STORED_VERSION + 3, to: STORED_VERSION + 3 })
    expect(store.getItem(VERSION_KEY)).toBe(String(STORED_VERSION + 3))
  })

  it('takes a version it can’t read as from before there was one', () => {
    expect(storedVersion(memory({ [VERSION_KEY]: 'banana' }))).toBe(0)
    expect(storedVersion(memory({ [VERSION_KEY]: '-2' }))).toBe(0)
  })

  it('does nothing the second time', () => {
    const store = memory()
    migrateStoredState(store)
    expect(migrateStoredState(store)).toEqual({ from: STORED_VERSION, to: STORED_VERSION })
  })
})

describe('the tolerant readers', () => {
  it('give nothing for nothing kept, or for what isn’t JSON', () => {
    expect(readStoredMap('x', isString, memory())).toEqual({})
    expect(readStoredMap('x', isString, memory({ x: '{cut sho' }))).toEqual({})
    expect(readStoredList('x', isString, memory({ x: 'null' }))).toEqual([])
  })

  it('give nothing for a map kept as a list, or a list kept as a map', () => {
    expect(readStoredMap('x', isString, memory({ x: '["a","b"]' }))).toEqual({})
    expect(readStoredList('x', isString, memory({ x: '{"a":"b"}' }))).toEqual([])
    expect(readStoredMap('x', isString, memory({ x: '"text"' }))).toEqual({})
  })

  it('leave out only the values of another shape', () => {
    const store = memory({ x: JSON.stringify({ a: 'kept', b: 7, c: null, d: { text: 'object' } }) })
    expect(readStoredMap('x', isString, store)).toEqual({ a: 'kept' })
    expect(readStoredList('y', isString, memory({ y: '["a",2,"c"]' }))).toEqual(['a', 'c'])
  })

  it('leave out a list whole when part of it is another shape', () => {
    const mentions = listOf(withStrings('label', 'token'))
    const store = memory({
      x: JSON.stringify({
        good: [{ label: 'Anna', token: '@anna' }],
        bad: [{ label: 'Anna', token: '@anna' }, { label: 'Ben' }],
        notList: { label: 'Anna', token: '@anna' }
      })
    })
    expect(readStoredMap('x', mentions, store)).toEqual({ good: [{ label: 'Anna', token: '@anna' }] })
  })

  it('keep fields they don’t check', () => {
    const store = memory({ x: JSON.stringify({ n: { content: 'c', etag: 'e', later: true } }) })
    expect(readStoredMap('x', withStrings('content', 'etag'), store)).toEqual({
      n: { content: 'c', etag: 'e', later: true }
    })
  })
})
