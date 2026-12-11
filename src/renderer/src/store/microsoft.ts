import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import type { MsAccountInfo } from '@shared/microsoft'
import type { BusyStatus } from './external'

// Microsoft accounts as the main process keeps them (without their tokens), and which one's hub shows:
// a Microsoft account shown as its own hub keeps what it reads with one of your servers, and the server's
// parts then show only the account's mail, calendars and contacts.

interface MicrosoftStore {
  accounts: MsAccountInfo[]
  /** The Microsoft account whose hub is shown, or null */
  hub: string | null
  /** What went wrong reading each account, by part */
  errors: Record<string, string | undefined>
  /** How copying each calendar's busy time into Nextcloud went, by its source (msBusySourceId) */
  busy: Record<string, BusyStatus>
}

export const useMicrosoft = create<MicrosoftStore>()(
  immer(() => ({ accounts: [], hub: null, errors: {}, busy: {} }) as MicrosoftStore)
)
