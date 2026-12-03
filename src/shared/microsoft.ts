// Microsoft 365 and Outlook.com in Hubbub: what the window and the main process say to each other about a
// Microsoft account (signed in with OAuth, read and written through Microsoft Graph). The window maps
// Graph's mail, events and contacts to Hubbub's own; the main process keeps the tokens.

import type { OutgoingMail } from './mail'

/** The parts of a Microsoft account Hubbub can show */
export type MsPart = 'mail' | 'calendar' | 'contacts'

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
  parts: Record<MsPart, boolean>
  /** Its color in the left bar */
  color: string
  /** Signed out (the sign-in was taken back or ran out): sign in again */
  needsSignIn?: boolean
  /** A part was turned on that wasn't agreed to at sign-in: sign in again to allow it */
  missingScopes?: boolean
}

export interface MsSignInInput {
  clientId: string
  tenant: string
  mode: MsMode
  serverId: string
  parts: Record<MsPart, boolean>
  /** Signing in again to this account */
  replaces?: string
}

export type MsSignInResult = { ok: true; account: MsAccountInfo } | { ok: false; error: string }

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
}

export interface MicrosoftApi {
  list(): Promise<MsAccountInfo[]>
  /** The client ID Hubbub comes with, if any ('' when you register your own) */
  builtInClientId(): Promise<string>
  /** Signs in in the browser (authorization code with PKCE) and keeps the account */
  signIn(input: MsSignInInput): Promise<MsSignInResult>
  cancelSignIn(): Promise<void>
  update(
    id: string,
    patch: Partial<Pick<MsAccountInfo, 'mode' | 'serverId' | 'parts' | 'color' | 'name'>>
  ): Promise<MsAccountInfo[]>
  /** Signs out and forgets the account */
  remove(id: string): Promise<MsAccountInfo[]>
  /** A request to Microsoft Graph as the account */
  graph<T = unknown>(id: string, req: GraphRequest): Promise<GraphResponse<T>>
  /** Sends a message as the account (put together here, as for a mail server), kept in Sent Items */
  sendMail(id: string, hostAccountId: string, mail: OutgoingMail): Promise<void>
  /** Saves a draft in Drafts, replacing the one before; its id */
  saveDraft(id: string, hostAccountId: string, mail: OutgoingMail, replaces?: string): Promise<string | null>
  /** The accounts changed in the main process (signed out, say) */
  onChanged(cb: (accounts: MsAccountInfo[]) => void): () => void
}

/** What to ask for: only what the parts turned on need */
export function msScopes(parts: Record<MsPart, boolean>): string[] {
  return [
    'offline_access',
    'openid',
    'profile',
    'User.Read',
    ...(parts.mail ? ['Mail.ReadWrite', 'Mail.Send'] : []),
    ...(parts.calendar ? ['Calendars.ReadWrite'] : []),
    ...(parts.contacts ? ['Contacts.ReadWrite'] : [])
  ]
}
