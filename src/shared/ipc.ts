// Contract between the renderer and the main process.
// Credentials never leave the main process: the renderer asks main to perform
// requests on behalf of an account, identified by its id.

import type { MailAddress, MailApi, MailBody, MailKeysApi, SmtpSettings } from './mail'
import type { MicrosoftApi } from './microsoft'
import type { MeetingPasswordsApi } from './meeting-passwords'

export interface AccountInfo {
  id: string
  serverUrl: string
  loginName: string
  userId: string
  displayName: string
  /** Short label shown in the server rail, e.g. "Work" */
  label: string
  /** Accent color for the server icon */
  color: string
  /** Whether the server had Talk when you signed in (until it's connected and says what it has now) */
  talk?: boolean
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export type QueryValue = string | number | boolean | undefined | null | Array<string | number>

export interface OcsRequest {
  accountId: string
  method: HttpMethod
  /** Path relative to the server root, e.g. /ocs/v2.php/apps/spreed/api/v4/room */
  path: string
  query?: Record<string, QueryValue>
  body?: Record<string, unknown>
  timeoutMs?: number
  /** Pass to allow cancelling a long-running request via abortRequest */
  requestId?: string
  /** ETag of the last response: the server answers 304 when nothing changed */
  ifNoneMatch?: string
  /** ETag of the version changed: the server answers 412 when it changed elsewhere meanwhile */
  ifMatch?: string
}

export interface OcsResponse<T = unknown> {
  ok: boolean
  status: number
  data: T | null
  headers: Record<string, string>
  error?: string
}

export interface LoginFlowStart {
  flowId: string
  loginUrl: string
}

export type LoginResult = { ok: true; account: AccountInfo } | { ok: false; error: string }

/** The Sieve scripts on a mail server, and the text of the active one */
export interface SieveScripts {
  scripts: { name: string; active: boolean }[]
  active: string | null
  script: string
  /** The Sieve extensions the server supports (fileinto, vacation, regex, …) */
  extensions: string[]
  /** Where the filter server was found: host:port */
  where: string
}

/** Someone who sent you mail: their address, name, how many mails and the newest (ms) */
export interface MailSender {
  address: string
  name?: string
  count: number
  last: number
}

/** Where in the window a page of the server shows, in the app's pixels */
/** The window a page of the server is shown in: the main one, or the popped-out call's */
export type EmbedWindow = 'main' | 'call'

/** The colors a page of the server is shown in, whatever the user chose on the server (none: as chosen) */
export type EmbedTheme = 'light' | 'dark'

export interface EmbedBounds {
  x: number
  y: number
  width: number
  height: number
}

/** A change to the user's files (Files in Hubbub) */
export type FileChange =
  | { kind: 'mkdir'; path: string }
  | { kind: 'move' | 'copy'; path: string; to: string }
  | { kind: 'delete'; path: string }
  | { kind: 'favorite'; path: string; on: boolean }

export interface UploadRequest {
  accountId: string
  /** Path inside the user's files, e.g. /Talk/image.png */
  remotePath: string
  /** What to upload; or (`copy`) the copy of a file kept for a chat message written offline */
  data?: ArrayBuffer
  copy?: OutboxCopy
  contentType?: string
  /** Given to follow the upload (onUploadProgress) and to cancel it */
  uploadId?: string
}

/** A copy of a file kept on this computer for a chat message written offline: its folder and name */
export interface OutboxCopy {
  id: string
  name: string
}

/** How far an upload is: bytes sent of all */
export interface UploadProgress {
  id: string
  sent: number
  total: number
}

/** A download to the Downloads folder, as the downloads list shows it */
export interface DownloadItem {
  id: string
  /** The name it's saved under */
  name: string
  /** Where it's saved, once known */
  path?: string
  accountId: string
  /** Its path in the user's Nextcloud files, to download it again */
  remotePath: string
  /** Bytes in all; null while unknown */
  size: number | null
  received: number
  state: 'progress' | 'done' | 'failed' | 'cancelled'
  error?: string
  startedAt: number
  finishedAt?: number
  /** Finished, but no longer where it was saved (moved or deleted) */
  missing?: boolean
}

/** An app on this computer that opens a kind of file, as the system lists it (main/open-with.ts) */
export interface OpenApp {
  /** What the app is chosen by (its path on macOS): only ever one from the system's list */
  id: string
  name: string
  /** The app the system opens the kind in */
  isDefault?: boolean
  /** Its icon, as a data: URL */
  icon?: string
}

/** A file of Files opened in this computer's own app, from a copy Hubbub watches (main/files-outside.ts) */
export interface OutsideCopy {
  id: string
  accountId: string
  /** Its path in the user's files (where saving puts it) */
  remotePath: string
  name: string
  /** Changed in that app, and not saved to Nextcloud yet */
  edited: boolean
  openedAt: number
  changedAt?: number
}

/** A file read whole for the file viewer, or only its size when it's larger than the viewer asked for */
export type FilePreviewRead = { data: Uint8Array } | { tooBig: true; size: number }

/** A mail file (.eml) as the file viewer shows it: who it's from and to, and the message as Mail reads it */
export interface MailFilePreview {
  subject: string
  from: MailAddress[]
  to: MailAddress[]
  cc: MailAddress[]
  /** ms */
  date?: number
  body: MailBody
}

/** How saving a copy's changes to Nextcloud went: done, someone changed the file meanwhile, or it's gone */
export interface OutsideSave {
  status: 'saved' | 'conflict' | 'gone'
  /** The copy's name, when saved as a copy next to the file */
  savedAs?: string
}

export interface UploadResult {
  ok: boolean
  status: number
  /** Stopped with cancelUpload */
  cancelled?: boolean
  path: string
  /** The uploaded file's id (from the server's OC-FileId), when it said */
  fileId?: string
  error?: string
}

/** What's new in one version an update brings, as plain text */
/** A place found by its address with OpenStreetMap's search (Nominatim) */
export interface FoundPlace {
  /** Its name, or its street and number */
  title: string
  /** The rest of its address: postcode, town, country */
  detail: string
  /** The whole address, as it goes into an event's place */
  address: string
  lat: number
  lon: number
}

export interface UpdateNote {
  version: string
  text: string
  /** Cut short (or left out, past the total that's shown): the rest is on the release's page */
  more?: boolean
}

/**
 * The update offered: the version it takes you to, from the one running, and the notes of each version
 * in between and of that one, newest first
 */
export interface UpdateOffer {
  version: string
  from: string
  notes: UpdateNote[]
}

export type UpdateStatus =
  | { state: 'idle' }
  | { state: 'checking' }
  /** downloadUrl is set when the update must be downloaded by hand; note says why */
  | ({ state: 'available'; downloadUrl?: string; note?: string } & UpdateOffer)
  | { state: 'not-available' }
  | ({ state: 'downloading'; percent: number } & UpdateOffer)
  | ({ state: 'downloaded'; note?: string } & UpdateOffer)
  | { state: 'error'; message: string }
  | { state: 'unsupported'; reason: string }

/** What the menu bar icon (the tray on Windows and Linux) shows, as the window last told it */
export interface MenuBarState {
  /** Next to the icon on macOS: "12 min", "Now", "13:00"; empty for the icon alone */
  title: string
  next: {
    accountId: string
    eventId: string
    /** "Next up · in 12 min" */
    when: string
    title: string
    /** "10:00–11:00 · 2 new in the chat" */
    sub: string
    joinable: boolean
  } | null
  /** The rest of today */
  later: { accountId: string; eventId: string; time: string; title: string }[]
  /** Conversations with unread messages, and the server to open */
  chat: { unread: number; accountId: string } | null
  /** Unread in the inbox, when Mail is on */
  mail: { unread: number; accountId: string } | null
  /** Your status on the server shown */
  status: { accountId: string; status: string; label: string } | null
}

export type MenuBarAction =
  | { kind: 'join' | 'hub'; accountId: string; eventId: string }
  | { kind: 'chat' | 'mail'; accountId: string }
  | { kind: 'status'; accountId: string; status: string }

export type MenuCommand =
  | { type: 'open-settings' }
  | { type: 'add-server' }
  | { type: 'find-channel' }
  | { type: 'switch-server'; index: number }
  | { type: 'navigate'; direction: 'prev' | 'next'; unreadOnly: boolean }
  | { type: 'focus-search' }
  | { type: 'new-conversation' }
  | { type: 'toggle-sidebar' }
  | { type: 'keyboard-shortcuts' }

/** A screen or window that can be shared in a call */
export interface ScreenSource {
  id: string
  name: string
  kind: 'screen' | 'window'
  /** data: URL */
  thumbnail: string
  icon?: string
}

/** Settings that live in the main process because they matter before or without the window. */
export interface NotifyOptions {
  title: string
  body?: string
  silent?: boolean
  /** A newer notification with the same tag replaces the older one */
  tag?: string
  /**
   * What it is ("Event reminder", "New mail", …): the subtitle on macOS, before the title elsewhere
   * (see withKind in main/notify.ts)
   */
  kind?: string
  /** Buttons (where the system shows them: macOS, Windows, Linux with a server that can); see onAction */
  actions?: string[]
}

export type NotifyResult = { shown: true } | { shown: false; reason: string }

export interface DesktopSettings {
  /** Keep running in the tray/menu bar when the window is closed (Windows and Linux) */
  runInBackground: boolean
  /** Start Hubbub when you log in to your computer */
  openAtLogin: boolean
  spellcheck: boolean
  /** The window's language, for menus, the tray and dialogs (Settings → Appearance → Language) */
  language?: 'en' | 'sv'
}

/** A server certificate the system does not trust (self-signed or from an internal CA). */
export interface CertificateInfo {
  host: string
  /** Chromium's verification error, e.g. net::ERR_CERT_AUTHORITY_INVALID */
  error: string
  subject: string
  issuer: string
  validFrom: number
  validUntil: number
  /** "sha256/<base64>" as reported by Chromium */
  fingerprint: string
}

export interface TrustedCertificate {
  host: string
  fingerprint: string
  subject: string
  trustedAt: number
}

/** A mail server to read meeting invitations from */
export interface ImapSettings {
  host: string
  port: number
  /** tls: encrypted from the start (993), starttls: upgraded (143), none: unencrypted */
  security: 'tls' | 'starttls' | 'none'
  username: string
  /** The folders to look in; INBOX unless more are chosen */
  folders: string[]
  /** Your address and name, to send from (Mail) */
  email?: string
  name?: string
  /** Sending mail (Mail); none when only reading */
  smtp?: SmtpSettings
  /** Keep a copy of sent mail in Sent (off for servers that do it themselves) */
  saveSent?: boolean
}

/** The most folders looked through for invitations */
export const MAX_INVITATION_FOLDERS = 20

export interface ImapConfig extends ImapSettings {
  hasPassword: boolean
  /** A password of its own is saved for sending */
  hasSmtpPassword?: boolean
}

/**
 * Whether a saved mail password may be used with these settings: only with the server, port, security and
 * user it was given for, so a changed address never gets it (and never unencrypted when it wasn't)
 */
export function sameImapServer(a: ImapSettings, b: ImapSettings): boolean {
  return (
    a.host.trim().toLowerCase() === b.host.trim().toLowerCase() &&
    Number(a.port) === Number(b.port) &&
    a.security === b.security &&
    a.username.trim() === b.username.trim()
  )
}

export interface ImapTestResult {
  ok: boolean
  error?: string
  /** The server's folders, when signing in worked */
  folders?: string[]
  /** What separates a folder from its subfolders in their names, such as "/" or "." */
  delimiter?: string
}

/** A message with calendar parts; id is "uidvalidity:uid", stable for the folder */
export interface ImapInvitation {
  id: string
  /** The folder it's in */
  folder: string
  subject?: string
  /** ms */
  date?: number
  /** Who it was sent to (To and Cc) */
  to?: string[]
  /** Who it's from (From), and who sent it for them (Sender), lowercase */
  from?: string[]
  sender?: string
  /** What the receiving server says of the sender (Authentication-Results), the topmost first */
  auth?: string[]
  parts: { method: string; ics: string }[]
}

/** A calendar from elsewhere that Hubbub reads itself, shown in one server's calendar */
export type CalendarSourceKind = 'link' | 'icloud' | 'caldav'

/** Copying a source's events into a Nextcloud calendar as busy time, without details */
export interface BusyBlocking {
  /** The Nextcloud calendar the busy time goes into */
  calendarHref: string
  /** The title the copies get, e.g. "Busy" */
  title: string
  /** Whether all-day events block whole days too */
  allDay: boolean
}

/** A source as the window sees it: the secret link and the password stay in main */
export interface CalendarSourceConfig {
  id: string
  /** The Hubbub server whose calendar shows it */
  accountId: string
  kind: CalendarSourceKind
  name: string
  /** A link's color (a CalDAV account's calendars have their own) */
  color: string
  /** Where it comes from, for showing: a link's host, or the CalDAV server */
  where: string
  username?: string
  busy: BusyBlocking | null
}

/** Adding or changing a source; for a change, url and password left out keep the stored ones */
export interface CalendarSourceInput {
  id?: string
  accountId: string
  kind: CalendarSourceKind
  name: string
  color: string
  /** A link: the calendar's address; CalDAV: the server */
  url?: string
  username?: string
  password?: string
  busy: BusyBlocking | null
  /**
   * The user said to go on with an address that isn't encrypted (http, not https); without it such an
   * address is refused
   */
  allowUnencrypted?: boolean
}

/** Whether an address as typed (a calendar link, a CalDAV server) isn't encrypted: http, not https */
export const isUnencryptedAddress = (typed: string | undefined): boolean => /^\s*http:\/\//i.test(typed ?? '')

export type CalendarSourceTest =
  | { ok: true; kind: 'link'; text: string }
  | { ok: true; kind: 'caldav'; calendarsXml: string }
  | { ok: false; error: string }

/** What's kept on this computer for working offline, per kind: how many entries and their bytes */
export type OfflineUsage = Record<string, { count: number; bytes: number }>

/**
 * How well the secrets Hubbub keeps are protected on this computer:
 * - 'keychain': encrypted with a key the system keeps (macOS Keychain, Windows DPAPI, GNOME Keyring, KWallet);
 * - 'weak': Linux without a keyring: Chromium then "encrypts" with a key that is the same everywhere
 *   (its basic_text backend), which hides a secret from a glance and from nothing else;
 * - 'none': no encryption at all: secrets are stored readable.
 */
export type SecretProtection = 'keychain' | 'weak' | 'none'

/** Why the window is told the computer is back: it woke from sleep, or its screen was unlocked */
export type SystemResumeReason = 'resume' | 'unlock'

/** What a diagnostics export says besides the basics */
export interface DiagnosticsOptions {
  /** With the servers' addresses and the names signed in with; without, they're taken out of the log too */
  includeAddresses: boolean
  /** The parts of Hubbub (Settings → Features) and whether each is on */
  features: Record<string, boolean>
}

export interface HubbubApi {
  platform: NodeJS.Platform
  /**
   * What's kept on this computer to work without a connection, per server and kind ("bucket"): mail,
   * calendars, tasks and notes as last read, and the changes waiting to be sent
   */
  offline: {
    get<T = unknown>(accountId: string, bucket: string, key: string): Promise<T | null>
    /** false when it's too large to keep; `date` is what it's from (a mail's date), for pruning */
    put(accountId: string, bucket: string, key: string, value: unknown, date?: number): Promise<boolean>
    keys(accountId: string, bucket: string): Promise<string[]>
    remove(accountId: string, bucket: string, key: string): Promise<void>
    /** Drops entries from before `before` (ms) not read since (`strict`: read or not); how many */
    prune(accountId: string, bucket: string, before: number, strict?: boolean): Promise<number>
    usage(accountId: string): Promise<OfflineUsage>
    /** How many bytes the mail kinds may take per server ("mail-body", "mail-file", "mail-list") */
    limits(limits: Record<string, number>): Promise<void>
    /** Everything of these kinds kept for a server, gone */
    clearKinds(accountId: string, buckets: string[]): Promise<void>
    /** Which entries have these words in a text field (as "body.text"): the words each has, by key */
    find(
      accountId: string,
      bucket: string,
      keys: string[],
      words: string[],
      field: string
    ): Promise<Record<string, string[]>>
  }
  accounts: {
    list(): Promise<AccountInfo[]>
    startLogin(serverUrl: string): Promise<LoginFlowStart>
    completeLogin(flowId: string, label: string): Promise<LoginResult>
    cancelLogin(flowId: string): Promise<void>
    addWithAppPassword(
      serverUrl: string,
      loginName: string,
      appPassword: string,
      label: string
    ): Promise<LoginResult>
    update(id: string, patch: Partial<Pick<AccountInfo, 'label' | 'color'>>): Promise<AccountInfo[]>
    reorder(ids: string[]): Promise<AccountInfo[]>
    remove(id: string): Promise<AccountInfo[]>
    /**
     * Adds an email address to the account. Nextcloud may want the password confirmed: then
     * needsPassword is set, and the call can be repeated with the login password (used once, not kept).
     */
    addEmail(
      id: string,
      email: string,
      password?: string
    ): Promise<{ ok: boolean; needsPassword: boolean; error?: string }>
  }
  ocs<T = unknown>(req: OcsRequest): Promise<OcsResponse<T>>
  abortRequest(requestId: string): Promise<void>
  /** Uploads without overwriting: on a name clash a suffix like " (1)" is added. Returns the final path. */
  upload(req: UploadRequest): Promise<UploadResult>
  /**
   * Copies of the files for chat messages written offline, kept until they're sent (chat-outbox/<server>/
   * <id>/<name> in the user data folder)
   */
  chatOutbox: {
    /** Keeps a copy; gives the name it's kept under (a safe one) and its size */
    keep(
      accountId: string,
      id: string,
      name: string,
      data: ArrayBuffer
    ): Promise<{ name: string; size: number }>
    /** A copy's content (for a picture's thumbnail); null when it's gone */
    read(accountId: string, id: string, name: string): Promise<Uint8Array | null>
    drop(accountId: string, id: string): Promise<void>
    /** Takes away a server's copies but these; how many went */
    keepOnly(accountId: string, ids: string[]): Promise<number>
  }
  /** How far uploads given an uploadId are, a few times a second */
  onUploadProgress(cb: (p: UploadProgress) => void): () => void
  cancelUpload(uploadId: string): Promise<void>
  /** Downloads a file from the user's files (its path there) to Downloads; resolves with where it went */
  downloadFile(accountId: string, remotePath: string, name: string): Promise<string>
  /** Shows a file Hubbub downloaded in Finder or Explorer */
  showDownloaded(path: string): Promise<void>
  /** The downloads list (the last 50, newest first), and what's done with it */
  downloads: {
    list(): Promise<DownloadItem[]>
    cancel(id: string): Promise<void>
    /** Takes them off the list (the files stay); none given: all that aren't under way */
    forget(ids?: string[]): Promise<void>
    /** Opens the file in its app (a program is shown in its folder instead) */
    open(id: string): Promise<void>
    show(id: string): Promise<void>
    openFolder(): Promise<void>
    /** The list, whenever it changes (also while a download goes on) */
    onChange(cb: (items: DownloadItem[]) => void): () => void
  }
  /** Files opened in this computer's own app (PowerPoint, Preview, …), and saving their changes back */
  filesOutside: {
    /**
     * Opens it from a copy, in the app given (one of `apps`) or else the default app; refuses programs and
     * scripts. The app's name when the system tells it
     */
    open(
      accountId: string,
      remotePath: string,
      name: string,
      mime?: string,
      appId?: string
    ): Promise<{ app: string | null; edited: boolean }>
    list(): Promise<OutsideCopy[]>
    /** Saves the changes as a new version (only over the version it was made from), or as a copy */
    save(id: string, asCopy?: boolean): Promise<OutsideSave>
    /** Throws the copy and its changes away */
    discard(id: string): Promise<void>
    /** The name of the app the computer opens files with this extension in; null when it can't tell */
    appName(ext: string): Promise<string | null>
    /** The apps on this computer that open files with this extension, the default first ([] if unknown) */
    apps(ext: string): Promise<OpenApp[]>
    /** Lists the apps afresh from now on (they're kept otherwise) */
    refreshApps(): Promise<void>
    onChange(cb: (copies: OutsideCopy[]) => void): () => void
  }
  /** The user's calendars, as the raw CalDAV response */
  calendars(accountId: string): Promise<string>
  /** A Nextcloud Calendar booking page's name, length (seconds) and owner; null when there's none */
  bookingPage(
    accountId: string,
    token: string
  ): Promise<{
    name: string
    description: string
    length: number
    userId: string
    displayName: string
  } | null>
  /** Uploads a picture (PNG or JPEG) as a conversation's picture */
  roomAvatar(accountId: string, token: string, data: Uint8Array, type: string): Promise<OcsResponse>
  /** Uploads an invitation (.ics, METHOD:REQUEST) to Nextcloud Mail; resolves with the attachment id */
  mailInvitationAttachment(accountId: string, ics: string): Promise<number>
  /** A Deck card's attachments: a file from the computer uploaded through Deck, and one downloaded */
  deckAttachments: {
    upload(
      accountId: string,
      card: { boardId: number; stackId: number; cardId: number },
      name: string,
      data: Uint8Array,
      type: string
    ): Promise<OcsResponse>
    /** To Downloads; where it was saved */
    download(
      accountId: string,
      card: { boardId: number; stackId: number; cardId: number },
      type: string,
      id: number,
      name: string
    ): Promise<string>
  }
  /** Sets the color of one of the user's calendars in Nextcloud */
  setCalendarColor(accountId: string, href: string, color: string): Promise<void>
  /** Saves a whole calendar as an .ics file where the user chooses; the path, or null when cancelled */
  exportCalendar(accountId: string, href: string, name: string): Promise<string | null>
  /** Lets the user pick an .ics file and reads it; null when cancelled */
  openIcsFile(): Promise<{ name: string; text: string } | null>
  /** A folder of the user's files (e.g. "/Documents"), as the raw WebDAV response */
  folder(accountId: string, path: string): Promise<string>
  /** Reading invitations from a mail server (per Hubbub server account); the password stays in main */
  imap: {
    get(accountId: string): Promise<ImapConfig | null>
    /** password undefined keeps the stored one (and smtpPassword the one for sending) */
    set(accountId: string, settings: ImapSettings, password?: string, smtpPassword?: string): Promise<void>
    remove(accountId: string): Promise<void>
    test(accountId: string, settings: ImapSettings, password?: string): Promise<ImapTestResult>
    invitations(accountId: string, opts: { sinceDays: number; skip: string[] }): Promise<ImapInvitation[]>
    /** Who sent mail to the inbox lately, the most mails first (for suggested contacts) */
    senders(accountId: string, opts: { sinceDays: number; limit?: number }): Promise<MailSender[]>
    /** The mail filters (Sieve) on the mail server, with the mail's login; `server` when not at host:4190 */
    sieveScripts(accountId: string, server?: { host?: string; port?: number }): Promise<SieveScripts>
    /** Writes the active Sieve script (checked by the server first) */
    saveSieveScript(
      accountId: string,
      script: string,
      server?: { host?: string; port?: number }
    ): Promise<void>
  }
  /** Mail: reading, sending and organizing (see shared/mail.ts) */
  mail: MailApi
  /** Microsoft 365 and Outlook.com accounts, through Microsoft Graph */
  microsoft: MicrosoftApi
  /** Mail: OpenPGP keys and S/MIME certificates (private parts stay in main) */
  mailKeys: MailKeysApi
  /** Passwords guests need to join meetings, as Hubbub set them (encrypted; one given when asked for) */
  meetingPasswords: MeetingPasswordsApi
  /** Hubbub as the system's app for email links (mailto:) */
  mailtoHandler: {
    /** Whether Hubbub is it now; `possible` false in a development build */
    get(): Promise<{ isDefault: boolean; possible: boolean }>
    set(on: boolean): Promise<{ isDefault: boolean; possible: boolean }>
  }
  /** Calendars from elsewhere (a link, iCloud, another CalDAV server) */
  calendarSources: {
    list(): Promise<CalendarSourceConfig[]>
    /** Checks a source before saving it: a link's text, or a CalDAV account's calendars (raw) */
    test(input: CalendarSourceInput): Promise<CalendarSourceTest>
    save(input: CalendarSourceInput): Promise<CalendarSourceConfig[]>
    remove(id: string): Promise<CalendarSourceConfig[]>
    /** A link's calendar text; text is null when it hasn't changed since `tag` */
    feed(id: string, tag?: string): Promise<{ tag: string; text: string | null }>
    /** A CalDAV account's calendars, as the raw CalDAV response (hrefs as full URLs) */
    calendars(id: string): Promise<string>
    /** One calendar's events between two UTC times (yyyymmddThhmmssZ), not expanded; raw CalDAV */
    events(id: string, href: string, start: string, end: string): Promise<string>
  }
  /** The user's address books, as the raw CardDAV response */
  addressBooks(accountId: string): Promise<string>
  /**
   * The contacts of one address book (its path from addressBooks), as the raw CardDAV response; with `uid`,
   * only that contact; with `listOnly`, each card without its picture (enough to list them)
   */
  contacts(accountId: string, href: string, uid?: string, listOnly?: boolean): Promise<string>
  /** When people are busy between two UTC times (yyyymmddThhmmssZ); raw CalDAV schedule-response */
  freeBusy(
    accountId: string,
    organizer: string,
    attendees: string[],
    start: string,
    end: string
  ): Promise<string>
  /** Rooms that can be booked (empty when the server has none); raw WebDAV */
  calendarRooms(accountId: string): Promise<string>
  /**
   * Places matching an address, from OpenStreetMap (only when the user turned it on: what's typed goes to
   * openstreetmap.org); at most five, in the language given
   */
  searchPlaces(query: string, language: string): Promise<FoundPlace[]>
  /** The user's most recently changed files (the last 60 days), newest first; raw WebDAV */
  recentFiles(accountId: string, limit: number): Promise<string>
  /** Files in Hubbub: a folder of yours with its entries (the folder first); raw WebDAV */
  filesList(accountId: string, path: string): Promise<string>
  /**
   * Saves (PUT) or deletes a contact in your address books; `etag` is the version it was read in (none for
   * a new one). Status 412: it changed elsewhere meanwhile
   */
  saveContact(
    accountId: string,
    req: { method: 'PUT' | 'DELETE'; href: string; body?: string; etag?: string | null }
  ): Promise<{ status: number; etag: string | null }>
  /** Your favorite files and folders; raw WebDAV */
  filesFavorites(accountId: string): Promise<string>
  /** Your files by part of their name, or of a kind (a MIME type), newest first; raw WebDAV */
  filesSearch(accountId: string, query: { name?: string; mime?: string; limit?: number }): Promise<string>
  /** A new folder, moving, copying (never over something), deleting (to the trash) or a favorite */
  filesChange(accountId: string, change: FileChange): Promise<void>
  /**
   * Reads or writes a small text file of yours (a note shared with you) with its version (ETag); a write
   * carries the version it was made to. Status 412: it changed elsewhere meanwhile
   */
  filesText(
    accountId: string,
    req: { method: 'GET' | 'PUT'; path: string; body?: string; etag?: string | null }
  ): Promise<{ status: number; body: string; etag: string | null }>
  /** The file viewer's reading (main/file-preview.ts) */
  preview: {
    /** A file of yours read whole, unless it's larger than `max` bytes (then only its size) */
    read(accountId: string, path: string, max: number): Promise<FilePreviewRead>
    /** A mail file (.eml) taken apart as Mail reads a message; its attachments by MailApi.attachment */
    mail(data: Uint8Array): Promise<MailFilePreview>
    /** A document's HTML (a .docx made into HTML) made safe as a mail's is */
    safeHtml(html: string): Promise<string>
  }
  /**
   * Pages of the server (a whiteboard, an office document) inside Hubbub's windows, each by an id the app
   * gives it, where the app keeps room for it: shown (again), moved along with the layout (an empty size
   * hides it), reloaded, or closed (without an id, all of them). `where`: the main window, or the
   * popped-out call's. A snapshot is a still image of it (a data URL), for its place while it's hidden
   */
  embed: {
    show(
      id: string,
      accountId: string,
      url: string,
      bounds: EmbedBounds,
      where?: EmbedWindow,
      theme?: EmbedTheme
    ): Promise<void>
    place(id: string, bounds: EmbedBounds): Promise<void>
    /** Shows the page in light or dark colors from now on */
    theme(id: string, theme: EmbedTheme): Promise<void>
    reload(id: string): Promise<void>
    snapshot(id: string): Promise<string | null>
    /** A page closed itself (an editor's own close button), by its id */
    onClosed(cb: (id: string) => void): () => void
    close(id?: string): Promise<void>
    /** Gives the page the keyboard (F6 to it, or Tab) */
    focus(id: string): Promise<void>
    /** F6 (Shift+F6: `back`) pressed in the page: the keyboard is back in the app's window */
    onLeft(cb: (id: string, back: boolean) => void): () => void
  }
  /** Creates a task list (to-dos only), in a color (#rrggbb); its path */
  makeTaskList(accountId: string, name: string, color?: string): Promise<string>
  /** Creates a calendar for events, in a color (#rrggbb); its path */
  makeCalendar(accountId: string, name: string, color?: string): Promise<string>
  /** The open tasks of one task list (with `withDone`, the finished ones too); raw CalDAV */
  calendarTasks(accountId: string, href: string, withDone?: boolean): Promise<string>
  /** Renames one of the user's own calendars (a task list) */
  renameCalendar(accountId: string, href: string, name: string): Promise<void>
  /** Deletes one of the user's own calendars (a task list) with all that's in it */
  deleteCalendar(accountId: string, href: string): Promise<void>
  /**
   * Shares one of the user's own calendars (a task list) with people, groups or teams by their principal
   * (principal:principals/users/bob), changes whether they may edit it, or stops sharing it with them
   */
  shareCalendar(
    accountId: string,
    href: string,
    change: { set?: { principal: string; readOnly: boolean }[]; remove?: string[] }
  ): Promise<void>
  /** Publishes one of the user's own calendars (a task list) by a link anyone can read, or stops that */
  publishCalendar(accountId: string, href: string, publish: boolean): Promise<void>
  /** Events of one calendar between two UTC times (yyyymmddThhmmssZ), repeats expanded; raw CalDAV */
  calendarEvents(
    accountId: string,
    href: string,
    start: string,
    end: string,
    /** Only meetings: events with people invited */
    meetings?: boolean
  ): Promise<string>
  /** The event with this UID in one of the user's calendars (path and ETag), or null */
  calendarFindByUid(
    accountId: string,
    calendarHref: string,
    uid: string
  ): Promise<{ href: string; etag: string | null } | null>
  /**
   * Reads, writes, deletes or moves (to the calendar `destination`) one event in the user's
   * calendars, ETag-checked; see main/http.ts
   */
  calendarObject(
    accountId: string,
    req: {
      method: 'GET' | 'PUT' | 'DELETE' | 'MOVE'
      href: string
      body?: string
      etag?: string | null
      destination?: string
      /** PUT, DELETE: no scheduling reply to the organizer (Schedule-Reply: F) */
      noReply?: boolean
    }
  ): Promise<{
    status: number
    body: string
    etag: string | null
    /** Seconds the server asks to wait before trying again (its Retry-After), when it says */
    retryAfter?: number
  }>
  /**
   * The deleted events with this UID in the user's calendar trash bin (Nextcloud 22+): raw calendar-query
   * answer, '' without a trash bin. Each is deleted for good with calendarObject DELETE on its path.
   */
  calendarTrashed(accountId: string, uid: string): Promise<string>
  /** Another user's calendar addresses (mailto:…), for invitations */
  calendarAddresses(accountId: string, userId: string): Promise<string[]>
  app: {
    version(): Promise<string>
    openExternal(url: string): Promise<void>
    /** Puts text on the clipboard, whichever window has the focus */
    copyText(text: string): Promise<void>
    /** Pastes the clipboard's text, without its formatting, where the focused window is typing */
    pastePlain(): Promise<void>
    /** A page of the account's server in a Hubbub window, signed in; other links open in the browser */
    openNextcloud(accountId: string, url: string): Promise<void>
    /** Brings Hubbub's window to the front, or the popped-out call's with 'call' */
    focusWindow(where?: 'call'): Promise<void>
    /** Seconds since the computer was last used (keyboard, mouse) */
    idleSeconds(): Promise<number>
    /** The Hubbub links (hubbub://…) waiting to be opened, from other apps or a message */
    takeDeepLinks(): Promise<string[]>
    /** Called when there are Hubbub links to take */
    onDeepLink(cb: () => void): () => void
    setBadge(count: number, mention: boolean): Promise<void>
    onMenuCommand(cb: (cmd: MenuCommand) => void): () => void
    getSettings(): Promise<DesktopSettings>
    setSettings(patch: Partial<DesktopSettings>): Promise<DesktopSettings>
    /** The menu bar icon (tray): what it shows, or null to put it away */
    setMenuBar(state: MenuBarState | null): Promise<void>
    /** Something chosen in its menu */
    onMenuBarAction(cb: (action: MenuBarAction) => void): () => void
    /**
     * Called when the computer wakes from sleep ('resume') or its screen is unlocked ('unlock'): connections
     * made before are likely dead, and what's shown may be old. Both may come for one waking up.
     */
    onSystemResume(cb: (reason: SystemResumeReason) => void): () => void
  }
  diagnostics: {
    /** Writes a line to Hubbub's log on this computer (secrets are taken out there) */
    log(level: 'info' | 'warn' | 'error', text: string): void
    /** Asks where to save a diagnostics file and writes it; the path, or null when cancelled */
    export(options: DiagnosticsOptions): Promise<string | null>
    openLogFolder(): Promise<void>
    /** Whether Hubbub runs under its automated checks (see CONTRIBUTING.md) */
    testing: boolean
    /** How the passwords Hubbub keeps are protected on this computer */
    secretProtection(): Promise<SecretProtection>
  }
  certificates: {
    /** The certificate last rejected for the host of `url`, if any */
    rejected(url: string): Promise<CertificateInfo | null>
    /** Trust exactly this certificate (by fingerprint) for its host */
    trust(host: string, fingerprint: string): Promise<void>
    list(): Promise<TrustedCertificate[]>
    remove(host: string): Promise<TrustedCertificate[]>
  }
  calls: {
    /** Asks the operating system for microphone or camera access (macOS); true if granted */
    mediaAccess(kind: 'microphone' | 'camera'): Promise<boolean>
    /** Keeps the computer awake during a call, and makes quitting wait for the hang-up */
    setActive(active: boolean): Promise<void>
    /** The app is quitting: leave the call */
    onHangup(cb: () => void): () => void
    screenSources(): Promise<ScreenSource[]>
    /** The source the next getDisplayMedia() call gets */
    chooseScreen(id: string | null): Promise<void>
    screenAccess(): Promise<'granted' | 'denied' | 'unknown'>
    openScreenSettings(): Promise<void>
  }
  /** Desktop notifications; the result says when the system refused to show one */
  notify: {
    show(id: string, opts: NotifyOptions): Promise<NotifyResult>
    onClick(cb: (id: string) => void): () => void
    /** One of its actions was chosen: its index in NotifyOptions.actions */
    onAction(cb: (id: string, index: number) => void): () => void
    /** Takes the notification shown with this tag away (also from the Notification Center on macOS) */
    close(tag: string): Promise<void>
    openSettings(): Promise<void>
  }
  /** Live updates from the server's push server (notify_push), when it has one */
  push: {
    /** False when the address isn't on the account's own server */
    start(accountId: string, url: string): Promise<boolean>
    stop(accountId: string): Promise<void>
    onEvent(
      cb: (
        accountId: string,
        type: 'notification' | 'activity' | 'file' | 'connected' | 'disconnected'
      ) => void
    ): () => void
  }
  updates: {
    check(): Promise<void>
    install(): Promise<void>
    onStatus(cb: (s: UpdateStatus) => void): () => void
  }
}

/** Builds URLs for the hubbub-media:// protocol, which serves authenticated images. */
export const media = {
  userAvatar: (accountId: string, userId: string, size = 64): string =>
    `hubbub-media://${accountId}/avatar/user/${encodeURIComponent(userId)}/${size}`,
  roomAvatar: (accountId: string, token: string, version = '', dark = false): string =>
    `hubbub-media://${accountId}/avatar/room/${token}?v=${encodeURIComponent(version)}${dark ? '&dark=1' : ''}`,
  preview: (accountId: string, fileId: string, size = 600): string =>
    `hubbub-media://${accountId}/preview/${encodeURIComponent(fileId)}?size=${size}`,
  /** A link preview's image, which Nextcloud serves for the page it previewed */
  referencePreview: (accountId: string, id: string): string =>
    `hubbub-media://${accountId}/reference/${encodeURIComponent(id)}`,
  /** An image the server serves (an app icon, an avatar), by its address on the server */
  serverImage: (accountId: string, url: string): string =>
    `hubbub-media://${accountId}/image?url=${encodeURIComponent(url)}`,
  /** A sound in the user's files (a voice message), by its path there, to play */
  audio: (accountId: string, path: string): string =>
    `hubbub-media://${accountId}/audio/${path.split('/').filter(Boolean).map(encodeURIComponent).join('/')}`,
  /** A video or a sound in the user's files, by its path there, streamed (so it can be seeked) to play */
  file: (accountId: string, path: string): string =>
    `hubbub-media://${accountId}/file/${path.split('/').filter(Boolean).map(encodeURIComponent).join('/')}`,
  /** A file an AI task made (an image, speech) */
  taskFile: (accountId: string, taskId: number, fileId: number): string =>
    `hubbub-media://${accountId}/task-file/${taskId}/${fileId}`
}
