import { useState } from 'react'
import { Info, LogIn } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { MsAccountInfo } from '@shared/microsoft'
import { signInAgainAsks } from '@renderer/lib/ms-sign-in-again'
import { showToast } from '@renderer/store/app'
import { useMicrosoft } from '@renderer/store/microsoft'
import { usePrefs } from '@renderer/store/prefs'
import { signInAgain, useMsShown } from '@renderer/sync/microsoft'

// A Microsoft account signed in before Hubbub asked to read the mailbox's settings: Mail says, once, why
// signing in again helps (Outlook's label colours, blocked senders as an Outlook rule), with Sign in
// again and Not now (remembered for the account). The Labels page and Blocked senders keep a small line.

/** Signs the account in again; says what went wrong, if anything did */
function useSignInAgain(): { busy: boolean; run: (a: MsAccountInfo) => Promise<void> } {
  const [busy, setBusy] = useState(false)
  const run = async (a: MsAccountInfo): Promise<void> => {
    setBusy(true)
    const error = await signInAgain(a)
    setBusy(false)
    if (error) showToast(error, 'error')
  }
  return { busy, run }
}

/** Over Mail's list: one account at a time */
export function MsSignInAgainBanner({ accountId }: { accountId: string }) {
  const { t } = useTranslation('mail')
  const shown = useMsShown(accountId, 'mail').accounts
  const accounts = useMicrosoft((s) => s.accounts)
  const notNow = usePrefs((s) => s.msSignInAgainNotNow)
  const { busy, run } = useSignInAgain()
  const [a] = signInAgainAsks(accounts, shown, notNow)
  if (!a) return null
  return (
    <div className="mail-banner ms-sign-in-again" role="status">
      <Info size={15} />
      <span>{t('msAgain.text', { email: a.email })}</span>
      <button className="btn btn-primary small" disabled={busy} onClick={() => void run(a)}>
        <LogIn size={14} /> {t('msAgain.signIn')}
      </button>
      <button
        className="btn btn-tertiary small"
        onClick={() => usePrefs.getState().set({ msSignInAgainNotNow: [...notNow, a.id] })}
      >
        {t('msAgain.notNow')}
      </button>
    </div>
  )
}

/** A line for the Labels page or Blocked senders: why, and Sign in again (`ms`: the Microsoft accounts' ids) */
export function MsSignInAgainLine({ ms, why }: { ms: string[]; why: 'colors' | 'rules' }) {
  const { t } = useTranslation('mail')
  const accounts = useMicrosoft((s) => s.accounts).filter(
    (a) => ms.includes(a.id) && a.lacksLater && !a.needsSignIn
  )
  const { busy, run } = useSignInAgain()
  if (!accounts.length) return null
  return (
    <>
      {accounts.map((a) => (
        <p key={a.id} className="imap-note ms-sign-in-again-line">
          {t(`msAgain.${why}`, { email: a.email })}{' '}
          <button className="link-btn" disabled={busy} onClick={() => void run(a)}>
            {t('msAgain.signIn')}
          </button>
        </p>
      ))}
    </>
  )
}
