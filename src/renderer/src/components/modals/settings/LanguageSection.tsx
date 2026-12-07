import { useTranslation } from 'react-i18next'
import { LANGUAGES, systemLanguage, type LanguagePref } from '@renderer/lib/locale'
import { usePrefs } from '@renderer/store/prefs'
import { Row, Section } from './ui'

// Settings → Appearance → Language: the language of the window, applied at once (see i18n/index.ts).
// The languages are named in their own language, so that each can be found whatever the window speaks.

export function LanguageSection() {
  const { t } = useTranslation('settings')
  const language = usePrefs((s) => s.language)
  const system = LANGUAGES.find((l) => l.id === systemLanguage())?.name
  return (
    <Section page="appearance" id="language">
      <Row title={t('language.title')} sub={t('language.sub')}>
        <select
          className="setting-select"
          value={language}
          onChange={(e) => usePrefs.getState().set({ language: e.target.value as LanguagePref })}
        >
          <option value="system">{t('language.system', { language: system })}</option>
          {LANGUAGES.map((l) => (
            <option key={l.id} value={l.id} lang={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </Row>
    </Section>
  )
}
