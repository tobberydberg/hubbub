import { useTranslation } from 'react-i18next'
import { Settings } from 'lucide-react'
import { PART_SETTINGS, type PartWithSettings } from '@renderer/lib/part-settings'
import { setApp } from '@renderer/store/app'

// The shortcut from a part to its settings: a small gear at the end of the part's sidebar header, and the
// same in the left bar's right-click menu (see ServerRail). Settings opens at the part's page, or at the
// section its settings are in.

/** Opens Settings where a part's settings are */
export function openPartSettings(part: PartWithSettings): void {
  const { page, section } = PART_SETTINGS[part]
  setApp({ modal: { type: 'settings', tab: page, ...(section ? { section } : {}) } })
}

/** "Mail settings…", "Calendar settings…" */
export function usePartSettingsLabel(): (part: PartWithSettings) => string {
  const { t } = useTranslation()
  return (part) => t(`settingsTidy.partSettings.${part}`)
}

/** The gear in a part's sidebar header */
export function PartSettingsButton({ part }: { part: PartWithSettings }) {
  const label = usePartSettingsLabel()(part)
  return (
    <button
      className="round-btn part-settings-btn"
      title={label}
      aria-label={label}
      onClick={() => openPartSettings(part)}
    >
      <Settings size={15} />
    </button>
  )
}
