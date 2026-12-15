import { ADDED_MAIL, isAddedMail } from '@shared/mail'

// Mail accounts added in Hubbub besides each server's own mail (Settings → Mail → + Add mail account):
// Gmail, iCloud, Yahoo or any mail server. The account is yours, not a server's: it shows in every
// server's Mail unless chosen otherwise, and in All inboxes unless left out. Its settings and password are
// kept like a server's own mail server (main/imap.ts, the password in the keychain) under its id; what's
// kept here is the list, in order, and where each shows.

export type AddedMailKind = 'google' | 'icloud' | 'yahoo' | 'other'

export interface AddedMailAccount {
  /** "added-" and 12 hex digits: its mail account's id in Mail, and where its settings are kept */
  id: string
  kind: AddedMailKind
  /** Its address, to list it before its settings are read */
  email: string
  /** The servers whose Mail shows it; not there: every server's */
  servers?: string[]
  /** Left out of All inboxes */
  notUnified?: boolean
}

/** Where the names given to added accounts are kept in mailAccountNames: for every server */
export const EVERY_SERVER = '*'

const KINDS: AddedMailKind[] = ['google', 'icloud', 'yahoo', 'other']

/** A new account's id */
export function newAddedId(random: () => number = Math.random): string {
  let hex = ''
  for (let i = 0; i < 12; i++) hex += Math.floor(random() * 16).toString(16)
  return `${ADDED_MAIL}${hex}`
}

/** The accounts as kept, whatever was stored */
export function cleanAdded(stored: unknown): AddedMailAccount[] {
  if (!Array.isArray(stored)) return []
  const seen = new Set<string>()
  const out: AddedMailAccount[] = []
  for (const x of stored as Partial<AddedMailAccount>[]) {
    const id = x?.id
    if (!id || !isAddedMail(id) || seen.has(id)) continue
    seen.add(id)
    out.push({
      id,
      kind: KINDS.includes(x.kind as AddedMailKind) ? (x.kind as AddedMailKind) : 'other',
      email: typeof x.email === 'string' ? x.email : '',
      ...(Array.isArray(x.servers) ? { servers: x.servers.filter((s) => typeof s === 'string') } : {}),
      ...(x.notUnified ? { notUnified: true } : {})
    })
  }
  return out
}

/** Whether a server's Mail shows the account */
export const shownIn = (a: AddedMailAccount, serverId: string): boolean =>
  !a.servers || a.servers.includes(serverId)

/** The accounts a server's Mail shows, in order */
export const addedFor = (list: AddedMailAccount[], serverId: string): AddedMailAccount[] =>
  list.filter((a) => shownIn(a, serverId))

/**
 * The server an account belongs with for what should happen once (a notification of new mail, a hit in
 * search): the first of the servers, in their order, whose Mail shows it
 */
export const homeServer = (a: AddedMailAccount, order: string[]): string | undefined =>
  order.find((id) => shownIn(a, id))

/** The servers whose Mail shows it: `null` every server's (also new ones) */
export function withServers(
  list: AddedMailAccount[],
  id: string,
  servers: string[] | null
): AddedMailAccount[] {
  return list.map((a) => {
    if (a.id !== id) return a
    const { servers: _, ...rest } = a
    return servers ? { ...rest, servers: [...new Set(servers)] } : rest
  })
}

/** In All inboxes, or left out */
export function withUnified(list: AddedMailAccount[], id: string, on: boolean): AddedMailAccount[] {
  return list.map((a) => {
    if (a.id !== id) return a
    const { notUnified: _, ...rest } = a
    return on ? rest : { ...rest, notUnified: true }
  })
}

/** One place up (-1) or down (1) in the list */
export function moved(list: AddedMailAccount[], id: string, by: -1 | 1): AddedMailAccount[] {
  const i = list.findIndex((a) => a.id === id)
  const j = i + by
  if (i < 0 || j < 0 || j >= list.length) return list
  const next = [...list]
  ;[next[i], next[j]] = [next[j], next[i]]
  return next
}

/** Whether a mail account is left out of a server's All inboxes */
export function leftOutOfUnified(
  account: string,
  serverId: string,
  added: AddedMailAccount[],
  skip: Record<string, string[]>
): boolean {
  if (isAddedMail(account)) return !!added.find((a) => a.id === account)?.notUnified
  return !!skip[serverId]?.includes(account)
}

/** The accounts All inboxes gathers */
export function unifiedAccounts<A extends { id: string }>(
  accounts: A[],
  serverId: string,
  added: AddedMailAccount[],
  skip: Record<string, string[]>
): A[] {
  return accounts.filter((a) => !leftOutOfUnified(a.id, serverId, added, skip))
}

/** A server's own (or Microsoft) account in its All inboxes, or left out */
export function withSkip(
  skip: Record<string, string[]>,
  serverId: string,
  account: string,
  on: boolean
): Record<string, string[]> {
  const now = (skip[serverId] ?? []).filter((x) => x !== account)
  const next = { ...skip }
  if (on) {
    if (now.length) next[serverId] = now
    else delete next[serverId]
  } else next[serverId] = [...now, account]
  return next
}

/** What's kept of an account besides the list, by mail account id */
export interface AddedPrefs<I = unknown> {
  mailAdded: AddedMailAccount[]
  mailAccountNames: Record<string, Record<string, string>>
  mailIdentities: Record<string, I>
  mailCollapsedAccounts: Record<string, string[]>
}

/** The preferences without an account removed: out of the list, its name, its addresses, its folding */
export function prefsWithoutAdded<I>(prefs: AddedPrefs<I>, id: string): AddedPrefs<I> {
  const names = { ...prefs.mailAccountNames }
  for (const [server, map] of Object.entries(names)) {
    if (!map?.[id]) continue
    const { [id]: _, ...rest } = map
    names[server] = rest
  }
  const { [id]: _identities, ...identities } = prefs.mailIdentities
  const collapsed: Record<string, string[]> = {}
  for (const [server, list] of Object.entries(prefs.mailCollapsedAccounts))
    collapsed[server] = list.filter((x) => x !== id)
  return {
    mailAdded: prefs.mailAdded.filter((a) => a.id !== id),
    mailAccountNames: names,
    mailIdentities: identities,
    mailCollapsedAccounts: collapsed
  }
}

/** What kind of mail account a row is, for Settings' list */
export type MailAccountKind = 'nextcloud' | 'imap' | 'microsoft' | AddedMailKind

export interface MailAccountRow {
  /** Unique in the list */
  key: string
  /** The server it's of (none for an added account, which is every server's) */
  serverId?: string
  /** Its mail account id in Mail */
  account: string
  /** The name given to it, else '' */
  name: string
  email: string
  kind: MailAccountKind
  added?: AddedMailAccount
}

/**
 * Every mail account, for Settings' list: each server's own (Nextcloud Mail's, or its mail server) and its
 * Microsoft accounts, in the servers' order, then the accounts added
 */
export function mailAccountRows(input: {
  order: string[]
  own: Record<string, { kind: 'nextcloud' | 'imap'; accounts: { id: string; email: string }[] }>
  microsoft: { id: string; email: string; serverId: string }[]
  added: AddedMailAccount[]
  names: Record<string, Record<string, string>>
}): MailAccountRow[] {
  const nameOf = (server: string, account: string): string => input.names[server]?.[account]?.trim() ?? ''
  const rows: MailAccountRow[] = []
  for (const serverId of input.order) {
    const own = input.own[serverId]
    for (const a of own?.accounts ?? []) {
      if (isAddedMail(a.id) || a.id.startsWith('ms:')) continue
      rows.push({
        key: `${serverId}/${a.id}`,
        serverId,
        account: a.id,
        name: nameOf(serverId, a.id),
        email: a.email,
        kind: own?.kind ?? 'nextcloud'
      })
    }
    for (const ms of input.microsoft.filter((m) => m.serverId === serverId)) {
      const account = `ms:${ms.id}`
      rows.push({
        key: `${serverId}/${account}`,
        serverId,
        account,
        name: nameOf(serverId, account),
        email: ms.email,
        kind: 'microsoft'
      })
    }
  }
  for (const a of input.added)
    rows.push({
      key: a.id,
      account: a.id,
      name: nameOf(EVERY_SERVER, a.id),
      email: a.email,
      kind: a.kind,
      added: a
    })
  return rows
}
