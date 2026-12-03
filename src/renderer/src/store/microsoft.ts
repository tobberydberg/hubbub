import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import type { MsAccountInfo } from '@shared/microsoft'

// Microsoft accounts as the main process keeps them (without their tokens), and which one's hub shows:
// a Microsoft account shown as its own hub keeps what it reads with one of your servers, and the server's
// parts then show only the account's mail, calendars and contacts.

interface MicrosoftStore {
  accounts: MsAccountInfo[]
  /** The Microsoft account whose hub is shown, or null */
  hub: string | null
  /** What went wrong reading each account, by part */
  errors: Record<string, string | undefined>
}

export const useMicrosoft = create<MicrosoftStore>()(
  immer(() => ({ accounts: [], hub: null, errors: {} }) as MicrosoftStore)
)
