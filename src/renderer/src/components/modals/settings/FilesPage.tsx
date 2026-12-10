import { Trans, useTranslation } from 'react-i18next'
import { featureName, isOn } from '@renderer/lib/features'
import { usePrefs } from '@renderer/store/prefs'
import { FilesOpenSettings } from './FilesOpenSettings'
import { GoTo, Section } from './ui'

// Settings → Files: how Files opens files (inside Hubbub, or in this computer's own app for them). With
// Files off in Features, a line says so instead.

export function FilesPage() {
  const { t } = useTranslation('settings')
  const filesOn = usePrefs((s) => isOn(s.features, 'files'))
  if (!filesOn)
    return (
      <p className="settings-intro">
        <Trans
          t={t}
          i18nKey="settingsTidy.filesOff"
          components={{
            go: (
              <GoTo page="features" title={featureName('files')}>
                {null}
              </GoTo>
            )
          }}
        />
      </p>
    )
  return (
    <Section page="files" id="open" intro={t('filesOpen.intro')}>
      <FilesOpenSettings />
    </Section>
  )
}
