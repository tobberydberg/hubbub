import { describe, expect, it } from 'vitest'
import { i18next } from '@renderer/i18n'
import { usePrefs } from '@renderer/store/prefs'
import { searchSettings, type SettingsKey } from './settings-index'

// Settings → Mail → Quoted text: folded away by default, and found by Settings' search

const found = (q: string, lng: 'en' | 'sv'): string[] =>
  searchSettings(q, true).map((e) => i18next.getFixedT(lng, 'settings')(e.title as SettingsKey))

describe('quoted text setting', () => {
  it('is folded unless chosen otherwise', () => {
    expect(usePrefs.getState().mailQuotedText).toBe('folded')
  })
  it('is in the settings search, on the Mail page', () => {
    expect(found('quoted text', 'en')[0]).toBe('Quoted text')
    expect(found('fold quote', 'en')).toContain('Quoted text')
    const entry = searchSettings('quoted text', true)[0]
    expect([entry.page, entry.section]).toEqual(['mail', 'reading'])
    expect(found('quoted text', 'sv')[0]).toBe('Citerad text')
  })
})
