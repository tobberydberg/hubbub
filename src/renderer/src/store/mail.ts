import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import type {
  MailAccountInfo,
  MailAddress,
  MailBody,
  MailFolder,
  MailFolderRole,
  MailSummary,
  OutgoingAttachment,
  SecurityRequest
} from '@shared/mail'
import type { DraftRef, MailBackendKind, ScheduledItem } from '@renderer/api/mail'
import type { MailListFilter } from '@renderer/lib/mail-list-view'
import type { UnifiedFeed } from '@renderer/lib/mail-unified'

// What Mail shows for each server: its mail accounts and their folders, the folder (or search) shown with
// its messages, the messages selected, the conversation open with the messages read, and the message
// being written.

export type MailPlace =
  | { kind: 'folder'; account: string; folder: string }
  /** All accounts: that folder (Inbox, Sent, …) of every mail account, as one list */
  | { kind: 'unified'; role: MailFolderRole }
  | { kind: 'scheduled' }
  /** Mail sent offline, waiting to go */
  | { kind: 'outbox' }

export interface MailList {
  /** The place and search it is for */
  key: string
  messages: MailSummary[]
  /** Where the next page starts; none at the end */
  next?: string
  total?: number
  loading: boolean
  error?: string
  /** A search answered from the mail kept on this computer (offline) */
  kept?: boolean
  /** All accounts: each folder's pages as read, and the messages held back */
  feeds?: UnifiedFeed[]
}

export interface ReadMessage {
  body?: MailBody
  loading: boolean
  error?: string
  /** Pictures from the internet loaded */
  remote: boolean
  /** Not kept on this computer, and there's no connection to read it */
  offline?: boolean
}

export interface OpenConversation {
  /** The key of the message opened */
  key: string
  /** Oldest first */
  messages: MailSummary[]
  /** By message key */
  read: Record<string, ReadMessage>
  /** The messages shown in full (the others as one line) */
  expanded: string[]
  /** Unfolded in the list too, a line per message (Settings → Mail → Reading) */
  unfolded?: boolean
  /** The message picked from those lines */
  shown?: string
  error?: string
}

export interface MailAccountState {
  backend: MailBackendKind
  accounts: MailAccountInfo[] | null
  /** By mail account id */
  folders: Record<string, MailFolder[]>
  error?: string
  place: MailPlace | null
  /** What the search box says */
  query: string
  list: MailList | null
  /** Message keys */
  selected: string[]
  /** The message clicked last, where Shift-click ranges start */
  anchor?: string
  open: OpenConversation | null
  scheduled: ScheduledItem[] | null
  /** When snoozed messages come back, by message key (mail server accounts) */
  snoozed: Record<string, number>
  /** Folders shown without their subfolders, by account::path */
  collapsed: string[]
  /** The list's filters (Unread, Starred, …) per place, by its key without the search, while Hubbub runs */
  filters?: Record<string, MailListFilter[]>
}

export type ComposeAttachment = OutgoingAttachment & { uid: string; size?: number }

/** A large file sent as a link: uploaded to Nextcloud and shared by a public link */
export interface MailLink {
  uid: string
  name: string
  size: number
  url: string
  /** Where it went in your files */
  path: string
  /** ms; null when it doesn't end */
  expires: number | null
  /** The link's password, to tell the recipients another way */
  password?: string
}

export interface Compose {
  id: string
  /** The Hubbub server it's for */
  accountId: string
  /** The mail account it's sent from, and which of its addresses */
  account: string
  identityId: string
  to: MailAddress[]
  cc: MailAddress[]
  bcc: MailAddress[]
  showCc: boolean
  showBcc: boolean
  subject: string
  /** The text the editor starts with (HTML), and plain text in plain mode */
  startHtml: string
  text: string
  plain: boolean
  attachments: ComposeAttachment[]
  inReplyTo?: string
  references?: string[]
  /** Its Message-ID once a send was tried, kept for the next try as long as nothing is changed */
  messageId?: string
  /** Marked answered or forwarded once sent */
  answers?: MailSummary
  forwards?: MailSummary[]
  receipt: boolean
  /** Signing and encrypting it */
  security: SecurityRequest
  /** Still as the defaults made it (not changed by hand) */
  securityAuto?: boolean
  /** Where it's saved as a draft */
  draft?: DraftRef
  /** A draft opened again: it goes away once this one is saved or sent */
  replaces?: MailSummary
  saved: 'new' | 'saved' | 'saving' | 'changed' | 'failed'
  /** When the draft was last saved, ms */
  savedAt?: number
  /** What was written when the composer opened (see writtenPrint): whether anything was written since */
  start?: string
  sending: boolean
  error?: string
  /** Made smaller, to see the mail behind */
  minimized: boolean
  /** Written in a window of its own (kept with those put aside, but shown in its window, not as a bar) */
  window?: boolean
  /** The signature in it (an id of its address's; null: none), and whether it's a new message or a reply */
  signatureId?: string | null
  signatureUse?: 'new' | 'reply'
  /** Large files sent as links in the text */
  links?: MailLink[]
  /** While sending: how far it is (bytes, or attachments for Nextcloud Mail) */
  progress?: { sent: number; total: number; files?: boolean }
}

export const useMail = create<{
  accounts: Record<string, MailAccountState>
  compose: Compose | null
  /**
   * Messages being written that were put aside (shown as bars to take up again), oldest first; and those
   * written in windows of their own
   */
  shelf: Compose[]
  /** Unread in the inboxes, per server, for the Mail button */
  unread: Record<string, number>
  /** A mail thread being taken to a conversation (Discuss in chat) */
  discuss: { accountId: string; messages: MailSummary[] } | null
  /** A message as it came, shown (View source), or only its header lines (Show all headers) */
  source: { subject: string; text: string; headers?: boolean } | null
  /** Keys looked up online for recipients without one, shown to keep */
  lookup: { emails: string[] } | null
}>()(
  immer(() => ({
    accounts: {},
    compose: null,
    shelf: [],
    unread: {},
    source: null,
    lookup: null,
    discuss: null
  }))
)

const fresh = (backend: MailBackendKind): MailAccountState => ({
  backend,
  accounts: null,
  folders: {},
  place: null,
  query: '',
  list: null,
  selected: [],
  open: null,
  scheduled: null,
  snoozed: {},
  collapsed: []
})

export const mailOf = (accountId: string): MailAccountState | undefined =>
  useMail.getState().accounts[accountId]

export function updateMail(
  accountId: string,
  fn: (m: MailAccountState) => void,
  backend?: MailBackendKind
): void {
  useMail.setState((s) => {
    const current = s.accounts[accountId]
    if (!current || (backend && current.backend !== backend))
      s.accounts[accountId] = fresh(backend ?? 'nextcloud')
    fn(s.accounts[accountId])
  })
}

export function updateCompose(fn: (c: Compose) => void): void {
  useMail.setState((s) => {
    if (s.compose) fn(s.compose)
  })
}

/** Changes a message being written, whether it's in the composer or put aside */
export function updateComposeById(id: string, fn: (c: Compose) => void): void {
  useMail.setState((s) => {
    const c = s.compose?.id === id ? s.compose : s.shelf.find((x) => x.id === id)
    if (c) fn(c)
  })
}

/** A message being written, in the composer or put aside */
export const composeById = (id: string): Compose | undefined => {
  const s = useMail.getState()
  return s.compose?.id === id ? s.compose : s.shelf.find((x) => x.id === id)
}

/** The place's key, with the search */
export const placeKey = (place: MailPlace | null, query: string): string =>
  `${
    !place
      ? ''
      : place.kind === 'folder'
        ? `${place.account}::${place.folder}`
        : place.kind === 'unified'
          ? `unified:${place.role}`
          : place.kind
  }|${query.trim()}`
