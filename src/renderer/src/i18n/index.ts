import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'
import { localeFor, resolveLanguage, setLocale, type Language, type LanguagePref } from '@renderer/lib/locale'
import { NAMESPACES, resources } from './resources'

// Hubbub's strings in the language chosen in Settings → Appearance, through i18next. React components use
// useTranslation() from react-i18next, and re-render when the language changes; everything else (sync/,
// lib/, stores) imports t from here and asks for the string when it shows it, never at module load, so a
// change of language reaches it too. See CONTRIBUTING.md → Translations.

void i18next.use(initReactI18next).init({
  resources,
  lng: 'en',
  fallbackLng: 'en',
  ns: [...NAMESPACES],
  defaultNS: 'common',
  // Strings go into React or text, which escape them already
  interpolation: { escapeValue: false },
  returnNull: false,
  returnEmptyString: false,
  // Everything is bundled: ready at once
  initAsync: false,
  react: { useSuspense: false }
})

/** The translate function, for code outside React components: t('mail:compose.send') */
export const t = i18next.t.bind(i18next)

/** Puts Hubbub in a language (from the setting), with that language's dates and times */
export function applyLanguage(pref: LanguagePref | undefined): Language {
  const language = resolveLanguage(pref)
  setLocale(language, localeFor(language))
  if (typeof document !== 'undefined') document.documentElement.lang = language
  if (i18next.language !== language) void i18next.changeLanguage(language)
  tellMain(language)
  return language
}

/** Menus, the tray and dialogs come from the main process, which keeps the language with its settings */
function tellMain(language: Language): void {
  const app = typeof window === 'undefined' ? undefined : window.hubbub?.app
  if (!app) return
  void app
    .getSettings()
    .then((s) => (s.language === language ? undefined : app.setSettings({ language })))
    .catch(() => {})
}

export { i18next }
