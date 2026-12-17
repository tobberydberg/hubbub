import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import type { AccountInfo, CertificateInfo, UpdateStatus } from '@shared/ipc'
import type { OutOfOffice, ServerNotification } from '@renderer/api/talk'
import type { DraftMention } from '@renderer/lib/draft-mentions'
import { stampDrafts } from '@renderer/lib/chat-lists'
import { isNumber, isString, listOf, readStoredMap, withStrings } from '@renderer/lib/stored-state'
import type { DavFile } from '@renderer/lib/files'
import { withoutThreadReplies } from '@renderer/lib/unread'
import type { RailShortcut } from '@renderer/lib/rail'
import type { PreviewItem } from '@renderer/lib/preview'
import type { SettingsTarget } from '@renderer/lib/settings-index'
import { placeRhs } from '@renderer/lib/rhs'
import type {
  ChatMessage,
  ConversationTag,
  CurrentUser,
  Room,
  TalkCapabilities,
  ThreadInfo,
  UserStatus
} from '@shared/talk-types'

/** An office document (text, spreadsheet, presentation): its id, name, type and where it is in your files */
export interface OfficeDocument {
  fileId: string
  name: string
  path?: string
  mime?: string
  /** Where it was opened from, to go back to */
  back?: AccountView
}

/** A whiteboard file: its id, name and, when known, where it is in your files (for sharing it) */
export interface Whiteboard {
  fileId: string
  name: string
  path?: string
}

/** What the server shows in the middle of the window */
export type AccountView =
  | 'room'
  | 'threads'
  | 'unread'
  | 'drafts'
  | 'calendar'
  | 'today'
  | 'assistant'
  | 'activity'
  | 'followup'
  | 'files'
  | 'contacts'
  | 'notes'
  | 'tasks'
  | 'deck'
  | 'whiteboard'
  | 'office'
  | 'page'
  | 'calls'
  | 'mail'

export type ConnectionStatus = 'connecting' | 'online' | 'offline' | 'unauthorized'

export interface AccountState {
  info: AccountInfo
  status: ConnectionStatus
  error?: string
  /** The HTTP status that came with the error, when the server answered */
  errorStatus?: number
  user?: CurrentUser
  caps?: TalkCapabilities
  rooms: Record<string, Room>
  roomsLoaded: boolean
  /**
   * The conversations shown are the list kept on this computer, until the server answers (started
   * without a connection): nothing is concluded from what's missing in it
   */
  roomsKept?: boolean
  tags: ConversationTag[]
  activeToken: string | null
  /** What the server shows: a conversation, the threads list, the calendar, or the AI assistant */
  view: AccountView
  /** The whiteboard open in the middle of the window (view 'whiteboard') */
  whiteboard?: Whiteboard
  /** The office document open in the middle of the window (view 'office') */
  office?: OfficeDocument
  /** The page of the server shown in the middle of the window (view 'page'), from a shortcut */
  page?: { url: string; title: string }
  userStatus?: string
  /** Your status with its message, as the status menu shows it */
  ownStatus?: UserStatus
  /** Whether the server lets you choose "Busy" (Nextcloud 30+) */
  canBeBusy?: boolean
  /** All of the server's notifications for you (Talk, files, calendar, …), newest first */
  notifications?: ServerNotification[]
  /** Your out-of-office settings; null when none, undefined until loaded */
  ownAbsence?: OutOfOffice | null
  /** Whether the server has out of office (Nextcloud 28+) */
  absenceSupported?: boolean
  /** Native threads the user follows (Talk 22+); undefined until loaded */
  subscribedThreads?: ThreadInfo[]
  /** Per conversation, how many of its unread messages are replies shown only in their thread (and so
   *  unread in Threads instead); see chatRoom */
  unreadInThreads?: Record<string, number>
}

export interface PendingMessage {
  referenceId: string
  message: string
  timestamp: number
  threadId?: number
  replyTo?: number
  /** Kept for sending it again as it was meant: the title of the thread it starts, and "notify nobody" */
  threadTitle?: string
  silent?: boolean
}

export interface ChatState {
  byId: Record<number, ChatMessage>
  /** Ascending ids of displayable messages */
  ids: number[]
  /** Highest message id seen, including hidden system messages; used for polling */
  newestId: number
  /** Cursor for loading older history */
  oldestCursor: number | null
  hasMoreOlder: boolean
  loadingOlder: boolean
  loaded: boolean
  error?: string
  /** lastReadMessage when the room was opened, for the "New Messages" line */
  unreadFromId: number | null
  pending: PendingMessage[]
  /** Threads whose history has been fetched */
  loadedThreads: Record<number, boolean>
}

export type RhsState =
  | { type: 'thread'; accountId: string; token: string; rootId: number }
  | { type: 'members'; accountId: string; token: string }
  | { type: 'info'; accountId: string; token: string }
  | { type: 'shared'; accountId: string; token: string }
  /** An AI summary of the conversation from a message on, or of a thread */
  | { type: 'summary'; accountId: string; token: string; fromMessageId?: number; rootId?: number }
  | { type: 'search'; accountId: string; query: string }
  | { type: 'reminders'; accountId: string }
  | { type: 'scheduled'; accountId: string; token: string }
  /** A calendar event, by its id (see CalendarEvent) */
  | { type: 'event'; accountId: string; eventId: string }
  /** Everything with someone: a server user, or someone with only an address */
  | { type: 'person'; accountId: string; userId?: string; email?: string; name: string }

export type ModalState =
  | { type: 'add-server'; serverUrl?: string }
  | { type: 'certificate'; accountId: string; cert: CertificateInfo }
  /** Settings at a page and section (see lib/settings-index.ts; the old tab names work too) */
  | { type: 'settings'; tab?: SettingsTarget; section?: string }
  | { type: 'server-settings'; accountId: string }
  | { type: 'switcher' }
  | { type: 'new-conversation'; kind: 'channel' | 'dm' | 'call' }
  | { type: 'browse' }
  | { type: 'category-name'; accountId: string; categoryId?: string; initial?: string; moveToken?: string }
  | {
      type: 'confirm'
      title: string
      body: string
      confirmLabel: string
      danger?: boolean
      /** A box to tick under the question (ticked unless `checked` is false); onConfirm gets its state */
      check?: { label: string; checked?: boolean }
      onConfirm: (checked?: boolean) => void
      onCancel?: () => void
    }
  | { type: 'image'; src: string; name: string; link?: string }
  /** The file viewer: the files ← and → step through, and the one shown first */
  | {
      type: 'preview'
      items: PreviewItem[]
      index: number
      /** The whole list, read after it opened (a conversation's shared files): the file shown stays */
      more?: () => Promise<PreviewItem[]>
      /** Opened from a folder in Files: where a zip is extracted to */
      folder?: string
      /** Closed, on the last file looked at */
      onClose?: (item: PreviewItem) => void
    }
  /** A name for something new or renamed; `onSubmit` resolves false to keep asking (it said why) */
  | {
      type: 'ask-name'
      title: string
      placeholder: string
      confirmLabel: string
      initial?: string
      /** Selected at first: the name without its extension */
      selectTo?: number
      /** An empty answer is one too (clearing something) */
      allowEmpty?: boolean
      /** A password: typed out of sight */
      secret?: boolean
      /** Resolves false (or a reason, shown) to keep asking */
      onSubmit: (name: string) => Promise<boolean | void | string>
      /** Closed without an answer taken */
      onCancel?: () => void
    }
  /** A shortcut in the left bar: made or changed */
  | { type: 'shortcut'; accountId: string; shortcut: RailShortcut; isNew: boolean }
  /** Senders (email addresses) to add to a mail rule */
  | { type: 'senders-to-rule'; accountId: string; addresses: string[] }
  /** A folder of the user's files, to move or copy into */
  | {
      type: 'pick-folder'
      accountId: string
      title: string
      confirmLabel: string
      start: string
      onPick: (path: string) => Promise<boolean | void>
    }
  | { type: 'pick-time'; title: string; confirmLabel: string; initial: number; onPick: (at: number) => void }
  /** One of a few choices, such as which server an email link is written from */
  | {
      type: 'choose'
      title: string
      body?: string
      choices: { label: string; sub?: string }[]
      onChoose: (i: number) => void
    }
  | { type: 'poll'; accountId: string; token: string; threadId?: number; question?: string }
  | { type: 'meeting'; accountId: string; token: string }
  /** Forwarding a message to another conversation */
  | { type: 'forward'; accountId: string; token: string; messageId: number }
  | {
      type: 'pick-conversation'
      accountId: string
      title: string
      placeholder: string
      /** Resolves false to keep the list open (it went wrong, and said so) */
      onPick: (token: string, name: string) => Promise<boolean | void>
    }
  | { type: 'call-setup'; accountId: string; token: string }
  | { type: 'status'; accountId: string }
  | {
      type: 'calendar-io'
      accountId: string
      mode: 'import' | 'export'
      /** A calendar file to import, already chosen (a mail's attachment) */
      file?: { name: string; text: string }
    }
  /** Adding a calendar from elsewhere, or changing one */
  | { type: 'calendar-source'; accountId: string; sourceId?: string }
  | { type: 'out-of-office'; accountId: string }
  /** Files of the user's to use for something (attaching to a mail) */
  | {
      type: 'pick-files'
      accountId: string
      title: string
      confirmLabel: string
      onPick: (files: DavFile[]) => void
    }
  /** With a draft key, the chosen files wait in that message box; without, they're shared at once */
  | { type: 'files-picker'; accountId: string; token: string; threadId?: number; draftKey?: string }
  /** Forwarding an event's invitation to more people */
  | { type: 'event-forward'; accountId: string; eventId: string }
  /** New calendar event (optionally at a time, or filled in from another), or editing one by its id */
  | {
      type: 'event-edit'
      accountId: string
      eventId?: string
      start?: number
      end?: number
      allDay?: boolean
      /** A copy of another event: what the new one starts with */
      template?: EventTemplate
      /** A save that failed (its job's id): the form opens again as it was filled in */
      restore?: string
    }

/** What a copied or duplicated event takes over from the original */
export interface EventTemplate {
  title: string
  location: string
  description: string
  reminder: number | null
  attendees: { name: string; email: string }[]
  calendarHref?: string
  /** A copy of an event (duplicated or pasted), rather than a new one started from something */
  copy?: boolean
}

export interface AppState {
  accounts: Record<string, AccountState>
  accountOrder: string[]
  activeAccountId: string | null
  chats: Record<string, ChatState>
  rhs: RhsState | null
  /** Each server's chat panel (a thread, members, …) while the chat doesn't show, to show again when
   *  it does (see lib/rhs.ts) */
  chatRhs: Record<string, RhsState>
  /** A dialog, in the main window or (`window`: a message's id) in that message's own window */
  modal: (ModalState & { window?: string }) | null
  drafts: Record<string, string>
  /** The mentions picked into each draft, shown by name (see lib/draft-mentions.ts) */
  draftMentions: Record<string, DraftMention[]>
  /** When each draft was last changed (ms), for Drafts in the chat's sidebar (see lib/chat-lists.ts) */
  draftTimes: Record<string, number>
  replyTo: Record<string, ChatMessage | null>
  editing: { chatKey: string; id: number } | null
  /** Message to scroll to and highlight (search results, permalinks) */
  jumpTo: { chatKey: string; id: number } | null
  update: UpdateStatus
  toast: { id: number; text: string; kind: 'info' | 'error'; action?: ToastAction } | null
  /** Someone's profile card, opened from their name or picture */
  profileCard: {
    accountId: string
    /** A user of the server, or else someone from your contacts by their email address */
    userId?: string
    email?: string
    name: string
    anchor: { x: number; y: number; height?: number; alignRight?: boolean }
  } | null
  initialized: boolean
  /** Whether the computer has a network connection, as the system says */
  networkOnline: boolean
}

export const chatKey = (accountId: string, token: string): string => `${accountId}/${token}`

export function emptyChat(): ChatState {
  return {
    byId: {},
    ids: [],
    newestId: 0,
    oldestCursor: null,
    hasMoreOlder: true,
    loadingOlder: false,
    loaded: false,
    unreadFromId: null,
    pending: [],
    loadedThreads: {}
  }
}

export const useApp = create<AppState>()(
  immer(() => ({
    accounts: {},
    accountOrder: [],
    activeAccountId: null,
    chats: {},
    rhs: null,
    chatRhs: {},
    modal: null,
    profileCard: null,
    drafts: {},
    draftMentions: {},
    draftTimes: {},
    replyTo: {},
    editing: null,
    jumpTo: null,
    update: { state: 'idle' },
    toast: null,
    initialized: false,
    networkOnline: navigator.onLine
  }))
)

export const setApp = useApp.setState

// Drafts survive restarts, like in Mattermost. Kept out of the zustand persist middleware so the rest
// of the (large, volatile) app state is never written to storage.
const DRAFTS_KEY = 'hubbub-drafts'
const MENTIONS_KEY = 'hubbub-draft-mentions'
const TIMES_KEY = 'hubbub-draft-times'
try {
  setApp({
    drafts: readStoredMap(DRAFTS_KEY, isString),
    draftMentions: readStoredMap(MENTIONS_KEY, listOf(withStrings('label', 'token'))),
    draftTimes: readStoredMap(TIMES_KEY, isNumber)
  })
} catch {
  // Storage unavailable or corrupt: start without drafts
}
let draftsTimer: ReturnType<typeof setTimeout> | null = null
useApp.subscribe((s, prev) => {
  if (s.drafts === prev.drafts && s.draftMentions === prev.draftMentions) return
  // Each draft's time changes with its text
  if (s.drafts !== prev.drafts) {
    const times = stampDrafts(prev.drafts, s.drafts, s.draftTimes, Date.now())
    if (times !== s.draftTimes) setApp({ draftTimes: times })
  }
  if (draftsTimer) clearTimeout(draftsTimer)
  draftsTimer = setTimeout(() => {
    const { drafts, draftMentions, draftTimes } = useApp.getState()
    const nonEmpty = Object.fromEntries(Object.entries(drafts).filter(([, v]) => v.trim()))
    const mentions = Object.fromEntries(
      Object.entries(draftMentions).filter(([k, v]) => nonEmpty[k] && v.length)
    )
    try {
      localStorage.setItem(DRAFTS_KEY, JSON.stringify(nonEmpty))
      localStorage.setItem(MENTIONS_KEY, JSON.stringify(mentions))
      localStorage.setItem(TIMES_KEY, JSON.stringify(draftTimes))
    } catch {
      // Quota or storage errors only cost the draft
    }
  }, 400)
})

/** Puts the chat's right-hand panel away when another part or server shows, and back with the chat
 *  (for changes made in `s`, a draft of the state) */
export function placeRhsIn(s: AppState): void {
  const view = s.activeAccountId ? s.accounts[s.activeAccountId]?.view : undefined
  const place = { rhs: s.rhs, chatRhs: s.chatRhs, activeAccountId: s.activeAccountId, view }
  placeRhs(place)
  if (place.rhs !== s.rhs) s.rhs = place.rhs
}

// … whatever changed what shows
let placedFor = ''
useApp.subscribe((s) => {
  const sig = `${s.activeAccountId}|${s.activeAccountId ? s.accounts[s.activeAccountId]?.view : ''}`
  if (sig === placedFor) return
  placedFor = sig
  setApp(placeRhsIn)
})

// --- Selectors ---------------------------------------------------------------

export function useActiveAccount(): AccountState | undefined {
  return useApp((s) => (s.activeAccountId ? s.accounts[s.activeAccountId] : undefined))
}

export function useActiveRoom(): Room | undefined {
  return useApp((s) => {
    const a = s.activeAccountId ? s.accounts[s.activeAccountId] : undefined
    return a?.activeToken ? a.rooms[a.activeToken] : undefined
  })
}

export function hasFeature(account: AccountState | undefined, feature: string): boolean {
  return !!account?.caps?.features.includes(feature) || !!account?.caps?.['features-local']?.includes(feature)
}

/** A conversation as its chat shows it: unread replies in threads count in Threads, not here */
export function chatRoom(account: AccountState, room: Room): Room {
  return withoutThreadReplies(room, account.unreadInThreads?.[room.token] ?? 0)
}

/** The account's conversations as their chats show them (see chatRoom) */
export function chatRooms(account: AccountState): Room[] {
  return Object.values(account.rooms).map((r) => chatRoom(account, r))
}

let toastId = 0
/** A button on a toast, such as "Show in folder" */
export interface ToastAction {
  label: string
  run: () => void
}

export function showToast(
  text: string,
  kind: 'info' | 'error' = 'info',
  action?: ToastAction,
  /** How long it stays (ms), when not as usual */
  stays?: number
): void {
  const id = ++toastId
  setApp({ toast: { id, text, kind, ...(action ? { action } : {}) } })
  // A toast with a button stays longer, to be clicked
  setTimeout(
    () => {
      if (useApp.getState().toast?.id === id) setApp({ toast: null })
    },
    stays ?? (action ? 8000 : 5000)
  )
}

/** Takes away the toast showing, when it says this */
export function hideToast(text: string): void {
  if (useApp.getState().toast?.text === text) setApp({ toast: null })
}
