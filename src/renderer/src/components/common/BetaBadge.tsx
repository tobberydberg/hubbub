import { useTranslation } from 'react-i18next'

// The one "Beta" mark of the parts that are Beta in Hubbub 1.0 (the user docs' "Known limits and Beta" page
// lists the same ones): a small badge where each is turned on or first met. It says what Beta means, and
// opens that page.

/** The user docs' list of what's Beta */
export const BETA_DOCS_URL = 'https://tobberydberg.github.io/hubbub/limits/#beta-in-hubbub-10'

export function BetaBadge() {
  const { t } = useTranslation('common')
  const explain = t('polish2.beta.explain')
  return (
    <button
      type="button"
      className="beta-badge"
      title={explain}
      aria-label={`${t('polish2.beta.label')}: ${explain}`}
      onClick={(e) => {
        // Not a click on what it sits in (a heading, a row)
        e.stopPropagation()
        void window.hubbub.app.openExternal(BETA_DOCS_URL)
      }}
    >
      {t('polish2.beta.label')}
    </button>
  )
}
