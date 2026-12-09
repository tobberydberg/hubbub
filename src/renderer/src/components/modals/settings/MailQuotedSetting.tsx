import { useTranslation } from 'react-i18next'
import { usePrefs } from '@renderer/store/prefs'
import { Row } from './ui'

// Settings → Mail → Reading: whether the earlier messages quoted at the end of a reply are folded away
// behind "Show quoted text" (the default) or shown as they come. Either way the message's own button
// folds or shows them.

export function MailQuotedSetting() {
  const { t } = useTranslation('settings')
  const value = usePrefs((s) => s.mailQuotedText)
  const set = usePrefs((s) => s.set)
  return (
    <Row title={t('openwith.quoted.title')} sub={t('openwith.quoted.sub')}>
      <select
        className="setting-select"
        aria-label={t('openwith.quoted.title')}
        value={value}
        onChange={(e) => set({ mailQuotedText: e.target.value === 'shown' ? 'shown' : 'folded' })}
      >
        <option value="folded">{t('openwith.quoted.folded')}</option>
        <option value="shown">{t('openwith.quoted.shown')}</option>
      </select>
    </Row>
  )
}
