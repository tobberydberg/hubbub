import { useTranslation } from 'react-i18next'
import { usePrefs } from '@renderer/store/prefs'
import { Row } from './ui'

// Settings → Notifications: whether event reminders stay in the Reminders window until you snooze or
// dismiss them (the default, like Outlook and macOS Calendar), or show as a notification only.

export function EventReminderStyle() {
  const { t } = useTranslation('settings')
  const value = usePrefs((s) => s.eventReminderStyle)
  const on = usePrefs((s) => s.eventReminders)
  const set = usePrefs((s) => s.set)
  return (
    <Row title={t('notify.reminderStyle.title')} sub={t('notify.reminderStyle.sub')}>
      <select
        className="setting-select"
        aria-label={t('notify.reminderStyle.title')}
        value={value}
        disabled={!on}
        onChange={(e) =>
          set({ eventReminderStyle: e.target.value === 'notification' ? 'notification' : 'window' })
        }
      >
        <option value="window">{t('notify.reminderStyle.window')}</option>
        <option value="notification">{t('notify.reminderStyle.notification')}</option>
      </select>
    </Row>
  )
}
