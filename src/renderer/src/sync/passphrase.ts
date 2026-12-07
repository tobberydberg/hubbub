import { t } from '@renderer/i18n'
import { setApp } from '@renderer/store/app'

// A private key kept protected by its passphrase is opened when it's first used: the main process says so
// ("PASSPHRASE:<key id>:<what>"), the passphrase is asked for here, and what was asked is tried again. The
// key stays open until Hubbub quits (or "Forget passphrases now").

/** The key a failure asks the passphrase of, when it does */
export function passphraseAsked(err: unknown): { id: string; label: string } | null {
  const m = /PASSPHRASE:([^:\s]+):(.+)$/.exec(err instanceof Error ? err.message : String(err))
  return m ? { id: m[1], label: m[2].trim() } : null
}

/** What the passphrase is asked for, from the main process's label ("OpenPGP key for anna@example.com") */
function passphraseTitle(label: string): string {
  const m = /^(OpenPGP key|S\/MIME certificate) for (.+)$/.exec(label)
  if (m)
    return t(m[1] === 'OpenPGP key' ? 'notices:passphrase.titlePgp' : 'notices:passphrase.titleSmime', {
      email: m[2]
    })
  if (label === 'your key') return t('notices:passphrase.titleKey')
  return t('notices:passphrase.title', { label })
}

/** Asks for a key's passphrase; resolves true once the key is open, false when cancelled */
export function askPassphrase(id: string, label: string): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false
    setApp({
      modal: {
        type: 'ask-name',
        title: passphraseTitle(label),
        placeholder: t('notices:passphrase.placeholder'),
        confirmLabel: t('notices:passphrase.unlock'),
        secret: true,
        onSubmit: async (passphrase) => {
          try {
            await window.hubbub.mailKeys.unlock(id, passphrase)
            done = true
            resolve(true)
          } catch {
            return t('notices:passphrase.wrong')
          }
        },
        onCancel: () => {
          if (!done) resolve(false)
        }
      }
    })
  })
}

/** Runs something with private keys, asking for passphrases as it needs them (at most a few times) */
export async function withPassphrases<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run()
    } catch (err) {
      const asked = passphraseAsked(err)
      if (!asked || attempt >= 3) throw err
      if (!(await askPassphrase(asked.id, asked.label))) throw new Error(t('notices:passphrase.notGiven'))
    }
  }
}
