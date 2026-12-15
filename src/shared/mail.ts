// Mail in Hubbub: what the window and the main process say to each other about mail read from Nextcloud
// Mail or straight from a mail server (IMAP, with SMTP to send). The same shapes serve both: the window
// doesn't need to know where a message came from, except to ask for it again.

export interface MailAddress {
  name?: string
  email: string
}

/** What a folder is for, as the server marks it (or as its name says) */
export type MailFolderRole = 'inbox' | 'sent' | 'drafts' | 'trash' | 'junk' | 'archive' | 'snoozed'

export interface MailFolder {
  /** Its id: Nextcloud Mail's mailbox id, or its full name on the mail server */
  id: string
  /** The mail account it belongs to */
  account: string
  /** Its full name on the server, such as "INBOX.Team" */
  path: string
  delimiter: string
  role?: MailFolderRole
  unread: number
  total?: number
  /** Whether it can hold messages (some folders only hold folders) */
  selectable: boolean
  /** Someone else's folder shared with you, or a public one: not yours to rename, and never your Inbox or Sent */
  shared?: boolean
}

/** An address you send from, with its signature */
export interface MailIdentity {
  /** "account" for the account's own address, or the alias's id */
  id: string
  name: string
  email: string
  /** HTML, or plain text when `signatureText` */
  signature?: string
  signatureText?: boolean
  replyTo?: string
  /** Nextcloud Mail's alias id, to send from it */
  aliasId?: number
  /** Nextcloud Mail's S/MIME certificate for this address (kept on the server) */
  ncSmimeCertificateId?: number
}

/**
 * Mail accounts added in Hubbub besides each server's own (Gmail, iCloud, any mail server): each is kept
 * like a server's own mail server (IMAP and SMTP, its password in the keychain) under an id of its own,
 * "added-" and 12 hex digits, which is also its mail account's id in Mail.
 */
export const ADDED_MAIL = 'added-'
export const isAddedMail = (id: string | undefined): boolean =>
  typeof id === 'string' && /^added-[0-9a-f]{12}$/.test(id)

export interface MailAccountInfo {
  id: string
  email: string
  name: string
  identities: MailIdentity[]
}

/** A message as the list shows it */
export interface MailSummary {
  /** Its id in its folder: Nextcloud Mail's message id, or the mail server's UID */
  id: string
  /** The folder's id */
  folder: string
  account: string
  /** The Message-ID header, with its <> */
  messageId?: string
  inReplyTo?: string
  references?: string[]
  /** Nextcloud Mail's conversation (the first message's Message-ID) */
  threadRoot?: string
  subject: string
  from: MailAddress[]
  to: MailAddress[]
  cc: MailAddress[]
  /** ms */
  date: number
  seen: boolean
  flagged: boolean
  answered: boolean
  forwarded: boolean
  draft: boolean
  hasAttachments: boolean
  /** The first words of the text */
  preview?: string
  /** Labels (IMAP keywords) */
  labels: string[]
  /** A read receipt was answered (sent or declined) */
  mdnSent?: boolean
  /** Marked as important (Nextcloud Mail) */
  important?: boolean
  /** Encrypted (OpenPGP or S/MIME): no preview */
  encrypted?: boolean
  /** Has a calendar invitation (or another calendar file) in it */
  invitation?: boolean
  /** Moved here offline, not yet on the server: where it still is there (its folder and id) */
  movedFrom?: { folder: string; id: string }
}

/** A label as a mail account has it, for managing labels */
export interface MailLabelInfo {
  /** The keyword on the server (Nextcloud Mail's tag, Outlook's category name) */
  keyword: string
  /** As shown, when not its keyword (Nextcloud Mail's tags) */
  name?: string
  /** #rrggbb, where the server (or this computer) keeps one */
  color?: string
  /** Messages with it, where that's cheap to know */
  count?: number
}

/** A mail account's labels */
export interface MailLabelSet {
  labels: MailLabelInfo[]
  /**
   * Where colours are kept: on the server, on this computer (a mail server that can't keep them), or
   * nowhere they can be changed (a Microsoft account signed in before Hubbub asked to)
   */
  colors: 'server' | 'local' | 'none'
  /** Counts given for every label */
  counted: boolean
}

/** How full a mailbox is, in bytes */
export interface MailQuota {
  used: number
  limit: number
}

/** How far renaming or taking away a label is */
export interface MailLabelProgress {
  job: string
  done: number
  total: number
}

/** A tag of Nextcloud Mail */
export interface NcMailTag {
  id: number
  imapLabel: string
  displayName: string
  color?: string
}

export interface MailAttachment {
  /** Its id in the message read (see MailBody.key) */
  id: string
  name: string
  type: string
  size: number
  /** A picture shown in the text */
  inline: boolean
  /** Read offline, and not kept on this computer: it opens when you're back online */
  notKept?: boolean
}

/** The headers Hubbub looks at when showing a message */
export interface MailHeaders {
  listUnsubscribe?: string
  listUnsubscribePost?: string
  listPost?: string
  listId?: string
  dispositionNotificationTo?: string
  authenticationResults: string[]
  returnPath?: string
  /** The Sender header's address, when someone sent it for the one it's from */
  sender?: string
  /** Delivered-To and X-Original-To: who the server delivered it to */
  deliveredTo: string[]
}

/** A message read: its text, sanitized, and its attachments */
export interface MailBody {
  /** Where the attachments are kept while the message is open, for MailApi.attachment */
  key: string
  /** Sanitized HTML (plain-text mails as HTML too); remote content is left out unless asked for */
  html: string
  /** The text, for quoting and searching */
  text: string
  /** Whether it was written as plain text */
  plain: boolean
  attachments: MailAttachment[]
  replyTo: MailAddress[]
  bcc: MailAddress[]
  headers: MailHeaders
  /** How many pictures and styles from the internet were left out (0 when they were loaded) */
  remoteContent: number
  /** Calendar invitations in it (text/calendar) */
  calendar: { method: string; ics: string }[]
  /** Whether it was signed or encrypted, and what came of checking and opening it */
  security?: MailSecurity
  /** A public OpenPGP key the sender offers (Autocrypt), not kept yet */
  autocrypt?: { email: string; fingerprint: string }
}

// Signed and encrypted mail (OpenPGP and S/MIME)

export type MailProtocol = 'pgp' | 'smime'

export type SignatureStatus =
  /** Checks out, and the signer is trusted or known to you */
  | 'valid'
  /** Checks out, but nothing vouches for who the signer is */
  | 'untrusted'
  /** Checks out, but the signer's address isn't the sender's */
  | 'mismatch'
  /** Checks out, but the key or certificate isn't valid now */
  | 'expired'
  /** Doesn't check out: changed on the way, or a broken signature */
  | 'invalid'
  /** Can't be checked: the signer's key isn't among yours */
  | 'unknown-key'

export interface SignatureInfo {
  protocol: MailProtocol
  status: SignatureStatus
  message: string
  signer?: { name: string; email: string; fingerprint: string; emails: string[] }
  /** The signer's certificate (S/MIME), to keep it */
  signerData?: string
}

export interface EncryptionInfo {
  protocol: MailProtocol
  status: 'decrypted' | 'no-key' | 'failed' | 'locked'
  message: string
  /** 'locked': your keys that could open it, once their passphrase is given */
  lockedKeys?: { id: string; label: string }[]
  /** Opened by Nextcloud Mail on the server (its certificates) */
  byServer?: boolean
  /** S/MIME: false when nothing (no valid signature by the sender) proves it came unchanged */
  authenticated?: boolean
}

export interface MailSecurity {
  signature?: SignatureInfo
  encryption?: EncryptionInfo
}

/** What to do to a message being sent */
export interface SecurityRequest {
  protocol: MailProtocol
  sign: boolean
  encrypt: boolean
}

/** A key or certificate kept in Hubbub, as Settings shows it */
export interface MailKeyView {
  id: string
  kind: MailProtocol
  /** Yours: with its private part */
  hasPrivate: boolean
  name: string
  emails: string[]
  fingerprint: string
  /** ms */
  notBefore: number | null
  notAfter: number | null
  canSign: boolean
  canEncrypt: boolean
  status: 'valid' | 'expired' | 'not-yet-valid'
  /** Kept from a message (a signer's certificate, an Autocrypt key) rather than imported */
  fromMessage: boolean
  /** Its private part is kept protected by its passphrase, asked for when used */
  protected?: boolean
  /** …and the passphrase was given since Hubbub started */
  unlocked?: boolean
  /** Found by a lookup (WKD or a key server) */
  found?: boolean
  issuer?: string
  algorithm?: string
  /** What it can't be used for here */
  limitations: string[]
}

export interface KeyImportResult {
  imported: { kind: MailProtocol; name: string; emails: string[]; fingerprint: string; hasPrivate: boolean }[]
  errors: string[]
  /** A file is protected: ask for its password and try again */
  needsPassword: boolean
}

/** Keys found for an address (public parts only), with where they came from */
export interface KeyLookupResult {
  found: {
    source: string
    fingerprint: string
    name: string
    emails: string[]
    armored: string
    /** ms */
    created: number | null
    expires: number | null
  }[]
  /** Places that couldn't be asked */
  errors: string[]
}

/** What a message being written can use: your keys for the sender, and keys for each recipient */
export interface SecurityStatus {
  sign: Record<MailProtocol, boolean>
  /** Drafts can be kept encrypted to your own key */
  drafts: Record<MailProtocol, boolean>
  recipients: { email: string; pgp: boolean; smime: boolean }[]
}

export interface MailKeysApi {
  list(): Promise<MailKeyView[]>
  /**
   * Reads keys and certificates from files (any mix); your own must be for one of `mine`. With
   * `keepPassphrase`, a private key stays protected by the password given, asked for when it's used.
   */
  import(
    files: { name: string; data: Uint8Array }[],
    password: string | undefined,
    mine: string[],
    keepPassphrase?: boolean
  ): Promise<KeyImportResult>
  /** Gives a protected key's passphrase, until Hubbub quits */
  unlock(id: string, passphrase: string): Promise<void>
  forgetPassphrases(): Promise<void>
  /** Protects a private key with a passphrase (keep), or keeps it unlocked under the keychain again */
  setProtection(id: string, passphrase: string, keep: boolean): Promise<void>
  /** Looks for someone's public OpenPGP key: WKD at their domain, and key servers */
  lookup(email: string, servers: string[]): Promise<KeyLookupResult>
  /** Keeps a key found by lookup, for that address */
  keepFound(armored: string, email: string): Promise<void>
  /**
   * Puts an S/MIME certificate (with its private key) in Nextcloud Mail on the server: one of yours here
   * (`keyId`), or from files; the certificates made there
   */
  uploadToNextcloud(
    accountId: string,
    from: { keyId: string } | { files: { name: string; data: Uint8Array }[]; password?: string }
  ): Promise<{ uploaded: { id: number; email: string }[]; errors: string[]; needsPassword: boolean }>
  remove(id: string): Promise<void>
  /** Saves the public key or certificate in Downloads; where */
  exportPublic(id: string): Promise<string>
  status(from: string, recipients: string[]): Promise<SecurityStatus>
  /** Keeps a signer's certificate from a signed message, for these addresses only */
  keepSigner(signerData: string, email: string): Promise<void>
  /** Keeps the OpenPGP key a message offers (Autocrypt) */
  keepAutocrypt(accountId: string, source: MailSource): Promise<void>
}

/** Where a message is, to read it again */
export type MailSource =
  /** `account`: an added mail account's, when it's one (see ADDED_MAIL); else the server's mail server */
  | { kind: 'imap'; folder: string; uid: number; account?: string }
  | { kind: 'nextcloud'; id: number }
  /** A Microsoft account's message (Graph): the account and the message's id */
  | { kind: 'graph'; ms: string; id: string }

/** What the search box asks for */
export interface MailQuery {
  /** Words to find in the sender, recipients and subject */
  text: string[]
  from?: string
  to?: string
  cc?: string
  subject?: string
  body?: string
  unread?: boolean
  starred?: boolean
  answered?: boolean
  hasAttachment?: boolean
  /** Sent to you (to:me): one of `toAny` once your addresses are known */
  toMe?: boolean
  /** In To or Cc: any of these addresses (yours, for to:me) */
  toAny?: string[]
  /** With a calendar invitation in it (is:invitation) */
  invitation?: boolean
  label?: string
  /** ms: before the start of this day */
  before?: number
  /** ms: from the start of this day */
  after?: number
}

export type OutgoingAttachment =
  /** From this computer */
  | { kind: 'file'; name: string; type: string; data: Uint8Array }
  /** From the user's Nextcloud files (`accountId`: the server's, when sent from an added mail account) */
  | { kind: 'nextcloud'; name: string; type: string; path: string; size?: number; accountId?: string }
  /** From a message read (forwarding, or a draft opened again) */
  | { kind: 'cached'; name: string; type: string; key: string; id: string; size?: number }
  /** A whole message, as .eml (forward as attachment) */
  | { kind: 'message'; name: string; source: MailSource; accountId?: string }

export interface OutgoingMail {
  from: MailAddress
  replyTo?: string
  to: MailAddress[]
  cc: MailAddress[]
  bcc: MailAddress[]
  subject: string
  /** The text as HTML; none for plain-text mail */
  html?: string
  text: string
  inReplyTo?: string
  references?: string[]
  /**
   * Its Message-ID, with its <>: chosen once when it's sent, so that trying again sends the same message
   * (mail servers and apps know a second copy by it) and it can be looked for in Sent
   */
  messageId?: string
  attachments: OutgoingAttachment[]
  /** Ask for a read receipt (Disposition-Notification-To) */
  receipt?: boolean
  /** Sign and/or encrypt it */
  security?: SecurityRequest
}

/** A message waiting to be sent later (mail server accounts; Nextcloud Mail keeps its own) */
export interface ScheduledMail {
  id: string
  accountId: string
  sendAt: number
  subject: string
  to: MailAddress[]
  /** Why it couldn't be sent: it waits for the user (send now, or take back) */
  error?: string
  /** Why it hasn't been sent yet, while Hubbub keeps trying by itself; `retryAt` (ms) is the next try */
  waiting?: string
  retryAt?: number
}

/** Outgoing mail (SMTP) for a mail server account */
export interface SmtpSettings {
  host: string
  port: number
  /** tls: encrypted from the start (465), starttls: upgraded (587), none: unencrypted */
  security: 'tls' | 'starttls' | 'none'
  /** Empty: the same user name as for reading mail */
  username: string
  /** Its own password, rather than the one for reading mail */
  ownPassword: boolean
}

/** Settings found for an address */
export interface MailDiscovery {
  imap?: { host: string; port: number; security: 'tls' | 'starttls' | 'none'; username: string }
  smtp?: { host: string; port: number; security: 'tls' | 'starttls' | 'none'; username: string }
  /** Where they were found */
  via: string
}

/** A signature's picture from the web: kept inside as a data: URL, or why it couldn't be */
export type SignaturePicture =
  { src: string; error?: undefined } | { src?: undefined; error: 'address' | 'type' | 'size' | 'failed' }

export interface MailApi {
  /** The account's mail server's folders, with unread counts */
  folders(accountId: string): Promise<MailFolder[]>
  /**
   * Messages in a folder, the newest first: from `offset`, or below the UID `before`. `next` is the UID
   * to go on below, when there are more.
   */
  list(
    accountId: string,
    folder: string,
    opts: {
      offset: number
      before?: number
      after?: number
      oldest?: boolean
      limit: number
      query?: MailQuery
    }
  ): Promise<{ messages: MailSummary[]; total: number; next?: number }>
  /** The messages of the conversation a message is in, oldest first (its folder, the inbox and Sent) */
  thread(accountId: string, folder: string, uid: number): Promise<MailSummary[]>
  /**
   * Reads a message, sanitized; remote content only when asked. `smimeOnServer`: S/MIME mail of a Nextcloud
   * Mail account is opened by Nextcloud Mail with the certificates kept there
   */
  body(
    accountId: string,
    source: MailSource,
    opts: { remote: boolean; smimeOnServer?: boolean }
  ): Promise<MailBody>
  /** The message as it came, as text */
  source(accountId: string, source: MailSource): Promise<string>
  /** Saves the message as an .eml file in Downloads; where */
  saveEml(accountId: string, source: MailSource, name: string): Promise<string>
  /** An attachment of a message read: its bytes, or saved to Downloads (resolves with the path) */
  attachment(key: string, id: string, to: 'data'): Promise<Uint8Array>
  attachment(key: string, id: string, to: 'downloads'): Promise<string>
  /** Opens an attachment with the app the system has for it (from a temporary copy) */
  /** Opens it in the app given (one the system lists for its kind) or else the default app; the app's name */
  openAttachment(key: string, id: string, appId?: string): Promise<string | null>
  /**
   * Keeps a message's small attachments (up to 2 MB) on this computer, with its text kept to read offline
   * (`bodyKey`, by the key they're kept under while open); the ids kept
   */
  keepFiles(accountId: string, bodyKey: string, key: string, ids: string[], date?: number): Promise<string[]>
  /** A kept message's attachments kept on this computer, opened again: their key, and which ones */
  restoreFiles(accountId: string, bodyKey: string, ids: string[]): Promise<{ key: string; kept: string[] }>
  /**
   * Puts a message in the Outbox of a mail server account: put together, signed and encrypted now, and
   * kept on this computer until it's sent. Its size.
   */
  outboxKeep(accountId: string, id: string, mail: OutgoingMail): Promise<number>
  /** Sends a message from the Outbox (it leaves it once sent) */
  outboxSend(accountId: string, id: string): Promise<void>
  /** A message in the Outbox as it will arrive (your copy, opened with your key when encrypted) */
  outboxOpen(accountId: string, id: string): Promise<MailBody>
  outboxDrop(accountId: string, id: string): Promise<void>
  setFlags(
    accountId: string,
    folder: string,
    uids: number[],
    change: { add?: string[]; remove?: string[] }
  ): Promise<void>
  /** Moves messages; their UIDs in the other folder, when the server says */
  move(accountId: string, folder: string, uids: number[], to: string): Promise<Record<number, number>>
  copy(accountId: string, folder: string, uids: number[], to: string): Promise<void>
  /** Deletes for good */
  remove(accountId: string, folder: string, uids: number[]): Promise<void>
  /** The UIDs of messages with these Message-IDs in a folder */
  find(accountId: string, folder: string, messageIds: string[]): Promise<number[]>
  createFolder(accountId: string, path: string): Promise<void>
  renameFolder(accountId: string, path: string, to: string): Promise<void>
  deleteFolder(accountId: string, path: string): Promise<void>
  markAllRead(accountId: string, folder: string): Promise<void>
  emptyFolder(accountId: string, folder: string): Promise<void>
  /** Sends by SMTP and keeps a copy in Sent; the Message-ID */
  send(accountId: string, mail: OutgoingMail): Promise<string>
  /** Saves a draft in Drafts, replacing the one saved before; where it is now */
  saveDraft(
    accountId: string,
    mail: OutgoingMail,
    replaces?: { folder: string; uid: number }
  ): Promise<{ folder: string; uid: number } | null>
  /** Sends later (while Hubbub runs) */
  schedule(accountId: string, mail: OutgoingMail, sendAt: number): Promise<void>
  scheduled(accountId: string): Promise<ScheduledMail[]>
  /** Sends a scheduled message now, or (`cancel`) takes it back as an outgoing mail to edit */
  scheduledAction(id: string, action: 'send' | 'cancel'): Promise<OutgoingMail | null>
  /** Moves messages to Snoozed until a time, when they come back to the folder unread */
  snooze(accountId: string, folder: string, uids: number[], until: number): Promise<void>
  /** Brings snoozed messages back now */
  unsnooze(accountId: string, uids: number[]): Promise<void>
  /** When each snoozed message (by UID in Snoozed) comes back */
  snoozed(accountId: string): Promise<Record<number, number>>
  /** Sends a read receipt for a message (mail server accounts) */
  sendReceipt(accountId: string, source: MailSource, from: MailAddress): Promise<void>
  /** One-click unsubscribe (RFC 8058): posts to the list's address */
  unsubscribe(url: string): Promise<void>
  /** A picture from the web for a signature, fetched to be kept inside it (a data: URL), or why it wasn't */
  signaturePicture(url: string): Promise<SignaturePicture>
  /** Uploads a file to Nextcloud Mail for a message to send; its id */
  ncUpload(
    accountId: string,
    file: { name: string; type: string; data?: Uint8Array; key?: string; id?: string }
  ): Promise<number>
  /** Saves an attachment into the user's Nextcloud files (a folder); the file's path */
  saveToNextcloud(accountId: string, key: string, id: string, folder: string): Promise<string>
  /** Finds the mail server settings for an address */
  discover(email: string): Promise<MailDiscovery | null>
  /**
   * Testing only (a development build with HUBBUB_MAIL_PRESET_SERVER): the local server to use instead of
   * Google's, iCloud's and Yahoo's; null otherwise
   */
  presetServer(): Promise<Pick<MailDiscovery, 'imap' | 'smtp'> | null>
  /**
   * Forgets an added mail account: its settings and passwords, what's kept of it on this computer (its
   * Outbox), and its messages to send later and snoozed. Its mail stays on its server.
   */
  forgetAdded(accountId: string): Promise<void>
  /** Tries sending settings (without sending anything) */
  testSmtp(
    accountId: string,
    smtp: SmtpSettings,
    password?: string,
    /** The mail server's user name in the form, for sending without one of its own */
    mailUsername?: string
  ): Promise<{ ok: boolean; error?: string }>
  /** Something changed that the window should read again (a scheduled message went, a snooze ended) */
  onChanged(cb: (accountId: string) => void): () => void
  /** The largest message the server for sending takes (SMTP SIZE), when it says */
  smtpSize(accountId: string): Promise<number | null>
  /** How far a message being sent is: bytes handed to the server for sending, of all */
  onSendProgress(cb: (p: { sent: number; total: number }) => void): () => void
  /** Labels on the mail server: those on messages (with counts), and their colours where it keeps them */
  labels(
    accountId: string
  ): Promise<{ labels: { keyword: string; count: number }[]; colors: Record<string, string> | null }>
  /** Changes label colours kept on the mail server; false when it can't keep them */
  setLabelColors(
    accountId: string,
    change: { set?: Record<string, string>; remove?: string[] }
  ): Promise<boolean>
  /** How many messages have a label, in all folders */
  labelCount(accountId: string, keyword: string): Promise<number>
  /** Gives every message with a label another one instead, or (null) takes it away; how many changed */
  relabel(accountId: string, from: string, to: string | null, job: string): Promise<number>
  /** Marks every unread message with a label read; how many */
  labelRead(accountId: string, keyword: string): Promise<number>
  /** How renaming or taking away a label goes */
  onLabelProgress(cb: (p: MailLabelProgress) => void): () => void
  /** How full the mailbox is, when the server says */
  quota(accountId: string): Promise<MailQuota | null>
  /** Nextcloud Mail's tags, read from its page (its API has no list) */
  ncTags(accountId: string): Promise<NcMailTag[] | null>
}
