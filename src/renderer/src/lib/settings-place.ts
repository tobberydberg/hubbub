import {
  SETTINGS_PAGES,
  pageInfo,
  resolveSettingsTarget,
  type SettingsPage,
  type SettingsSubPage
} from './settings-index'

// Where in Settings to be: which sections show (some only with a part of Hubbub on, or what a server has),
// so which sub-pages are listed; the sub-page that holds a section; and where Settings opens: where it was
// asked to, else where it was left (kept in the preferences, with the sub-page each page was left on).

/** What decides whether a section shows */
export interface SettingsShown {
  /** Mail is on in Features */
  mail: boolean
  /** Contacts is on */
  contacts: boolean
  /** Tasks is on */
  tasks: boolean
  /** A server has Deck (its boards can show in Calendar) */
  deck: boolean
  /** There's a server shown (out of office is set for it) */
  account: boolean
}

/** The sections shown only sometimes ("page#section"); the rest always show */
const NEEDS: Record<string, (s: SettingsShown) => boolean> = {
  'notifications#out-of-office': (s) => s.account,
  'mail#mail-accounts': (s) => s.mail,
  'mail#reading': (s) => s.mail,
  'mail#writing': (s) => s.mail,
  'mail#signatures': (s) => s.mail,
  'mail#labels': (s) => s.mail,
  'mail#large-files': (s) => s.mail,
  'mail#blocked': (s) => s.mail,
  'mail#suggestions': (s) => s.contacts,
  'mail#offline': (s) => s.mail,
  'mail#security': (s) => s.mail,
  'calendar#tasks': (s) => s.tasks || s.deck
}

export const sectionShown = (page: SettingsPage, section: string, shown: SettingsShown): boolean =>
  NEEDS[`${page}#${section}`]?.(shown) ?? true

/** A page's sub-pages that have a section to show (none for a page that isn't split) */
export function subPagesShown(page: SettingsPage, shown: SettingsShown): SettingsSubPage[] {
  return (pageInfo(page).subPages ?? []).filter((sub) =>
    sub.sections.some((s) => sectionShown(page, s, shown))
  )
}

/** The sections a sub-page shows */
export const sectionsShown = (page: SettingsPage, sub: SettingsSubPage, shown: SettingsShown): string[] =>
  sub.sections.filter((s) => sectionShown(page, s, shown))

/** The sub-page that holds a section of a page */
export const subPageOf = (page: SettingsPage, section: string): SettingsSubPage | undefined =>
  pageInfo(page).subPages?.find((sub) => sub.sections.includes(section))

/**
 * The sub-page of a page to show: the one with the section asked for, else the one the page was left on,
 * else its first; only one that's listed. Nothing for a page that isn't split.
 */
export function pickSubPage(
  page: SettingsPage,
  shown: SettingsShown,
  section?: string,
  remembered?: string
): string | undefined {
  const subs = subPagesShown(page, shown)
  const holder = section ? subs.find((sub) => sub.sections.includes(section)) : undefined
  return (holder ?? subs.find((sub) => sub.id === remembered) ?? subs[0])?.id
}

/** Where Settings was left, kept in the preferences */
export interface SettingsPlaceKept {
  page: string
  sub?: string
  /** How far down it was scrolled */
  scroll?: number
  /** The sub-page each page was left on */
  subs?: Record<string, string>
}

/** Where Settings opens: a page, its sub-page, and a section to show or how far down to scroll */
export interface SettingsPlace {
  page: SettingsPage
  sub?: string
  section?: string
  scroll?: number
}

const isPage = (id: string): id is SettingsPage => SETTINGS_PAGES.some((p) => p.id === id)

/**
 * Where Settings opens: where it's asked to (a page, an old tab, a section; a page that's split at the
 * sub-page it was left on), else where it was left, scrolled as it was. What no longer exists or isn't
 * shown is passed over: an unknown page opens the first, a sub-page not listed the page's first.
 */
export function openingPlace(
  kept: SettingsPlaceKept | null | undefined,
  shown: SettingsShown,
  tab?: string,
  section?: string
): SettingsPlace {
  if (tab || section) {
    const to = resolveSettingsTarget(tab, section)
    const sub = pickSubPage(to.page, shown, to.section, kept?.subs?.[to.page])
    return { ...to, ...(sub ? { sub } : {}) }
  }
  if (kept && isPage(kept.page)) {
    const sub = pickSubPage(kept.page, shown, undefined, kept.sub ?? kept.subs?.[kept.page])
    const same = sub === kept.sub && kept.scroll
    return { page: kept.page, ...(sub ? { sub } : {}), ...(same ? { scroll: kept.scroll } : {}) }
  }
  const page = SETTINGS_PAGES[0].id
  const sub = pickSubPage(page, shown)
  return { page, ...(sub ? { sub } : {}) }
}
