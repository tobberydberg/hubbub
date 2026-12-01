import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import type { AccountInfo, CertificateInfo, UpdateStatus } from '@shared/ipc'
import type { OutOfOffice, ServerNotification } from '@renderer/api/talk'
import type { DraftMention } from '@renderer/lib/draft-mentions'
import { withoutThreadReplies } from '@renderer/lib/unread'
import type {
  ChatMessage,
  ConversationTag,
  CurrentUser,
  Room,
  TalkCapabilities,
  ThreadInfo,
  UserStatus
} from '@shared/talk-types'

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
  tags: ConversationTag[]
  activeToken: string | null
  /** What the server shows: a conversation, the threads list, the calendar, or the AI assistant */
  view: 'room' | 'threads' | 'calendar' | 'today' | 'assistant' | 'activity'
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
  error?: string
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

export type ModalState =
  | { type: 'add-server'; serverUrl?: string }
  | { type: 'certificate'; accountId: string; cert: CertificateInfo }
  | { type: 'settings'; tab?: 'ai' }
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
      onConfirm: () => void
      onCancel?: () => void
    }
  | { type: 'image'; src: string; name: string; link?: string }
  | { type: 'pick-time'; title: string; confirmLabel: string; initial: number; onPick: (at: number) => void }
  | { type: 'poll'; accountId: string; token: string; threadId?: number; question?: string }
  | { type: 'meeting'; accountId: string; token: string }
  /** Forwarding a message to another conversation */
  | { type: 'forward'; accountId: string; token: string; messageId: number }
  | { type: 'call-setup'; accountId: string; token: string }
  | { type: 'status'; accountId: string }
  | { type: 'calendar-io'; accountId: string; mode: 'import' | 'export' }
  /** Adding a calendar from elsewhere, or changing one */
  | { type: 'calendar-source'; accountId: string; sourceId?: string }
  | { type: 'out-of-office'; accountId: string }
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
    }

/** What a copied or duplicated event takes over from the original */
export interface EventTemplate {
  title: string
  location: string
  description: string
  reminder: number | null
  attendees: { name: string; email: string }[]
  calendarHref?: string
}

export interface AppState {
  accounts: Record<string, AccountState>
  accountOrder: string[]
  activeAccountId: string | null
  chats: Record<string, ChatState>
  rhs: RhsState | null
  modal: ModalState | null
  drafts: Record<string, string>
  /** The mentions picked into each draft, shown by name (see lib/draft-mentions.ts) */
  draftMentions: Record<string, DraftMention[]>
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
    modal: null,
    profileCard: null,
    drafts: {},
    draftMentions: {},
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
try {
  const saved = JSON.parse(localStorage.getItem(DRAFTS_KEY) ?? '{}') as Record<string, string>
  if (saved && typeof saved === 'object') setApp({ drafts: saved })
  const mentions = JSON.parse(localStorage.getItem(MENTIONS_KEY) ?? '{}') as Record<string, DraftMention[]>
  if (mentions && typeof mentions === 'object') setApp({ draftMentions: mentions })
} catch {
  // Storage unavailable or corrupt: start without drafts
}
let draftsTimer: ReturnType<typeof setTimeout> | null = null
useApp.subscribe((s, prev) => {
  if (s.drafts === prev.drafts && s.draftMentions === prev.draftMentions) return
  if (draftsTimer) clearTimeout(draftsTimer)
  draftsTimer = setTimeout(() => {
    const { drafts, draftMentions } = useApp.getState()
    const nonEmpty = Object.fromEntries(Object.entries(drafts).filter(([, v]) => v.trim()))
    const mentions = Object.fromEntries(
      Object.entries(draftMentions).filter(([k, v]) => nonEmpty[k] && v.length)
    )
    try {
      localStorage.setItem(DRAFTS_KEY, JSON.stringify(nonEmpty))
      localStorage.setItem(MENTIONS_KEY, JSON.stringify(mentions))
    } catch {
      // Quota or storage errors only cost the draft
    }
  }, 400)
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

export function showToast(text: string, kind: 'info' | 'error' = 'info', action?: ToastAction): void {
  const id = ++toastId
  setApp({ toast: { id, text, kind, ...(action ? { action } : {}) } })
  // A toast with a button stays longer, to be clicked
  setTimeout(
    () => {
      if (useApp.getState().toast?.id === id) setApp({ toast: null })
    },
    action ? 8000 : 5000
  )
}
