import { useTranslation } from 'react-i18next'
import type { MsAccountInfo } from '@shared/microsoft'
import { setAccounts } from '@renderer/sync/microsoft'
import { Toggle } from '../common/Modal'

// Settings → Microsoft 365, under a signed-in work or school account: the company directory, everyone in
// the organization in Contacts and as suggestions while writing mail and inviting people. Off until turned
// on, since its permissions often need the administrator's consent; turned on, signing in again asks for
// them. Not for personal accounts (Outlook.com has no directory).

export function MsDirectorySetting({
  account: a,
  refused,
  onDone
}: {
  account: MsAccountInfo
  /** Signing in again was refused for want of consent */
  refused: boolean
  onDone: () => void
}) {
  const { t } = useTranslation('settings')
  if (a.personal !== false) return null
  const turn = async (on: boolean): Promise<void> => {
    setAccounts(await window.hubbub.microsoft.update(a.id, { parts: { ...a.parts, directory: on } }))
    onDone()
  }
  return (
    <>
      <div className="setting-row">
        <div className="sr-label">
          <div className="sr-title">{t('msPeople.directory')}</div>
          <div className="sr-sub">{t('msPeople.directorySub')}</div>
        </div>
        <Toggle on={!!a.parts.directory} onChange={(v) => void turn(v)} />
      </div>
      {refused && a.parts.directory && (
        <div className="ms-note error ms-directory-refused">
          <p>{t('msPeople.refused')}</p>
          <button className="btn btn-tertiary" onClick={() => void turn(false)}>
            {t('msPeople.turnOff')}
          </button>
        </div>
      )}
    </>
  )
}
