import { useEffect, useState } from 'react'
import { AppWindow, Monitor } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import type { ScreenSource } from '@shared/ipc'
import { closeScreenPicker, shareScreen } from '@renderer/calls/call'
import { Modal } from '../common/Modal'

// Choose what to share: an entire screen or one window. Thumbnails refresh while the picker is open. A
// dialog like the others (Tab stays inside, Escape closes), also in the popped-out call's window.

const REFRESH = 4000
const isMac = window.hubbub.platform === 'darwin'

export function ScreenPicker() {
  const { t } = useTranslation(['calls', 'common'])
  const [sources, setSources] = useState<ScreenSource[] | null>(null)
  const [tab, setTab] = useState<'screen' | 'window'>('screen')
  const [selected, setSelected] = useState<string | null>(null)
  const [access, setAccess] = useState<'granted' | 'denied' | 'unknown'>('granted')

  useEffect(() => {
    let stopped = false
    const load = async (): Promise<void> => {
      const [list, status] = await Promise.all([
        window.hubbub.calls.screenSources(),
        window.hubbub.calls.screenAccess()
      ])
      if (stopped) return
      setSources(list)
      setAccess(status)
    }
    void load()
    const timer = setInterval(() => void load(), REFRESH)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [])

  const shown = (sources ?? []).filter((s) => s.kind === tab)
  const count = (kind: ScreenSource['kind']): number => (sources ?? []).filter((s) => s.kind === kind).length
  const share = (id: string): void => void shareScreen(id)

  return (
    <Modal
      title={t('controls.shareScreen')}
      size="large"
      onClose={closeScreenPicker}
      footer={
        <>
          <span className="sp-tip">{tab === 'window' ? t('screen.tipWindow') : t('screen.tipScreen')}</span>
          <button className="btn btn-tertiary" onClick={closeScreenPicker}>
            {t('common:actions.cancel')}
          </button>
          <button
            className="btn btn-primary"
            disabled={!selected}
            onClick={() => selected && share(selected)}
          >
            {t('screen.share')}
          </button>
        </>
      }
    >
      <div className="sp-tabs" role="tablist">
        <button
          role="tab"
          aria-selected={tab === 'screen'}
          className={tab === 'screen' ? 'active' : ''}
          onClick={() => setTab('screen')}
        >
          <Monitor size={16} /> {t('screen.entire', { n: count('screen') })}
        </button>
        <button
          role="tab"
          aria-selected={tab === 'window'}
          className={tab === 'window' ? 'active' : ''}
          onClick={() => setTab('window')}
        >
          <AppWindow size={16} /> {t('screen.window', { n: count('window') })}
        </button>
      </div>
      {isMac && (access !== 'granted' || sources?.length === 0) && (
        <div className="sp-permission">
          {access === 'granted' ? (
            // Allowed as far as macOS says, yet it shows nothing: the permission belongs to an earlier
            // build (Hubbub isn't signed by a registered developer yet, so each update is a new app to
            // macOS), or Hubbub wasn't restarted after it was allowed
            <span>
              <Trans t={t} i18nKey="screen.notShowing" components={{ strong: <strong /> }} />
            </span>
          ) : (
            <span>
              <Trans t={t} i18nKey="screen.permission" components={{ strong: <strong /> }} />
            </span>
          )}
          <button
            className="btn btn-tertiary small"
            onClick={() => void window.hubbub.calls.openScreenSettings()}
          >
            {t('screen.openSettings')}
          </button>
        </div>
      )}

      <div className="sp-grid">
        {sources === null && <div className="sp-empty">{t('screen.looking')}</div>}
        {sources !== null && shown.length === 0 && (
          <div className="sp-empty">{tab === 'screen' ? t('screen.noScreens') : t('screen.noWindows')}</div>
        )}
        {shown.map((s) => (
          <button
            key={s.id}
            className={`sp-source${selected === s.id ? ' selected' : ''}`}
            onClick={() => setSelected(s.id)}
            onDoubleClick={() => share(s.id)}
            title={s.name}
          >
            <span className="sp-thumb">
              {s.thumbnail ? <img src={s.thumbnail} alt="" /> : <Monitor size={32} />}
            </span>
            <span className="sp-name">
              {s.icon && <img src={s.icon} alt="" />}
              {s.name}
            </span>
          </button>
        ))}
      </div>
    </Modal>
  )
}
