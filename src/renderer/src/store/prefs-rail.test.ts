import { beforeEach, describe, expect, it, vi } from 'vitest'

// The left bar's style: everyone starts on the bar with names under its buttons, also who used Hubbub before
// the styles (the names were off by default then); who chose a style since keeps their names as chosen.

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

  it('gets the names once for who had the bar from before its styles', async () => {
    const prefs = await start({ state: { railLabels: false, railOrder: ['files'] }, version: 5 })
    expect(prefs.railStyle).toBe('bar')
    expect(prefs.railLabels).toBe(true)
    expect(prefs.railOrder).toEqual(['files'])
  })

  it('keeps the names off for who turned them off since', async () => {
    const prefs = await start({ state: { railLabels: false, railStyle: 'bar' }, version: 5 })
    expect(prefs.railLabels).toBe(false)
    expect((await start({ state: { railLabels: false, railStyle: 'dock' }, version: 5 })).railStyle).toBe(
      'dock'
    )
  })
})
