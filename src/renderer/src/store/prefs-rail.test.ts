import { beforeEach, describe, expect, it, vi } from 'vitest'

// The left bar's style: a new user starts on the bar with names under its buttons; who used Hubbub before
// the styles gets the bar too and keeps the names as they had them (off was the usual then).

const kept = new Map<string, string>()
globalThis.localStorage = {
  getItem: (k: string) => kept.get(k) ?? null,
  setItem: (k: string, v: string) => void kept.set(k, v),
  removeItem: (k: string) => void kept.delete(k)
} as Storage
// zustand keeps them in window.localStorage
vi.stubGlobal('window', { localStorage: globalThis.localStorage })

/** The prefs as Hubbub starts with what is kept */
async function start(stored?: { state: Record<string, unknown>; version: number }) {
  kept.clear()
  if (stored) kept.set('hubbub-prefs', JSON.stringify(stored))
  vi.resetModules()
  const { usePrefs } = await import('./prefs')
  return usePrefs.getState()
}

describe('the left bar kept in the prefs', () => {
  beforeEach(() => kept.clear())

  it('is the bar with names, nothing under More, for a new user', async () => {
    const prefs = await start()
    expect(prefs.railStyle).toBe('bar')
    expect(prefs.railLabels).toBe(true)
    expect(prefs.railMore).toEqual([])
  })

  it('is the bar for who used Hubbub before its styles, with the names as they had them', async () => {
    const before = await start({ state: { railLabels: false, railOrder: ['files'] }, version: 5 })
    expect(before.railStyle).toBe('bar')
    expect(before.railLabels).toBe(false)
    expect(before.railOrder).toEqual(['files'])
    expect((await start({ state: { railLabels: true }, version: 5 })).railLabels).toBe(true)
  })

  it('keeps the style and names chosen', async () => {
    const prefs = await start({ state: { railLabels: false, railStyle: 'dock' }, version: 5 })
    expect(prefs.railStyle).toBe('dock')
    expect(prefs.railLabels).toBe(false)
  })
})
