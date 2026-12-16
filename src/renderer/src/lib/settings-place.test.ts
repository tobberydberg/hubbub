import { describe, expect, it } from 'vitest'
import { i18next } from '@renderer/i18n'
import { PART_SETTINGS } from './part-settings'
import {
  SETTINGS_GROUPS,
  SETTINGS_INDEX,
  SETTINGS_PAGES,
  resolveSettingsTarget,
  type SettingsPage
} from './settings-index'
import {
  openingPlace,
  pickSubPage,
  sectionShown,
  sectionsShown,
  subPageOf,
  subPagesShown,
  type SettingsShown
} from './settings-place'

const ALL: SettingsShown = { mail: true, contacts: true, tasks: true, deck: true, account: true }
const NONE: SettingsShown = { mail: false, contacts: false, tasks: false, deck: false, account: false }
const ids = (page: SettingsPage, shown = ALL): string[] => subPagesShown(page, shown).map((s) => s.id)

describe('The list of pages', () => {
  it('lists every page once, under the headings in order', () => {
    const listed = SETTINGS_GROUPS.flatMap((g) => g.pages)
    expect(listed).toEqual([
      'accounts',
      'microsoft',
      'appearance',
      'notifications',
      'features',
      'search',
      'chat',
      'mail',
      'calendar',
      'files',
      'ai',
      'desktop',
      'advanced',
      'about'
    ])
    expect([...listed].sort()).toEqual(SETTINGS_PAGES.map((p) => p.id).sort())
  })

  it('names the headings and sub-pages in English and Swedish', () => {
    const keys = [
      ...SETTINGS_GROUPS.map((g) => g.label),
      ...SETTINGS_PAGES.flatMap((p) => (p.subPages ?? []).map((s) => s.label)),
      'nav.next' as const
    ]
    for (const lng of ['en', 'sv'] as const) {
      const t = i18next.getFixedT(lng, 'settings')
      for (const key of keys) expect(t(key), `${lng}: ${key}`).not.toBe(key)
    }
    expect(i18next.getFixedT('sv', 'settings')('nav.sub.mail.reading')).toBe('Läsa')
  })

  it('splits only the five larger pages', () => {
    expect(SETTINGS_PAGES.filter((p) => p.subPages).map((p) => p.id)).toEqual([
      'appearance',
      'notifications',
      'chat',
      'mail',
      'calendar'
    ])
  })

  it('puts each section of a split page on exactly one of its sub-pages', () => {
    for (const page of SETTINGS_PAGES) {
      if (!page.subPages) continue
      const subIds = page.subPages.map((s) => s.id)
      expect(new Set(subIds).size, page.id).toBe(subIds.length)
      const held = page.subPages.flatMap((s) => s.sections)
      expect([...held].sort(), page.id).toEqual(page.sections.map((s) => s.id).sort())
      expect(new Set(held).size, page.id).toBe(held.length)
    }
  })

  it('finds the sub-page of every setting the search finds, and of every part’s shortcut', () => {
    for (const e of SETTINGS_INDEX) {
      if (!SETTINGS_PAGES.find((p) => p.id === e.page)!.subPages) continue
      expect(subPageOf(e.page, e.section), `${e.page}#${e.section}`).toBeTruthy()
      expect(pickSubPage(e.page, ALL, e.section), `${e.page}#${e.section}`).toBe(
        subPageOf(e.page, e.section)!.id
      )
    }
    for (const [part, { page, section }] of Object.entries(PART_SETTINGS))
      if (section && SETTINGS_PAGES.find((p) => p.id === page)!.subPages)
        expect(subPageOf(page, section), part).toBeTruthy()
  })
})

describe('What shows', () => {
  it('shows every sub-page with everything on', () => {
    expect(ids('mail')).toEqual([
      'account',
      'reading',
      'writing',
      'signatures',
      'labels',
      'invitations',
      'offline'
    ])
    expect(ids('calendar')).toEqual(['calendars', 'view', 'meetings', 'places'])
    expect(ids('notifications')).toEqual(['general', 'kinds', 'focus', 'away'])
    expect(ids('accounts')).toEqual([])
  })

  it('leaves out what only Mail shows when Mail is off', () => {
    const off = { ...ALL, mail: false }
    expect(ids('mail', off)).toEqual(['account', 'invitations'])
    expect(sectionShown('mail', 'reading', off)).toBe(false)
    expect(sectionShown('mail', 'rules', off)).toBe(true)
    const invitations = subPageOf('mail', 'rules')!
    expect(sectionsShown('mail', invitations, ALL)).toEqual([
      'invitations',
      'rules',
      'blocked',
      'suggestions'
    ])
    expect(sectionsShown('mail', invitations, { ...ALL, contacts: false })).toEqual([
      'invitations',
      'rules',
      'blocked'
    ])
    expect(sectionsShown('mail', invitations, off)).toEqual(['invitations', 'rules', 'suggestions'])
  })

  it('shows tasks with Tasks on or a server with Deck, and out of office with a server', () => {
    const view = subPageOf('calendar', 'view')!
    expect(sectionsShown('calendar', view, NONE)).toEqual(['view'])
    expect(sectionsShown('calendar', view, { ...NONE, deck: true })).toEqual(['view', 'tasks'])
    expect(sectionsShown('calendar', view, { ...NONE, tasks: true })).toEqual(['view', 'tasks'])
    expect(ids('notifications', NONE)).toEqual(['general', 'kinds', 'focus'])
  })
})

describe('Where Settings opens', () => {
  it('opens the first page the first time', () => {
    expect(openingPlace(null, ALL)).toEqual({ page: 'accounts' })
    expect(openingPlace(undefined, ALL)).toEqual({ page: 'accounts' })
  })

  it('opens where it was left, scrolled as it was', () => {
    expect(openingPlace({ page: 'mail', sub: 'reading', scroll: 260 }, ALL)).toEqual({
      page: 'mail',
      sub: 'reading',
      scroll: 260
    })
    expect(openingPlace({ page: 'desktop', scroll: 40 }, ALL)).toEqual({ page: 'desktop', scroll: 40 })
    expect(openingPlace({ page: 'mail', sub: 'reading', scroll: 0 }, ALL)).toEqual({
      page: 'mail',
      sub: 'reading'
    })
    // A page left without a sub-page kept: the one kept for it, else its first
    expect(openingPlace({ page: 'mail', subs: { mail: 'signatures' } }, ALL)).toEqual({
      page: 'mail',
      sub: 'signatures'
    })
    expect(openingPlace({ page: 'calendar' }, ALL)).toEqual({ page: 'calendar', sub: 'calendars' })
  })

  it('passes over what no longer is or isn’t shown', () => {
    // A page that's gone: the first page
    expect(openingPlace({ page: 'gone', sub: 'x', scroll: 300 }, ALL)).toEqual({ page: 'accounts' })
    // A sub-page that's gone: the page's first, from its top
    expect(openingPlace({ page: 'mail', sub: 'gone', scroll: 300 }, ALL)).toEqual({
      page: 'mail',
      sub: 'account'
    })
    // A sub-page hidden (Mail off): the page's first listed, from its top
    expect(openingPlace({ page: 'mail', sub: 'reading', scroll: 300 }, { ...ALL, mail: false })).toEqual({
      page: 'mail',
      sub: 'account'
    })
    // A sub-page kept for a page that isn't split any more
    expect(openingPlace({ page: 'files', sub: 'old', scroll: 300 }, ALL)).toEqual({ page: 'files' })
  })

  it('opens where it’s asked to rather than where it was left', () => {
    const kept = {
      page: 'mail',
      sub: 'reading',
      scroll: 260,
      subs: { mail: 'reading', notifications: 'kinds' }
    }
    expect(openingPlace(kept, ALL, 'notifications', 'focus')).toEqual({
      page: 'notifications',
      section: 'focus',
      sub: 'focus'
    })
    expect(openingPlace(kept, ALL, 'mail', 'signatures')).toEqual({
      page: 'mail',
      section: 'signatures',
      sub: 'signatures'
    })
    // A split page without a section: the sub-page it was left on
    expect(openingPlace(kept, ALL, 'notifications')).toEqual({ page: 'notifications', sub: 'kinds' })
    expect(openingPlace(kept, ALL, 'calendar')).toEqual({ page: 'calendar', sub: 'calendars' })
    expect(openingPlace(kept, ALL, 'ai')).toEqual({ page: 'ai' })
    // A section not shown (Mail off): the page, at what is
    expect(openingPlace(null, { ...ALL, mail: false }, 'mail', 'signatures')).toEqual({
      page: 'mail',
      section: 'signatures',
      sub: 'account'
    })
  })

  it('opens the old tabs and moved sections on the sub-page they went to', () => {
    expect(openingPlace(null, ALL, 'sidebar')).toEqual({
      page: 'appearance',
      section: 'conversation-list',
      sub: 'left-bar'
    })
    expect(openingPlace(null, ALL, 'calls')).toEqual({ page: 'chat', section: 'calls', sub: 'calls' })
    expect(openingPlace(null, ALL, 'display')).toEqual({ page: 'appearance', sub: 'theme' })
    expect(openingPlace(null, ALL, 'microsoft')).toEqual({ page: 'microsoft' })
    expect(openingPlace(null, ALL, 'accounts', 'mail-accounts')).toEqual({
      page: 'mail',
      section: 'account',
      sub: 'account'
    })
    expect(openingPlace(null, ALL, 'accounts', 'addresses')).toEqual({
      page: 'calendar',
      section: 'addresses',
      sub: 'calendars'
    })
    expect(openingPlace(null, ALL, 'desktop', 'files')).toEqual({ page: 'files', section: 'open' })
    expect(resolveSettingsTarget('accounts', 'other-calendars').page).toBe('calendar')
  })
})
