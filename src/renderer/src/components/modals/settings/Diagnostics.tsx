import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FEATURES, isOn } from '@renderer/lib/features'
import { showToast } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { Row } from './ui'

// Settings → About → Diagnostics: a file to send along when reporting a problem, and the log's folder.

export function DiagnosticsSettings() {
  const { t } = useTranslation(['settings', 'common'])
  const [includeAddresses, setIncludeAddresses] = useState(false)
  const [busy, setBusy] = useState(false)
  const save = async (): Promise<void> => {
    setBusy(true)
    try {
      const features = usePrefs.getState().features
      const path = await window.hubbub.diagnostics.export({
        includeAddresses,
        features: Object.fromEntries(FEATURES.map((f) => [f.id, isOn(features, f.id)]))
      })
      if (path) showToast(t('diagnostics.saved'))
    } catch (err) {
      showToast(
        t('diagnostics.saveFailed', { error: err instanceof Error ? err.message : String(err) }),
        'error'
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Row title={t('diagnostics.export.title')} sub={t('diagnostics.export.sub')}>
        <button className="btn btn-tertiary small" disabled={busy} onClick={() => void save()}>
          {busy ? t('common:status.saving') : t('diagnostics.export.button')}
        </button>
      </Row>
      <label className="perm-row" style={{ marginBottom: 12 }}>
        <input
          type="checkbox"
          checked={includeAddresses}
          onChange={(e) => setIncludeAddresses(e.target.checked)}
        />
        {t('diagnostics.includeAddresses')}
      </label>
      <Row title={t('diagnostics.log.title')} sub={t('diagnostics.log.sub')}>
        <button
          className="btn btn-tertiary small"
          onClick={() => void window.hubbub.diagnostics.openLogFolder()}
        >
          {t('diagnostics.log.open')}
        </button>
      </Row>
    </>
  )
}
