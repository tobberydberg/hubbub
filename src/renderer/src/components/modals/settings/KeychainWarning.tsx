import { useEffect, useState } from 'react'
import { ShieldAlert } from 'lucide-react'
import type { SecretProtection } from '@shared/ipc'

// Shown in Settings → Accounts and Advanced when this computer has no system keychain for Hubbub to keep
// passwords under (Linux without GNOME Keyring or KWallet running, mostly): they are then readable by
// anyone, or any program, that can read the user's files.

const isLinux = window.hubbub.platform === 'linux'

export function KeychainWarning() {
  const [protection, setProtection] = useState<SecretProtection>('keychain')
  useEffect(() => {
    void window.hubbub.diagnostics.secretProtection().then(setProtection, () => undefined)
  }, [])
  if (protection === 'keychain') return null
  return (
    <div className="keychain-warning" role="alert">
      <ShieldAlert size={20} />
      <div>
        <strong>Passwords on this computer are not protected by the system keychain</strong>
        <p>
          {protection === 'weak'
            ? 'No keyring is running on this system, so the passwords Hubbub keeps (for your servers, mail and calendars) are only scrambled, in a way anyone who can read your files can undo.'
            : 'Hubbub couldn’t use your system’s keychain, so the passwords it keeps (for your servers, mail and calendars) are stored where anyone who can read your files can read them.'}{' '}
          {isLinux
            ? 'Install and unlock GNOME Keyring or KWallet, restart Hubbub, then remove and add your servers again to store their passwords protected.'
            : 'Once the keychain works again, restart Hubbub, then remove and add your servers again to store their passwords protected.'}
        </p>
        <p>
          Private keys for signed and encrypted mail are only kept locked with their passphrase meanwhile.
        </p>
      </div>
    </div>
  )
}
