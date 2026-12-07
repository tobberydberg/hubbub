import { afterAll, describe, expect, it } from 'vitest'
import { i18next } from '@renderer/i18n'
import { COMMANDS } from '@renderer/lib/commands'
import { FEATURES, featureDescription, featureName, featureNeeds } from '@renderer/lib/features'
import { CLEAR_AFTER, EXTRA_SUGGESTIONS, STATUS_LABEL } from '@renderer/lib/status'
import { THEMES, themeLabel } from '@renderer/lib/themes'
import type { ThemeName } from '@renderer/store/prefs'

// The labels kept in lib/ are asked for when shown: in each language every one of them is a real string
// (not a key that went missing), and they change with the language.

/** What a label looks like when its key is missing: the key itself */
const looksLikeKey = (s: string): boolean => /^[\w-]+(:[\w.-]+|\.[\w.-]+)$/.test(s)

function labels(): string[] {
  return [
    ...COMMANDS.flatMap((c) => [c.description, ...(c.args ? [c.args] : [])]),
    ...FEATURES.flatMap((f) => [
      featureName(f.id),
      featureDescription(f.id),
      ...(f.needs ? [featureNeeds(f)!] : [])
    ]),
    ...CLEAR_AFTER.map((c) => c.label),
    ...EXTRA_SUGGESTIONS.map((s) => s.message),
    ...Object.keys(STATUS_LABEL).map((k) => STATUS_LABEL[k]),
    ...[...Object.keys(THEMES), 'system'].map((n) => themeLabel(n as ThemeName))
  ]
}

describe('labels from lib/', () => {
  afterAll(() => i18next.changeLanguage('en'))

  it('are all there in each language, and follow it', async () => {
    const english = labels()
    for (const l of english) expect(looksLikeKey(l) || !l.trim(), l).toBe(false)
    await i18next.changeLanguage('sv')
    const swedish = labels()
    for (const l of swedish) expect(looksLikeKey(l) || !l.trim(), l).toBe(false)
    expect(swedish).toHaveLength(english.length)
    // Most of them read differently in Swedish (a few, like "Online", are the same word)
    const changed = swedish.filter((s, i) => s !== english[i]).length
    expect(changed / english.length).toBeGreaterThan(0.8)
    expect(COMMANDS.find((c) => c.name === 'away')?.description).not.toBe(english[0])
  })
})
