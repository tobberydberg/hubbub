import type { ImapSettings } from '@shared/ipc'
import type { MailDiscovery } from '@shared/mail'

// The mail providers Hubbub knows the servers of (Settings → Mail → + Add mail account): Google (Gmail
// and Workspace), iCloud and Yahoo. Each is read over IMAP and sent through with SMTP, signed in to with
// the address and an app password the user makes at the provider (none of them takes the account's own
// password from a mail app). The settings are as the providers publish them.

export type MailPresetId = 'google' | 'icloud' | 'yahoo'

type Server = { host: string; port: number; security: ImapSettings['security'] }

export interface MailPreset {
  id: MailPresetId
  imap: Server
  smtp: Server
  /**
   * The user names to sign in to IMAP with, tried in turn: the address, and for iCloud then the part
   * before the @ (which some older iCloud accounts need)
   */
  usernames: (email: string) => string[]
  /** Where the user makes an app password (opened in the browser) */
  appPasswordUrl: string
  /** The provider's addresses, to suggest it when such an address is added as Other */
  domains: string[]
  /** Its server for sending keeps a copy in Sent itself (Gmail): Hubbub doesn't put another one there */
  savesSent?: boolean
}

const localPart = (email: string): string => email.split('@')[0] ?? ''

export const MAIL_PRESETS: Record<MailPresetId, MailPreset> = {
  google: {
    id: 'google',
    imap: { host: 'imap.gmail.com', port: 993, security: 'tls' },
    smtp: { host: 'smtp.gmail.com', port: 465, security: 'tls' },
    usernames: (email) => [email],
    appPasswordUrl: 'https://myaccount.google.com/apppasswords',
    domains: ['gmail.com', 'googlemail.com'],
    savesSent: true
  },
  icloud: {
    id: 'icloud',
    imap: { host: 'imap.mail.me.com', port: 993, security: 'tls' },
    smtp: { host: 'smtp.mail.me.com', port: 587, security: 'starttls' },
    usernames: (email) => [...new Set([email, localPart(email)].filter(Boolean))],
    appPasswordUrl: 'https://account.apple.com/account/manage',
    domains: ['icloud.com', 'me.com', 'mac.com']
  },
  yahoo: {
    id: 'yahoo',
    imap: { host: 'imap.mail.yahoo.com', port: 993, security: 'tls' },
    smtp: { host: 'smtp.mail.yahoo.com', port: 465, security: 'tls' },
    usernames: (email) => [email],
    appPasswordUrl: 'https://login.yahoo.com/account/security',
    domains: ['yahoo.com', 'ymail.com', 'rocketmail.com']
  }
}

/** A well-formed mail address */
export const isMailAddress = (email: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())

/** The provider whose address this is, when Hubbub knows it (Workspace addresses can't be told) */
export function presetForAddress(email: string): MailPresetId | null {
  const domain = email.trim().toLowerCase().split('@')[1]
  if (!domain) return null
  const found = Object.values(MAIL_PRESETS).find(
    (p) => p.domains.includes(domain) || (p.id === 'yahoo' && /^yahoo\.[a-z.]+$/.test(domain))
  )
  return found?.id ?? null
}

/**
 * The settings for an address at a provider, signed in to with `username` (one of its `usernames`).
 * Sending signs in with the address itself and the same app password. `server`: the local server to use
 * instead, while testing.
 */
export function presetSettings(
  preset: MailPreset,
  email: string,
  name: string,
  username: string,
  server?: Pick<MailDiscovery, 'imap' | 'smtp'> | null
): ImapSettings {
  const address = email.trim()
  const imap = server?.imap ?? preset.imap
  const smtp = server?.smtp ?? preset.smtp
  return {
    host: imap.host,
    port: imap.port,
    security: imap.security,
    username,
    folders: ['INBOX'],
    email: address,
    ...(name.trim() ? { name: name.trim() } : {}),
    ...(preset.savesSent ? { saveSent: false } : {}),
    smtp: {
      host: smtp.host,
      port: smtp.port,
      security: smtp.security,
      // The same as for reading, but where reading signs in without the domain
      username: username === address ? '' : address,
      ownPassword: false
    }
  }
}

/** The settings found for an address (Other), as Hubbub keeps them */
export function discoveredSettings(
  found: Pick<MailDiscovery, 'imap' | 'smtp'>,
  email: string,
  name: string
): ImapSettings | null {
  if (!found.imap) return null
  return {
    host: found.imap.host,
    port: found.imap.port,
    security: found.imap.security,
    username: found.imap.username || email.trim(),
    folders: ['INBOX'],
    email: email.trim(),
    ...(name.trim() ? { name: name.trim() } : {}),
    ...(found.smtp
      ? {
          smtp: {
            host: found.smtp.host,
            port: found.smtp.port,
            security: found.smtp.security,
            username:
              found.smtp.username === (found.imap.username || email.trim()) ? '' : found.smtp.username,
            ownPassword: false
          }
        }
      : {})
  }
}

/** Whether a mail server's error says it refused the user name or password (main/imap.ts's words) */
export const signInRefused = (error: string): boolean =>
  /user name or password was not accepted|användarnamnet eller lösenordet godtogs inte/i.test(error)

/** A server as the form sums it up: "imap.example.com:993 (TLS)" */
export const serverText = (s: Server, none: string): string =>
  `${s.host}:${s.port} (${s.security === 'tls' ? 'TLS' : s.security === 'starttls' ? 'STARTTLS' : none})`
