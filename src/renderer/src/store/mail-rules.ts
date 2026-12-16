import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import type { MailRule } from '@renderer/lib/sieve-rules'

// Each server's mail rules (Sieve), as last read from where they're kept: shown in Settings → Mail and
// used from Contacts (adding senders to a rule).

export interface MailRulesAccount {
  status: 'loading' | 'ready' | 'error'
  error?: string
  /** Where they're kept, in words: "Mail server (mail.example.com:4190)" or a Nextcloud Mail account */
  where?: string
  /** Through which they were read, and are written */
  via?: 'nextcloud' | 'imap'
  rules: MailRule[]
  rest: string
  /** Rules read from the script as it was written elsewhere: they're Hubbub rules once saved */
  fromScript: number
  /** The Sieve extensions the server offers; null when it doesn't say (through Nextcloud Mail) */
  extensions: string[] | null
  folders: string[]
  saving: boolean
  /** A rule to open in Settings → Mail → Rules once they're shown (from a contact's card) */
  focus?: { id: string; name: string }
}

export const useMailRules = create<{ accounts: Record<string, MailRulesAccount> }>()(
  immer(() => ({ accounts: {} }))
)

export function updateMailRules(accountId: string, fn: (r: MailRulesAccount) => void): void {
  useMailRules.setState((s) => {
    s.accounts[accountId] ??= {
      status: 'loading',
      rules: [],
      rest: '',
      fromScript: 0,
      extensions: null,
      folders: [],
      saving: false
    }
    fn(s.accounts[accountId])
  })
}
