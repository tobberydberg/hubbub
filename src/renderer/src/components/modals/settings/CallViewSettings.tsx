import { useTranslation } from 'react-i18next'
import { usePrefs } from '@renderer/store/prefs'
import { Toggle } from '../../common/Modal'
import { Row } from './ui'

// Settings → Chat and calls: how the call shows you, and the mini call window.

export function CallViewSettings() {
  const { t } = useTranslation('settings')
  const prefs = usePrefs()
  return (
    <>
      <Row title={t('callsUx.selfView.title')} sub={t('callsUx.selfView.sub')}>
        <select
          className="setting-select"
          value={prefs.callSelfView}
          onChange={(e) => prefs.set({ callSelfView: e.target.value as typeof prefs.callSelfView })}
        >
          <option value="off">{t('callsUx.selfView.off')}</option>
          <option value="sharing">{t('callsUx.selfView.sharing')}</option>
          <option value="always">{t('callsUx.selfView.always')}</option>
        </select>
      </Row>
      <Row title={t('callsUx.mirror.title')} sub={t('callsUx.mirror.sub')}>
        <Toggle on={prefs.callMirrorSelf} onChange={(v) => prefs.set({ callMirrorSelf: v })} />
      </Row>
      <Row title={t('callsUx.mini.title')} sub={t('callsUx.mini.sub')}>
        <Toggle on={prefs.callMiniWindow} onChange={(v) => prefs.set({ callMiniWindow: v })} />
      </Row>
    </>
  )
}
