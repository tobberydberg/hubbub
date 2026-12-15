import { useTranslation } from 'react-i18next'
import { setApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { Toggle } from '../common/Modal'

// "Focus time in its meetings": whether a calendar's meetings start focus time (Settings → Notifications →
// Focus time, "In meetings"). In a Nextcloud calendar's settings it changes at once; in the settings of a
// calendar from elsewhere or a Microsoft calendar it's saved with the rest. A CalDAV account from
// elsewhere has one switch per calendar.

export function FocusSetting({
  calendars,
  on,
  onChange,
  note,
  onLeave
}: {
  /** The calendars it's about (by path), with their names when there are several */
  calendars: { href: string; name: string }[]
  /** Whether each counts, by path */
  on: Record<string, boolean>
  onChange: (href: string, on: boolean) => void
  /** Why it's off unless turned on (a calendar from elsewhere, a subscription) */
  note?: string
  /** Closes the dialog, before Settings opens */
  onLeave: () => void
}) {
  const { t } = useTranslation('calendar')
  const busy = usePrefs((s) => s.focusBusy)
  const one = calendars.length === 1 ? calendars[0] : undefined
  const toggle = (c: { href: string; name: string }, label?: string): React.ReactNode => (
    <Toggle on={!!on[c.href]} disabled={!busy} label={label} onChange={(v) => onChange(c.href, v)} />
  )
  return (
    <div className="src-busy cal-focus">
      <div className="src-busy-head">
        <div>
          <div className="sr-title">{one ? t('focus.title') : t('focus.titleMany')}</div>
          <div className="help">{t('focus.help')}</div>
          {note && busy && <div className="help">{note}</div>}
          {!busy && (
            <div className="help warn">
              {t('focus.busyOff')}{' '}
              <button
                className="link-btn"
                onClick={() => {
                  onLeave()
                  setApp({ modal: { type: 'settings', tab: 'notifications', section: 'focus' } })
                }}
              >
                {t('focus.openSettings')}
              </button>
            </div>
          )}
        </div>
        {one && toggle(one, t('focus.title'))}
      </div>
      {!one && calendars.length > 0 && (
        <div className="cal-focus-list">
          {calendars.map((c) => (
            <div key={c.href} className="cal-focus-row">
              <span className="cal-focus-name">{c.name}</span>
              {toggle(c, t('focus.of', { name: c.name }))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
