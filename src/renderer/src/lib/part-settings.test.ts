import { describe, expect, it } from 'vitest'
import { PART_SETTINGS } from './part-settings'
import { SETTINGS_PAGES } from './settings-index'

describe('The shortcuts to a part’s settings', () => {
  it.each(Object.entries(PART_SETTINGS))('%s opens a page and section Settings has', (_part, target) => {
    const page = SETTINGS_PAGES.find((p) => p.id === target.page)
    expect(page, target.page).toBeTruthy()
    if (target.section) expect(page!.sections.map((s) => s.id)).toContain(target.section)
  })
})
