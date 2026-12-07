import { describe, expect, it } from 'vitest'
import {
  SHORTCUTS,
  SHORTCUT_AREAS,
  goTo,
  keyGlyphs,
  keyText,
  matches,
  matchesCombo,
  searchShortcuts,
  shortcut,
  type KeyPress
} from './keyboard-shortcuts'

const press = (key: string, mods: Partial<KeyPress> = {}): KeyPress => ({
  key,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods
})

describe('the list of shortcuts', () => {
  it('has each id once, in a known area, with keys and words', () => {
    const ids = SHORTCUTS.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    const areas = new Set(SHORTCUT_AREAS.map((a) => a.id))
    for (const s of SHORTCUTS) {
      expect(areas.has(s.area), s.id).toBe(true)
      expect(s.id.startsWith(`${s.area}.`), s.id).toBe(true)
      expect(s.keys.length, s.id).toBeGreaterThan(0)
      expect(s.description.trim(), s.id).not.toBe('')
    }
  })

  it('has sequences of two keys starting with G', () => {
    for (const s of SHORTCUTS.filter((x) => x.sequence)) expect(s.keys).toEqual(['G', expect.any(String)])
    expect(goTo('mail').map((s) => s.keys[1])).toEqual(['I', 'S', 'D', 'A', 'T'])
    expect(goTo('tasks').map((s) => s.keys[1])).toEqual(['A', 'T', 'U', 'I', 'C'])
  })

  it('gives no two shortcuts of a part with its own keys the same key', () => {
    for (const area of ['calendar', 'tasks', 'notes'] as const) {
      const keys = SHORTCUTS.filter((s) => s.area === area && !s.sequence).flatMap((s) => s.keys)
      expect(new Set(keys).size, area).toBe(keys.length)
      // ? shows the list in these parts
      expect(keys, area).not.toContain('?')
    }
  })

  it('finds a shortcut by its id, and throws on a typo', () => {
    expect(shortcut('general.find').keys).toEqual(['Mod+K'])
    expect(() => shortcut('general.nope')).toThrow()
  })
})

describe('key glyphs', () => {
  it('writes keys as each platform names them', () => {
    expect(keyGlyphs('Mod+Shift+F', 'mac')).toEqual(['⌘', '⇧', 'F'])
    expect(keyGlyphs('Mod+Shift+F', 'other')).toEqual(['Ctrl', 'Shift', 'F'])
    expect(keyGlyphs('Alt+Up', 'mac')).toEqual(['⌥', '↑'])
    expect(keyGlyphs('Alt+Up', 'other')).toEqual(['Alt', '↑'])
    expect(keyGlyphs('Backspace', 'mac')).toEqual(['⌫'])
    expect(keyGlyphs('Delete', 'other')).toEqual(['Del'])
    expect(keyGlyphs('Mod++', 'mac')).toEqual(['⌘', '+'])
    expect(keyGlyphs('+', 'other')).toEqual(['+'])
  })

  it('writes a combination in one piece', () => {
    expect(keyText('Mod+Shift+F', 'mac')).toBe('⌘⇧F')
    expect(keyText('Mod+Shift+F', 'other')).toBe('Ctrl+Shift+F')
    expect(keyText('Esc', 'mac')).toBe('Esc')
  })

  it('takes the macOS keys where they differ', () => {
    expect(keyGlyphs(shortcut('general.full-screen').mac![0], 'mac')).toEqual(['⌃', '⌘', 'F'])
  })
})

describe('matching a key press', () => {
  it('takes a letter without Shift, unless written', () => {
    expect(matchesCombo(press('c'), 'C', 'mac')).toBe(true)
    expect(matchesCombo(press('C', { shiftKey: true }), 'C', 'mac')).toBe(false)
    expect(matchesCombo(press('J', { shiftKey: true }), 'Shift+J', 'other')).toBe(true)
    expect(matchesCombo(press('c', { metaKey: true }), 'C', 'mac')).toBe(false)
  })

  it('reads Mod as ⌘ on macOS and Ctrl elsewhere', () => {
    expect(matchesCombo(press('k', { metaKey: true }), 'Mod+K', 'mac')).toBe(true)
    expect(matchesCombo(press('k', { ctrlKey: true }), 'Mod+K', 'mac')).toBe(false)
    expect(matchesCombo(press('k', { ctrlKey: true }), 'Mod+K', 'other')).toBe(true)
    expect(matchesCombo(press('k', { metaKey: true }), 'Mod+K', 'other')).toBe(false)
  })

  it('takes a sign however the keyboard types it', () => {
    // ? and # need Shift on most layouts, / does on Swedish and German ones, [ needs ⌥ on a Swedish Mac
    expect(matchesCombo(press('?', { shiftKey: true }), '?', 'mac')).toBe(true)
    expect(matchesCombo(press('#', { shiftKey: true }), '#', 'other')).toBe(true)
    expect(matchesCombo(press('[', { altKey: true }), '[', 'mac')).toBe(true)
    expect(matchesCombo(press('/', { metaKey: true, shiftKey: true }), 'Mod+/', 'mac')).toBe(true)
    expect(matchesCombo(press('/'), 'Mod+/', 'mac')).toBe(false)
  })

  it('names the other keys as the browser does', () => {
    expect(matchesCombo(press('ArrowRight'), 'Right', 'mac')).toBe(true)
    expect(matchesCombo(press('Escape'), 'Esc', 'other')).toBe(true)
    expect(matchesCombo(press('ArrowDown', { shiftKey: true }), 'Down', 'other')).toBe(false)
  })

  it('matches any of a shortcut’s keys, but not a sequence', () => {
    const next = shortcut('calendar.next')
    expect(matches(press('j'), next, 'mac')).toBe(true)
    expect(matches(press('ArrowRight'), next, 'other')).toBe(true)
    expect(matches(press('g'), shortcut('tasks.go-all'), 'mac')).toBe(false)
  })
})

describe('searching shortcuts', () => {
  it('looks in the words, the part and the keys', () => {
    expect(searchShortcuts('new event', 'mac').map((s) => s.id)).toEqual(['calendar.new'])
    expect(searchShortcuts('⌘⇧f', 'mac').map((s) => s.id)).toContain('general.search')
    expect(searchShortcuts('ctrl+shift+f', 'other').map((s) => s.id)).toContain('general.search')
    expect(searchShortcuts('tasks', 'mac').map((s) => s.id)).toContain('tasks.go-completed')
    expect(searchShortcuts('', 'mac')).toHaveLength(SHORTCUTS.length)
  })
})
