import { beforeEach, describe, expect, it, vi } from 'vitest'

// The message layout: new users start on 'teams' (shown as Standard); who used Hubbub before keeps theirs,
// also when what was kept is from before the layout could be chosen (then it was 'standard', Newsgroup).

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

describe('the message layout kept in the prefs', () => {
  beforeEach(() => kept.clear())

  it('is Standard (Teams style) for a new user', async () => {
    expect((await start()).chatLayout).toBe('teams')
  })

  it('stays Newsgroup for who chose it, or had it as the usual layout', async () => {
    expect((await start({ state: { chatLayout: 'standard' }, version: 5 })).chatLayout).toBe('standard')
    expect((await start({ state: { chatLayout: 'standard' }, version: 3 })).chatLayout).toBe('standard')
  })

  it('stays Teams style for who chose it', async () => {
    expect((await start({ state: { chatLayout: 'teams' }, version: 5 })).chatLayout).toBe('teams')
    expect((await start({ state: { chatLayout: 'teams' }, version: 4 })).chatLayout).toBe('teams')
  })

  it('is Newsgroup when what was kept is from before the layout could be chosen', async () => {
    const prefs = await start({ state: { linkPreviews: false }, version: 2 })
    expect(prefs.chatLayout).toBe('standard')
    expect(prefs.linkPreviews).toBe(false)
    // … and kept so from now on
    expect(JSON.parse(kept.get('hubbub-prefs')!).state.chatLayout).toBe('standard')
  })
})
