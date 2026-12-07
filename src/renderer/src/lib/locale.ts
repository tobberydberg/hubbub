// The language Hubbub speaks, and the regional formats (dates, times, numbers, the first day of the week)
// that go with it. Settings → Appearance → Language picks the language; "Use system language" is Swedish
// when the system's is, else English. Formats come from the system when it speaks the same language
// (en-US keeps its 12-hour clock, sv-FI its own), else from the language with the system's region (English
// on a Swedish Mac: en-SE, with a 24-hour clock and weeks from Monday).

export type Language = 'en' | 'sv'
export type LanguagePref = 'system' | Language

/** The languages Hubbub has, by their own names (never translated) */
export const LANGUAGES: { id: Language; name: string }[] = [
  { id: 'en', name: 'English' },
  { id: 'sv', name: 'Svenska' }
]

/** When neither the system nor its region helps: the formats used where the language is spoken most */
const FALLBACK_LOCALE: Record<Language, string> = { en: 'en-GB', sv: 'sv-SE' }

const systemLocales = (): readonly string[] =>
  typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language])

const baseOf = (tag: string): string => tag.toLowerCase().split(/[-_]/)[0]

/** The language "Use system language" gives: Swedish when the system's first language is, else English */
export function systemLanguage(locales: readonly string[] = systemLocales()): Language {
  return locales.length > 0 && baseOf(locales[0]) === 'sv' ? 'sv' : 'en'
}

export function resolveLanguage(pref: LanguagePref | undefined, locales?: readonly string[]): Language {
  return pref === 'en' || pref === 'sv' ? pref : systemLanguage(locales)
}

const supported = (tag: string): boolean => {
  try {
    return Intl.DateTimeFormat.supportedLocalesOf([tag]).length > 0
  } catch {
    return false
  }
}

/** The locale dates, times and numbers are shown in, for a language */
export function localeFor(language: Language, locales: readonly string[] = systemLocales()): string {
  const same = locales.find((l) => baseOf(l) === language && l.includes('-'))
  if (same) return same
  const region = locales.map((l) => l.split(/[-_]/)[1]).find((r) => r && /^[A-Za-z]{2}$/.test(r))
  const withRegion = region ? `${language}-${region.toUpperCase()}` : null
  return withRegion && supported(withRegion) ? withRegion : FALLBACK_LOCALE[language]
}

let current: { language: Language; locale: string } = { language: 'en', locale: FALLBACK_LOCALE.en }

/** Called when the language changes (see i18n/index.ts) */
export function setLocale(language: Language, locale = localeFor(language)): void {
  current = { language, locale }
}

export const currentLanguage = (): Language => current.language

/** For toLocaleDateString(), Intl.DateTimeFormat and the like, instead of the system's (undefined) */
export const dateLocale = (): string => current.locale

/** The first day of the week in the calendar: 0 for Sunday, 1 for Monday, … */
export function weekStart(locale = current.locale): number {
  try {
    const loc = new Intl.Locale(locale) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number }
      weekInfo?: { firstDay: number }
    }
    const first = (loc.getWeekInfo?.() ?? loc.weekInfo)?.firstDay
    // Intl counts 1 (Monday) to 7 (Sunday)
    return first ? first % 7 : 1
  } catch {
    return 1
  }
}
