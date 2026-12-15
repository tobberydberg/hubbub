import type { MsAccountInfo } from '@shared/microsoft'

// Microsoft accounts signed in before Hubbub asked to read the mailbox's settings (Outlook's categories
// and inbox rules) work as before without them; Mail says once, for each, why signing in again helps.
// "Not now" is remembered for the account, and it isn't asked again.

/** The accounts Mail asks to sign in again: shown in it (`shown`), lacking the permission, not answered */
export function signInAgainAsks(
  accounts: MsAccountInfo[],
  shown: string[],
  notNow: string[]
): MsAccountInfo[] {
  return accounts.filter(
    (a) => a.lacksLater && !a.needsSignIn && shown.includes(a.id) && !notNow.includes(a.id)
  )
}
