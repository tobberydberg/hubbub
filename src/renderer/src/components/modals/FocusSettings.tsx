import { Crown } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import { usePrefs } from '@renderer/store/prefs'
import { useFocus } from '@renderer/sync/focus'
import { Toggle } from '../common/Modal'
import { FocusCalendars } from './settings/FocusCalendars'

// Settings → Notifications → Focus time: when it is (and which calendars' meetings count), and what still
// gets through.

function Row({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="setting-row">
      <div className="sr-label">
        <div className="sr-title">{title}</div>
        {sub && <div className="sr-sub">{sub}</div>}
      </div>
      {children}
    </div>
  )
}

export function FocusSettings() {
  const { t } = useTranslation('settings')
  const p = usePrefs()
  const reason = useFocus((s) => s.reason)
  return (
    <>
      <p className="settings-intro">
        <Trans t={t} i18nKey="focus.intro" components={{ crown: <Crown size={12} /> }} />
        {reason ? ` ${t('focus.now', { reason })}` : ''}
      </p>
      <Row title={t('focus.busy.title')} sub={t('focus.busy.sub')}>
        <Toggle on={p.focusBusy} onChange={(v) => p.set({ focusBusy: v })} />
      </Row>
      <FocusCalendars />
      <Row title={t('focus.calls')}>
        <Toggle on={p.focusCalls} onChange={(v) => p.set({ focusCalls: v })} />
      </Row>
      <Row title={t('focus.dnd.title')} sub={t('focus.dnd.sub')}>
        <Toggle on={p.focusDnd} onChange={(v) => p.set({ focusDnd: v })} />
      </Row>
      <Row title={t('focus.quiet.title')} sub={t('focus.quiet.sub')}>
        <span className="focus-hours">
          <input
            type="time"
            className="input"
            aria-label={t('focus.quiet.from')}
            value={p.focusQuietFrom}
            disabled={!p.focusQuiet}
            onChange={(e) => p.set({ focusQuietFrom: e.target.value })}
          />
          –
          <input
            type="time"
            className="input"
            aria-label={t('focus.quiet.to')}
            value={p.focusQuietTo}
            disabled={!p.focusQuiet}
            onChange={(e) => p.set({ focusQuietTo: e.target.value })}
          />
          <Toggle on={p.focusQuiet} onChange={(v) => p.set({ focusQuiet: v })} />
        </span>
      </Row>
      <Row title={t('focus.mentions.title')} sub={t('focus.mentions.sub')}>
        <Toggle on={p.focusMentions} onChange={(v) => p.set({ focusMentions: v })} />
      </Row>
      <Row title={t('focus.summary.title')} sub={t('focus.summary.sub')}>
        <Toggle on={p.focusSummary} onChange={(v) => p.set({ focusSummary: v })} />
      </Row>
    </>
  )
}
