import { beforeEach, describe, expect, it, vi } from 'vitest'

// How calls show you: your own video last in the grid, the floating one in the bottom right corner. Who had
// it in the bottom left (where it used to start) gets the new corner; a corner moved to by hand stays.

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

describe('your own video in a call, as kept in the prefs', () => {
  beforeEach(() => kept.clear())

  it('is last in the grid and floats in the bottom right corner for a new user', async () => {
    const prefs = await start()
    expect(prefs.callSelfInGrid).toBe('last')
    expect(prefs.callSelfViewCorner).toBe('bottom-right')
  })

  it('moves from the corner it used to start in to the new one', async () => {
    expect(
      (await start({ state: { callSelfViewCorner: 'bottom-left' }, version: 5 })).callSelfViewCorner
    ).toBe('bottom-right')
  })

  it('stays in a corner it was moved to', async () => {
    expect((await start({ state: { callSelfViewCorner: 'top-left' }, version: 5 })).callSelfViewCorner).toBe(
      'top-left'
    )
    // Moved there after the new corner came
    expect(
      (await start({ state: { callSelfViewCorner: 'bottom-left' }, version: 6 })).callSelfViewCorner
    ).toBe('bottom-left')
  })

  it('is last in the grid also for who used Hubbub before', async () => {
    expect((await start({ state: { callLayout: 'grid' }, version: 5 })).callSelfInGrid).toBe('last')
  })
})
