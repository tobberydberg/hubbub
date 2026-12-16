import { useTranslation } from 'react-i18next'
import { callControlsAt, type CallControls } from '@renderer/calls/controls'
import type { Corner } from '@renderer/calls/selfview'
import { usePrefs } from '@renderer/store/prefs'
import { Toggle } from '../../common/Modal'
import { Row } from './ui'

// Settings → Chat and calls → Calls: how the call shows you (The call view), and where the call is while you're
// elsewhere in Hubbub or in another app (During a call).

const CORNERS: Corner[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right']

export function CallViewSettings() {
  const { t } = useTranslation('settings')
  const prefs = usePrefs()
  return (
    <>
      <Row title={t('callsUx.selfInGrid.title')} sub={t('callsUx.selfInGrid.sub')}>
        <select
          className="setting-select"
          value={prefs.callSelfInGrid}
          onChange={(e) => prefs.set({ callSelfInGrid: e.target.value as typeof prefs.callSelfInGrid })}
        >
          <option value="first">{t('callsUx.selfInGrid.first')}</option>
          <option value="last">{t('callsUx.selfInGrid.last')}</option>
        </select>
      </Row>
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
      <Row title={t('callsUx.corner.title')} sub={t('callsUx.corner.sub')}>
        <CornerPicker
          label={t('callsUx.corner.title')}
          value={prefs.callSelfViewCorner}
          onChange={(c) => prefs.set({ callSelfViewCorner: c })}
        />
      </Row>
      <Row title={t('callsUx.mirror.title')} sub={t('callsUx.mirror.sub')}>
        <Toggle on={prefs.callMirrorSelf} onChange={(v) => prefs.set({ callMirrorSelf: v })} />
      </Row>
    </>
  )
}

/** The four corners of a small call, the chosen one filled; arrow keys move between them */
function CornerPicker({
  label,
  value,
  onChange
}: {
  label: string
  value: Corner
  onChange: (corner: Corner) => void
}) {
  const { t } = useTranslation('settings')
  return (
    <div
      className="corner-picker"
      role="radiogroup"
      aria-label={label}
      onKeyDown={(e) => {
        const i = CORNERS.indexOf(value)
        const next =
          e.key === 'ArrowLeft' || e.key === 'ArrowRight'
            ? CORNERS[i ^ 1]
            : e.key === 'ArrowUp' || e.key === 'ArrowDown'
              ? CORNERS[i ^ 2]
              : null
        if (!next) return
        e.preventDefault()
        onChange(next)
        ;(e.currentTarget.querySelector(`[data-corner="${next}"]`) as HTMLElement | null)?.focus()
      }}
    >
      {CORNERS.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          data-corner={c}
          aria-checked={c === value}
          tabIndex={c === value ? 0 : -1}
          className={c === value ? 'on' : ''}
          title={t(`callsUx.corner.${c}`)}
          aria-label={t(`callsUx.corner.${c}`)}
          onClick={() => onChange(c)}
        />
      ))}
    </div>
  )
}

/** Where the call is while you're elsewhere in Hubbub, and the mini call window while you're in another app */
export function CallControlSettings() {
  const { t } = useTranslation('settings')
  const prefs = usePrefs()
  const dock = prefs.railStyle === 'dock'
  const inSidebar = callControlsAt(prefs.callControls, prefs.railStyle) === 'sidebar'
  return (
    <>
      <Row
        title={t('callsUx.controls.title')}
        sub={dock ? `${t('callsUx.controls.sub')} ${t('callsUx.controls.dock')}` : t('callsUx.controls.sub')}
      >
        <select
          className="setting-select"
          value={prefs.callControls}
          onChange={(e) => prefs.set({ callControls: e.target.value as CallControls })}
        >
          <option value="sidebar">{t('callsUx.controls.sidebar')}</option>
          <option value="rail">{t('callsUx.controls.rail')}</option>
          <option value="off">{t('callsUx.controls.off')}</option>
        </select>
      </Row>
      <Row title={t('callsUx.sidebarStyle.title')} sub={t('callsUx.sidebarStyle.sub')}>
        <select
          className="setting-select"
          value={prefs.callSidebarStyle}
          disabled={!inSidebar}
          onChange={(e) => prefs.set({ callSidebarStyle: e.target.value as typeof prefs.callSidebarStyle })}
        >
          <option value="compact">{t('callsUx.sidebarStyle.compact')}</option>
          <option value="full">{t('callsUx.sidebarStyle.full')}</option>
        </select>
      </Row>
      <Row title={t('callsUx.mini.title')} sub={t('callsUx.mini.sub')}>
        <Toggle on={prefs.callMiniWindow} onChange={(v) => prefs.set({ callMiniWindow: v })} />
      </Row>
    </>
  )
}
