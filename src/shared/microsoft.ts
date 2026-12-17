// Microsoft 365 and Outlook.com in Hubbub: what the window and the main process say to each other about a
// Microsoft account (signed in with OAuth, read and written through Microsoft Graph). The window maps
// Graph's mail, events and contacts to Hubbub's own; the main process keeps the tokens.

import type { BusyBlocking } from './ipc'
import type { OutgoingMail } from './mail'

/**
 * The parts of a Microsoft account Hubbub can show. The company directory (everyone in the organization,
 * and the people you work with) is optional and off until turned on: its permissions often need an
 * administrator's consent, and a sign-in asking for permissions not consented to fails as a whole.
 */
export type MsPart = 'mail' | 'calendar' | 'contacts' | 'directory'

/** Which parts are on (accounts signed in before the directory came have no `directory`: off) */
export type MsParts = Record<Exclude<MsPart, 'directory'>, boolean> & { directory?: boolean }

/** The tenant of personal Microsoft accounts (Outlook.com, Hotmail): they have no company directory */
export const CONSUMER_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad'

/** What the company directory asks for: everyone's name, address and picture, and the people you work with */
export const DIRECTORY_SCOPES = ['User.ReadBasic.All', 'People.Read']

/**
 * Asked for with mail but not missed when an account signed in before Hubbub asked (it doesn't make them
 * sign in again): the mailbox's settings, which keep Outlook's categories (labels) and their colours
 */
export const LATER_SCOPES = ['MailboxSettings.ReadWrite']

/** Whether an account with mail was signed in before Hubbub asked for LATER_SCOPES (`scopes`: those agreed to) */
export function lacksLater(parts: MsParts, scopes: string[]): boolean {
  const have = new Set(scopes.map((s) => s.toLowerCase()))
  return parts.mail && LATER_SCOPES.some((s) => !have.has(s.toLowerCase()))
}

/**
 * How it shows: as its own hub in the left bar (with its own Mail, Calendar and Contacts), or in the parts
 * of one of your servers (an extra mail account, its calendars, "Microsoft contacts")
 */
export type MsMode = 'hub' | 'integrated'

export interface MsAccountInfo {
  id: string
  /** The address signed in with */
  email: string
  name: string
  /** "common", "organizations", "consumers" or a tenant's id or domain */
  tenant: string
  /** The app registration's Application (client) ID */
  clientId: string
  mode: MsMode
  /** The server it shows with (integrated), or keeps what it reads with (its own hub) */
  serverId: string
  parts: MsParts
  /** A personal Microsoft account (Outlook.com): no company directory. Unknown until Microsoft said */
  personal?: boolean
  /** Its color in the left bar */
  color: string
  /** Signed out (the sign-in was taken back or ran out): sign in again */
  needsSignIn?: boolean
  /** A part was turned on that wasn't agreed to at sign-in: sign in again to allow it */
  missingScopes?: boolean
  /**
   * Signed in before Hubbub asked for the mailbox's settings (LATER_SCOPES): Outlook's label colours and
   * blocking by an Outlook rule wait for it to sign in again, which it may choose not to
   */
  lacksLater?: boolean
  /** Calendars whose busy time is copied into a Nextcloud calendar of its server, by Graph's calendar id */
  busy?: Record<string, BusyBlocking>
  /** Calendars that busy time from the server's calendars is copied into, by Graph's calendar id */
  busyInto?: Record<string, MsBusyInto>
}

/** Busy time copied into a Microsoft calendar from the server's calendars and calendars from elsewhere */
export interface MsBusyInto {
  /** The calendars it comes from: Nextcloud calendars' paths, and "ext:" paths of calendars from elsewhere */
  from: string[]
  /** The title the copies get, e.g. "Busy" */
  title: string
  /** Whether all-day events block whole days too */
  allDay: boolean
}

/** A change to an account; `busy` changes only the calendars named (null turns one off) */
export type MsAccountPatch = Partial<
  Pick<MsAccountInfo, 'mode' | 'serverId' | 'parts' | 'color' | 'name'>
> & {
  busy?: Record<string, BusyBlocking | null>
  busyInto?: Record<string, MsBusyInto | null>
}

export interface MsSignInInput {
  clientId: string
  tenant: string
  mode: MsMode
  serverId: string
  parts: MsParts
  /** Signing in again to this account */
  replaces?: string
}

export type MsSignInResult =
  | { ok: true; account: MsAccountInfo }
  /** `consent`: refused for want of an administrator's consent to the company directory's permissions */
  | { ok: false; error: string; consent?: boolean }

export interface GraphRequest {
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  /** A path under Graph's address ("/me/messages"), or a whole next or delta link Graph gave */
  path: string
  query?: Record<string, string | number | boolean | undefined>
  body?: unknown
  headers?: Record<string, string>
}

export interface GraphResponse<T = unknown> {
  ok: boolean
  status: number
  data: T | null
  error?: string
  /** Graph's error code (ErrorItemNotFound, ErrorInvalidRequest, …), when it gave one */
  code?: string
  /** Throttled (429) still after waiting once: the seconds Graph asks to wait */
  retryAfter?: number
}

export interface MicrosoftApi {
  list(): Promise<MsAccountInfo[]>
  /** The client ID Hubbub comes with, if any ('' when you register your own) */
  builtInClientId(): Promise<string>
  /** Signs in in the browser (authorization code with PKCE) and keeps the account */
  signIn(input: MsSignInInput): Promise<MsSignInResult>
  cancelSignIn(): Promise<void>
  /** Moved to another server, its busy time settings are dropped (they name that server's calendars) */
  update(id: string, patch: MsAccountPatch): Promise<MsAccountInfo[]>
  /** Signs out and forgets the account */
  remove(id: string): Promise<MsAccountInfo[]>
  /** A request to Microsoft Graph as the account */
  graph<T = unknown>(id: string, req: GraphRequest): Promise<GraphResponse<T>>
  /**
   * A person's picture in the organization's directory, as a data: URL (small), or null when they have
   * none; kept a while, so asking again is cheap
   */
  photo(id: string, userId: string): Promise<string | null>
  /** Sends a message as the account (put together here, as for a mail server), kept in Sent Items */
  sendMail(id: string, hostAccountId: string, mail: OutgoingMail): Promise<void>
  /** Saves a draft in Drafts, replacing the one before; its id */
  saveDraft(id: string, hostAccountId: string, mail: OutgoingMail, replaces?: string): Promise<string | null>
  /** The accounts changed in the main process (signed out, say) */
  onChanged(cb: (accounts: MsAccountInfo[]) => void): () => void
}

/** What to ask for: only what the parts turned on need (never the directory for a personal account) */
export function msScopes(parts: MsParts, personal?: boolean): string[] {
  return [
    'offline_access',
    'openid',
    'profile',
    'User.Read',
    ...(parts.mail ? ['Mail.ReadWrite', 'Mail.Send', ...LATER_SCOPES] : []),
    ...(parts.calendar ? ['Calendars.ReadWrite'] : []),
    ...(parts.contacts ? ['Contacts.ReadWrite'] : []),
    ...(parts.directory && !personal ? DIRECTORY_SCOPES : [])
  ]
}

/** The parts asked for, as booleans (from the window, or as kept: no directory is off) */
export function cleanParts(parts: Partial<Record<MsPart, unknown>> | undefined, personal?: boolean): MsParts {
  return {
    mail: !!parts?.mail,
    calendar: !!parts?.calendar,
    contacts: !!parts?.contacts,
    directory: !!parts?.directory && !personal
  }
}

/** The tenant an ID token was given in (its "tid"), or undefined. Not checked: it's read only to tell */
export function tenantOfIdToken(idToken: string | undefined): string | undefined {
  const payload = idToken?.split('.')[1]
  if (!payload) return undefined
  try {
    const claims = JSON.parse(
      atob(
        payload
          .replace(/-/g, '+')
          .replace(/_/g, '/')
          .padEnd(Math.ceil(payload.length / 4) * 4, '=')
      )
    ) as { tid?: unknown }
    return typeof claims.tid === 'string' ? claims.tid : undefined
  } catch {
    return undefined
  }
}

/**
 * Whether an account is a personal one: signed in with the consumers tenant, or Microsoft said its tenant
 * is the one of personal accounts. Undefined while unknown.
 */
export function isPersonal(tenant: string, tenantId?: string): boolean | undefined {
  if (tenant.toLowerCase() === 'consumers') return true
  if (!tenantId) return undefined
  return tenantId.toLowerCase() === CONSUMER_TENANT
}

/**
 * Whether a sign-in failed for want of consent to a permission: an administrator must grant it (AADSTS65001
 * not consented, 90094/90095/900941 admin approval needed), or it was declined (65004)
 */
export function consentRefused(error: string | undefined, description: string | undefined): boolean {
  return error === 'consent_required' || /\bAADSTS(65001|65004|90094|90095|900941)\b/.test(description ?? '')
}
