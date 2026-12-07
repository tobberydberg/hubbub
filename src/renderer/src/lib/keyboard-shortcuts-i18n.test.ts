import { describe, expect, it } from 'vitest'
import { i18next } from '@renderer/i18n'
import en from '@renderer/locales/en/shortcuts.json'
import { SHORTCUTS, SHORTCUT_AREAS, areaName, shortcutDescription, shortcutWhen } from './keyboard-shortcuts'

// The list of shortcuts holds the English (docs/keyboard-shortcuts.md is made from it); locales/en/shortcuts.json
// must say the same, or the window shows something else than the documentation.

type Items = Record<string, Record<string, { description: string; when?: string }>>

describe('the shortcuts in the window’s language', () => {
  it('has the English of the list, for every shortcut and area', () => {
    const items = en.items as Items
    for (const s of SHORTCUTS) {
      const [area, name] = s.id.split('.')
      expect(items[area]?.[name], s.id).toEqual({
        description: s.description,
        ...(s.when ? { when: s.when } : {})
      })
    }
    expect(Object.values(items).reduce((n, a) => n + Object.keys(a).length, 0)).toBe(SHORTCUTS.length)
    expect(en.areas).toEqual(Object.fromEntries(SHORTCUT_AREAS.map((a) => [a.id, a.name])))
  })

  it('shows them in Swedish', async () => {
    const s = SHORTCUTS.find((x) => x.id === 'composer.send')!
    await i18next.changeLanguage('sv')
    try {
      expect(areaName('composer')).toBe('Meddelanderutan')
      expect(shortcutDescription(s)).toBe('Skicka')
      expect(shortcutWhen(s)).toMatch(/^Om ”Skicka meddelanden med Ctrl/)
    } finally {
      await i18next.changeLanguage('en')
    }
    expect(shortcutDescription(s)).toBe('Send')
  })
})
