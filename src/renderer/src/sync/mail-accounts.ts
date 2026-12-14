import type { MailIdentity } from '@shared/mail'
import { withAccountName } from '@renderer/lib/mail-accounts'
import { formatAddress } from '@renderer/lib/mail-compose'
import { usePrefs } from '@renderer/store/prefs'

// The names you give mail accounts in Hubbub (see lib/mail-accounts.ts), kept per server.

/** Names a mail account, or (empty) takes its name away: its address shows again */
export function setMailAccountName(serverId: string, account: string, name: string): void {
  const prefs = usePrefs.getState()
  prefs.set({
    mailAccountNames: {
      ...prefs.mailAccountNames,
      [serverId]: withAccountName(prefs.mailAccountNames[serverId], account, name)
    }
  })
}

/** The names of a server's mail accounts, kept up to date */
export const useMailAccountNames = (serverId: string): Record<string, string> | undefined =>
  usePrefs((s) => s.mailAccountNames[serverId])

/** An address to send from as the From list shows it: with the account's name first, when it has one */
export function fromLabel(serverId: string, account: string, identity: MailIdentity): string {
  const address = formatAddress({ name: identity.name, email: identity.email })
  const name = usePrefs.getState().mailAccountNames[serverId]?.[account]?.trim()
  return name ? `${name} · ${address}` : address
}
