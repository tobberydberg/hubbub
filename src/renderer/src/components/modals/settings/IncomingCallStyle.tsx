import { useTranslation } from 'react-i18next'
import { usePrefs } from '@renderer/store/prefs'
import { Row } from './ui'

// Settings → Notifications: whether a ringing call shows in a window over other apps while Hubbub isn't in
// front (the default, like Microsoft Teams), or as a notification only. In front, Hubbub's own popup shows it.

export function IncomingCallStyle() {
  const { t } = useTranslation('settings')
  const value = usePrefs((s) => s.incomingCallStyle)
  const on = usePrefs((s) => s.ringForCalls)
  const set = usePrefs((s) => s.set)
  return (
    <Row title={t('notify.callStyle.title')} sub={t('notify.callStyle.sub')}>
      <select
        className="setting-select"
        aria-label={t('notify.callStyle.title')}
        value={value === 'notification' ? 'notification' : 'window'}
        disabled={!on}
        onChange={(e) =>
          set({ incomingCallStyle: e.target.value === 'notification' ? 'notification' : 'window' })
        }
      >
        <option value="window">{t('notify.callStyle.window')}</option>
        <option value="notification">{t('notify.callStyle.notification')}</option>
      </select>
    </Row>
  )
}
