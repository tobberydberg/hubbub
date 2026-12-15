import { useMemo } from 'react'
import { isAddedMail, type MailIdentity } from '@shared/mail'
import { EVERY_SERVER } from '@renderer/lib/mail-added'
import { withAccountName } from '@renderer/lib/mail-accounts'
import { formatAddress } from '@renderer/lib/mail-compose'
import { usePrefs } from '@renderer/store/prefs'

// The names you give mail accounts in Hubbub (see lib/mail-accounts.ts), kept per server; an added mail
// account's (see lib/mail-added.ts) once, for every server that shows it.

/** Where an account's name is kept: with the server, or for every server */
const keptWith = (serverId: string, account: string): string =>
  isAddedMail(account) ? EVERY_SERVER : serverId

/** Names a mail account, or (empty) takes its name away: its address shows again */
export function setMailAccountName(serverId: string, account: string, name: string): void {
  const prefs = usePrefs.getState()
  const key = keptWith(serverId, account)
  prefs.set({
    mailAccountNames: {
      ...prefs.mailAccountNames,
      [key]: withAccountName(prefs.mailAccountNames[key], account, name)
    }
  })
}

/** The name of a mail account in a server's Mail */
export const mailAccountName = (serverId: string, account: string): string | undefined =>
  usePrefs.getState().mailAccountNames[keptWith(serverId, account)]?.[account]?.trim()

/** The names of a server's mail accounts (with the added ones'), kept up to date */
export function useMailAccountNames(serverId: string): Record<string, string> | undefined {
  const own = usePrefs((s) => s.mailAccountNames[serverId])
  const added = usePrefs((s) => s.mailAccountNames[EVERY_SERVER])
  return useMemo(() => (added ? { ...added, ...own } : own), [own, added])
}

/** An address to send from as the From list shows it: with the account's name first, when it has one */
export function fromLabel(serverId: string, account: string, identity: MailIdentity): string {
  const address = formatAddress({ name: identity.name, email: identity.email })
  const name = mailAccountName(serverId, account)
  return name ? `${name} · ${address}` : address
}
