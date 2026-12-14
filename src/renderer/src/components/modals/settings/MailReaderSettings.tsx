import { useTranslation } from 'react-i18next'
import { usePrefs } from '@renderer/store/prefs'
import { Row } from './ui'

// Settings → Mail → Reading: how the reader shows a conversation, the newest or the oldest message on top;
// and in a dark theme, whether mail's colours are adapted to it or mail is shown as it was sent, on white.

export function MailOrderSetting() {
  const { t } = useTranslation('settings')
  const value = usePrefs((s) => s.mailConversationOrder)
  const set = usePrefs((s) => s.set)
  return (
    <Row title={t('mailRead.order.title')} sub={t('mailRead.order.sub')}>
      <select
        className="setting-select"
        aria-label={t('mailRead.order.title')}
        value={value}
        onChange={(e) => set({ mailConversationOrder: e.target.value === 'oldest' ? 'oldest' : 'newest' })}
      >
        <option value="newest">{t('mailRead.order.newest')}</option>
        <option value="oldest">{t('mailRead.order.oldest')}</option>
      </select>
    </Row>
  )
}

export function MailDarkSetting() {
  const { t } = useTranslation('settings')
  const value = usePrefs((s) => s.mailDarkMail)
  const set = usePrefs((s) => s.set)
  return (
    <Row title={t('mailRead.dark.title')} sub={t('mailRead.dark.sub')}>
      <select
        className="setting-select"
        aria-label={t('mailRead.dark.title')}
        value={value}
        onChange={(e) => set({ mailDarkMail: e.target.value === 'sent' ? 'sent' : 'adapt' })}
      >
        <option value="adapt">{t('mailRead.dark.adapt')}</option>
        <option value="sent">{t('mailRead.dark.sent')}</option>
      </select>
    </Row>
  )
}
