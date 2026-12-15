import type { MailRule } from './sieve-rules'

// Blocked senders: an address, or everyone at a domain, whose mail goes straight to Junk. Where it can,
// the mail server does it, so it works in other apps too: a Sieve rule of Hubbub's (a mail server or
// Nextcloud Mail with a filter server), or an inbox rule in Outlook (Microsoft). Otherwise Hubbub moves
// their new mail itself, while it runs. Unblocking takes the rule away; mail already in Junk stays there.

/** Where a block is kept: in the Sieve script, in Outlook's inbox rules, or by Hubbub on this computer */
export type BlockWhere = 'sieve' | 'graph' | 'hubbub'

export interface BlockedSender {
  /** An address in lower case, or "@domain" for everyone there */
  value: string
  /** The mail account it was blocked in */
  account: string
  where: BlockWhere
  /** Outlook's rule for it */
  ruleId?: string
  /** When, ms */
  at: number
}

/** The rule of Hubbub's in the Sieve script that holds the blocked senders */
export const BLOCK_RULE_ID = 'hubbub-blocked'

/** Big free mail services: blocking everyone there blocks a great many people, so it's asked first */
const FREE_MAIL = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'hotmail.se',
  'hotmail.co.uk',
  'live.com',
  'live.se',
  'msn.com',
  'yahoo.com',
  'yahoo.se',
  'yahoo.co.uk',
  'ymail.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'aol.com',
  'gmx.com',
  'gmx.de',
  'gmx.net',
  'web.de',
  'mail.com',
  'proton.me',
  'protonmail.com',
  'pm.me',
  'zoho.com',
  'yandex.com',
  'yandex.ru',
  'mail.ru',
  'qq.com',
  '163.com',
  'telia.com',
  'bredband.net',
  'spray.se'
])

/** The domain of an address, in lower case ("" when it has none) */
export const domainOf = (email: string): string => {
  const at = email.lastIndexOf('@')
  return at < 0
    ? ''
    : email
        .slice(at + 1)
        .trim()
        .toLowerCase()
}

/** What's kept for blocking an address, or everyone at its domain */
export const blockValue = (email: string, domain: boolean): string =>
  domain ? `@${domainOf(email)}` : email.trim().toLowerCase()

export const isDomainBlock = (value: string): boolean => value.startsWith('@')

/** Whether a sender is blocked by this value */
export function blocks(value: string, email: string | undefined): boolean {
  if (!email) return false
  const address = email.trim().toLowerCase()
  return isDomainBlock(value) ? domainOf(address) === value.slice(1) : address === value
}

/** The block (of this mail account) that a sender's mail falls under, if any */
export const blockedBy = (
  list: BlockedSender[],
  account: string,
  email: string | undefined
): BlockedSender | undefined => list.find((b) => b.account === account && blocks(b.value, email))

/**
 * Whether blocking this should be asked about first: your own domain, or a big free mail service. Your own
 * address is never blocked ('own-address').
 */
export function blockDoubt(
  value: string,
  own: Set<string>
): 'own-address' | 'own-domain' | 'free-mail' | null {
  if (!isDomainBlock(value)) return own.has(value) ? 'own-address' : null
  const domain = value.slice(1)
  if ([...own].some((a) => domainOf(a) === domain)) return 'own-domain'
  return FREE_MAIL.has(domain) ? 'free-mail' : null
}

/** A blocked value as a Sieve condition's value: the address, or any address at the domain */
const sieveValue = (value: string): string => (isDomainBlock(value) ? `*${value}` : value)

/** The values a block rule holds (addresses, and "@domain" for domains) */
export function blockedInRule(rule: MailRule | undefined): string[] {
  if (!rule) return []
  const out: string[] = []
  for (const c of rule.conditions) {
    if (c.field !== 'from' || c.not) continue
    for (const v of c.values) {
      const value = v.trim().toLowerCase()
      if (c.op === 'is' && value.includes('@') && !value.startsWith('*')) out.push(value)
      else if (c.op === 'matches' && /^\*@[^@*?\s]+$/.test(value)) out.push(value.slice(1))
    }
  }
  return [...new Set(out)]
}

/** The block rule with these values: mail from them moves to Junk, and nothing after it runs */
export function blockRule(values: string[], junk: string, name: string): MailRule {
  const addresses = values.filter((v) => !isDomainBlock(v))
  const domains = values.filter(isDomainBlock)
  return {
    id: BLOCK_RULE_ID,
    name,
    enabled: true,
    match: 'any',
    conditions: [
      ...(addresses.length ? [{ field: 'from' as const, op: 'is' as const, values: addresses }] : []),
      ...(domains.length
        ? [{ field: 'from' as const, op: 'matches' as const, values: domains.map(sieveValue) }]
        : [])
    ],
    actions: [{ type: 'move', folder: junk }],
    stop: true
  }
}

/**
 * The rules with a value blocked (or unblocked): the block rule changed, made first when there's none,
 * and taken away when nothing is left in it
 */
export function withBlock(
  rules: MailRule[],
  value: string,
  on: boolean,
  junk: string,
  name: string
): MailRule[] {
  const current = rules.find((r) => r.id === BLOCK_RULE_ID)
  const had = blockedInRule(current)
  const values = on ? [...new Set([...had, value])] : had.filter((v) => v !== value)
  if (!values.length) return rules.filter((r) => r.id !== BLOCK_RULE_ID)
  // Where the mail goes as it was set (a folder renamed by hand stays), else the Junk folder
  const folder = current?.actions.find((a) => a.type === 'move')
  const next = blockRule(values, folder?.type === 'move' ? folder.folder : junk, current?.name ?? name)
  return current ? rules.map((r) => (r.id === BLOCK_RULE_ID ? next : r)) : [next, ...rules]
}

/** Outlook's inbox rule for a block: mail from it moves to Junk Email, and no other rule runs */
export function graphBlockRule(value: string, junkFolderId: string, name: string): Record<string, unknown> {
  return {
    displayName: name,
    sequence: 1,
    isEnabled: true,
    conditions: isDomainBlock(value)
      ? { senderContains: [value] }
      : { fromAddresses: [{ emailAddress: { address: value } }] },
    actions: { moveToFolder: junkFolderId, stopProcessingRules: true }
  }
}

/** Every block of a server: those kept here, and those found in its Sieve script (made elsewhere), A to Z */
export function allBlocked(kept: BlockedSender[], inScript: string[]): BlockedSender[] {
  const out = [...kept]
  for (const value of inScript)
    if (!out.some((b) => b.where === 'sieve' && b.value === value))
      out.push({ value, account: '', where: 'sieve', at: 0 })
  return out.sort((a, b) => a.value.replace(/^@/, '').localeCompare(b.value.replace(/^@/, '')))
}
