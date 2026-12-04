// Passwords guests need to join meetings, as Hubbub set them (see main/meeting-passwords.ts).

/** What's known about a kept password without it: shown masked until it's asked for */
export interface KeptPasswordInfo {
  token: string
  /** The organizer chose to give it in the invitation */
  invite: boolean
  /** When Hubbub set it (ms), or found it was set again elsewhere */
  at: number
  /** Set again elsewhere since: none is kept, and an invitation's may be the old one */
  elsewhere?: boolean
}

export interface MeetingPasswordsApi {
  /** Whether this computer can keep them (encrypted with the system's keychain) */
  available(): Promise<boolean>
  /** The conversations of an account with a kept password */
  list(accountId: string): Promise<KeptPasswordInfo[]>
  /** The password itself; null when none is kept or it can't be read any more */
  get(accountId: string, token: string): Promise<string | null>
  /** Keeps it, encrypted; false when this computer can't keep it safely */
  keep(accountId: string, token: string, password: string, invite: boolean): Promise<boolean>
  setInvite(accountId: string, token: string, invite: boolean): Promise<void>
  /** Forgets it; `elsewhere` remembers that it was set again elsewhere */
  forget(accountId: string, token: string, elsewhere?: boolean): Promise<void>
}
