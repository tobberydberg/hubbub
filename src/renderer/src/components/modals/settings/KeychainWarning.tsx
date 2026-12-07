import { useEffect, useState } from 'react'
import { ShieldAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { SecretProtection } from '@shared/ipc'

// Shown in Settings → Accounts and Advanced when this computer has no system keychain for Hubbub to keep
// passwords under (Linux without GNOME Keyring or KWallet running, mostly): they are then readable by
// anyone, or any program, that can read the user's files.

const isLinux = window.hubbub.platform === 'linux'

export function KeychainWarning() {
  const { t } = useTranslation('settings')
  const [protection, setProtection] = useState<SecretProtection>('keychain')
  useEffect(() => {
    void window.hubbub.diagnostics.secretProtection().then(setProtection, () => undefined)
  }, [])
  if (protection === 'keychain') return null
  return (
    <div className="keychain-warning" role="alert">
      <ShieldAlert size={20} />
      <div>
        <strong>{t('keychain.title')}</strong>
        <p>
          {protection === 'weak' ? t('keychain.weak') : t('keychain.unavailable')}{' '}
          {isLinux ? t('keychain.fixLinux') : t('keychain.fixOther')}
        </p>
        <p>{t('keychain.privateKeys')}</p>
      </div>
    </div>
  )
}
