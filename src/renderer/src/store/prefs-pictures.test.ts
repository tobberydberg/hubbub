import { beforeEach, describe, expect, it, vi } from 'vitest'

// Several pictures sent together show as a grid for everyone: new users, and who used Hubbub before the
// choice existed. Who chose file cards keeps them.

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

describe('several pictures in one message, in the prefs', () => {
  beforeEach(() => kept.clear())

  it('is the grid for a new user', async () => {
    expect((await start()).groupedPictures).toBe('grid')
  })

  it('is the grid for who used Hubbub before, keeping what else they chose', async () => {
    const now = await start({ state: { linkPreviews: false, chatLayout: 'teams' }, version: 6 })
    expect(now.groupedPictures).toBe('grid')
    expect(now.linkPreviews).toBe(false)
    const older = await start({ state: { linkPreviews: true }, version: 2 })
    expect(older.groupedPictures).toBe('grid')
  })

  it('stays file cards for who chose them', async () => {
    expect((await start({ state: { groupedPictures: 'cards' }, version: 6 })).groupedPictures).toBe('cards')
  })
})
