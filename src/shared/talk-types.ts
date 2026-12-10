// Subset of the Nextcloud Talk (spreed) API types that Hubbub uses.
// Reference: https://nextcloud-talk.readthedocs.io/ and the spreed openapi.json

export const RoomType = {
  OneToOne: 1,
  Group: 2,
  Public: 3,
  Changelog: 4,
  OneToOneFormer: 5,
  NoteToSelf: 6
} as const

export const NotificationLevel = {
  Default: 0,
  Always: 1,
  Mention: 2,
  Never: 3
} as const

export const ParticipantType = {
  Owner: 1,
  Moderator: 2,
  User: 3,
  Guest: 4,
  UserSelfJoined: 5,
  GuestModerator: 6
} as const

export interface RichObjectParameter {
  type: string
  id: string
  name: string
  link?: string
  path?: string
  mimetype?: string
  size?: number | string
  'preview-available'?: 'yes' | 'no'
  width?: number | string
  height?: number | string
  server?: string
  mention?: string
  [key: string]: unknown
}

export interface ChatMessage {
  id: number
  token: string
  actorType: string
  actorId: string
  actorDisplayName: string
  timestamp: number
  message: string
  messageParameters: Record<string, RichObjectParameter> | []
  messageType:
    | 'comment'
    | 'comment_deleted'
    | 'system'
    | 'command'
    | 'voice-message'
    | 'record-audio'
    | 'record-video'
    | string
  systemMessage: string
  isReplyable?: boolean
  referenceId?: string
  markdown?: boolean
  reactions?: Record<string, number> | []
  reactionsSelf?: string[]
  expirationTimestamp?: number
  lastEditActorDisplayName?: string
  lastEditTimestamp?: number
  silent?: boolean
  /** Pin state (pinned-messages) among other details */
  metaData?: { pinnedActorDisplayName?: string; pinnedAt?: number; pinnedUntil?: number }
  deleted?: boolean
  threadId?: number
  isThread?: boolean
  threadTitle?: string
  threadReplies?: number
  parent?: ChatMessage | { id: number; deleted: true }
}

export interface Room {
  id: number
  token: string
  type: number
  name: string
  displayName: string
  description: string
  isFavorite: boolean
  isArchived?: boolean
  readOnly: number
  unreadMessages: number
  unreadMention: boolean
  unreadMentionDirect: boolean
  lastActivity: number
  lastReadMessage: number
  lastMessage?: ChatMessage | []
  notificationLevel: number
  participantType: number
  permissions: number
  avatarVersion?: string
  isCustomAvatar?: boolean
  canLeaveConversation?: boolean
  canDeleteConversation?: boolean
  hasCall?: boolean
  /** Combined in-call flags of everyone in the call (see InCall) */
  callFlag?: number
  callStartTime?: number
  /** 0: no notifications for calls in this conversation */
  notificationCalls?: number
  /** Guests need a password to join (public conversations) */
  hasPassword?: boolean
  /** 1: participants must agree to recording before joining a call */
  recordingConsent?: number
  /** Last message read by everyone with public read status (0 when ours is private) */
  lastCommonReadMessage?: number
  /** Still notifies while the user is on Do not disturb */
  isImportant?: boolean
  /** Message text is left out of notifications */
  isSensitive?: boolean
  /** The message pinned last, and the one the user hid */
  lastPinnedId?: number
  hiddenPinnedId?: number
  hasScheduledMessages?: boolean
  status?: string
  statusIcon?: string | null
  statusMessage?: string | null
  tagIds?: string[]
  muteUntil?: number
  remoteServer?: string
  /** What the conversation belongs to, e.g. 'event' for Calendar meetings (see Talk's object types) */
  objectType?: string
  /** For 'event': "start#end" in unix seconds */
  objectId?: string
  /** Permissions everyone has unless set per person (see Permission) */
  defaultPermissions?: number
  /** Joining by phone: 0 off, 1 with a PIN, 2 also without (SIP bridge) */
  sipEnabled?: number
  /** The user's PIN for joining by phone */
  attendeePin?: string
  /** 0 off, 1 the lobby is on: only moderators get in */
  lobbyState?: number
  /** Unix seconds when the lobby opens by itself, or 0 */
  lobbyTimer?: number
  /** Seconds after which messages are deleted, or 0 */
  messageExpiration?: number
  /** 0 only participants, 1 users of the server, 2 also guests */
  listable?: number
  /** 0 everyone may mention @all, 1 only moderators */
  mentionPermissions?: number
  /** 0 none, 1 video, 2 audio, 3 starting video, 4 starting audio, 5 failed */
  callRecording?: number
  /** 0 none, 1 automatic, 2 manual, 3 free (see BreakoutMode) */
  breakoutRoomMode?: number
  /** 0 stopped, 1 started, 2 someone asked for help */
  breakoutRoomStatus?: number
}

/** Participant permissions (bits) */
export const Permission = {
  Custom: 1,
  StartCall: 2,
  JoinCall: 4,
  IgnoreLobby: 8,
  Audio: 16,
  Video: 32,
  Screen: 64,
  Chat: 128,
  React: 256
} as const

/** Everything a participant can be allowed (without Custom) */
export const ALL_PERMISSIONS = 2 | 4 | 8 | 16 | 32 | 64 | 128 | 256

export interface Ban {
  id: number
  actorType: string
  actorId: string
  bannedType: string
  bannedId: string
  bannedDisplayName: string
  bannedTime: number
  internalNote: string
}

/** Participant in-call flags */
export const InCall = {
  Disconnected: 0,
  InCall: 1,
  Audio: 2,
  Video: 4,
  Phone: 8
} as const

/** Settings for connecting to the signaling server (GET /signaling/settings) */
export interface SignalingSettings {
  signalingMode: 'internal' | 'external' | 'conversation_cluster' | string
  /** Signaling server URL, empty with internal signaling */
  server: string
  helloAuthParams: {
    '1.0'?: { userid: string | null; ticket: string }
    '2.0'?: { token: string }
  }
  stunservers: { urls: string[] }[]
  turnservers: { urls: string[]; username: string; credential: string }[]
}

export interface ConversationTag {
  id: string
  name: string
  sortOrder: number
  collapsed: boolean
  type: 'custom' | 'favorites' | 'other'
}

export interface ThreadInfo {
  thread: {
    id: number
    roomToken: string
    title: string
    lastMessageId: number
    lastActivity: number
    numReplies: number
  }
  attendee: { notificationLevel: number }
  first: ChatMessage | null
  last: ChatMessage | null
}

export interface Participant {
  attendeeId: number
  actorType: string
  actorId: string
  displayName: string
  participantType: number
  /** For a guest invited by email: the address */
  invitedActorId?: string
  /** What this person may do (see Permission); attendeePermissions when set for them */
  permissions?: number
  attendeePermissions?: number
  inCall: number
  /** Their Nextcloud sessions in the conversation (a call's participants are matched by them) */
  sessionIds?: string[]
  status?: string
  statusIcon?: string | null
  statusMessage?: string | null
}

export interface MentionSuggestion {
  id: string
  mentionId?: string
  label: string
  source: string
  status?: string
  details?: string
}

export interface AutocompleteResult {
  id: string
  label: string
  source: string
  subline?: string
  status?: { status?: string } | []
}

export interface TalkCapabilities {
  features: string[]
  /**
   * Not Talk's: false when the server doesn't have Talk (then `features` and `config` are empty and the
   * chat, calls and threads don't show for it). Missing (from before) means it has.
   */
  talk?: boolean
  /** Not Talk's: whether the server has the User status app; missing (from before) means it has */
  userStatus?: boolean
  /** Not Talk's: Nextcloud Notes on the server, when it has it (from the server's capabilities) */
  notes?: { api_version?: string[]; version?: string; notes_path?: string }
  /** Not Talk's: Nextcloud Deck on the server, when it has it (from the server's capabilities) */
  deck?: { version?: string; canCreateBoards?: boolean; apiVersions?: string[] }
  /** Features of this server only, not of federated ones (e.g. chat-summary-api) */
  'features-local'?: string[]
  config: {
    attachments?: { allowed?: boolean; folder?: string; 'conversation-subfolders'?: boolean }
    chat?: {
      'max-length'?: number
      'read-privacy'?: number
      'has-translation-providers'?: boolean
      'has-translation-task-providers'?: boolean
      /** Unread messages from which Talk offers a summary */
      'summary-threshold'?: number
    }
    call?: {
      enabled?: boolean
      recording?: boolean
      /** 0 off, 1 required, 2 optional (moderators decide per conversation) */
      'recording-consent'?: number
      'breakout-rooms'?: boolean
      'live-transcription'?: boolean
      'live-translation'?: boolean
      [key: string]: unknown
    }
    conversations?: {
      'can-create'?: boolean
      /** Conversations open to guests need a password */
      'force-passwords'?: boolean
      /** Days after the meeting that Talk deletes an event conversation (0: never) */
      'retention-event'?: number
      /** Days without activity after which Talk deletes an instant meeting (0: never) */
      'retention-instant-meetings'?: number
    }
    [key: string]: unknown
  }
  version?: string
}

export interface CurrentUser {
  id: string
  displayname: string
  email?: string | null
}

export interface UserStatus {
  userId: string
  status: 'online' | 'away' | 'dnd' | 'invisible' | 'offline' | 'busy' | string
  message?: string | null
  icon?: string | null
  /** Unix seconds when the message clears itself */
  clearAt?: number | null
  /** Your own status only: the predefined message's id */
  messageId?: string | null
  messageIsPredefined?: boolean
  /** Your own status only: set by you rather than by Nextcloud (e.g. "In a call") */
  statusIsUserDefined?: boolean
}

export interface PredefinedStatus {
  id: string
  icon: string
  message: string
  clearAt: { type: 'period' | 'end-of'; time: number | string } | null
  visible?: boolean
}

/** Someone's public profile (Nextcloud 23+), as far as they share it */
export interface UserProfile {
  userId: string
  displayname?: string | null
  /** Job title */
  role?: string | null
  /** Company */
  organisation?: string | null
  headline?: string | null
  biography?: string | null
  address?: string | null
  pronouns?: string | null
  timezone?: string | null
  /** Seconds east of UTC */
  timezoneOffset?: number | null
  /** Ways to reach them: email (mailto:), phone (tel:), website, social profiles, Talk */
  actions?: { id: string; icon: string; title: string; target: string }[]
}

export interface UnifiedSearchEntry {
  title: string
  subline: string
  resourceUrl: string
  thumbnailUrl?: string
  /** An icon class or URL */
  icon?: string
  rounded?: boolean
  attributes?: {
    conversation?: string
    messageId?: string
    actorId?: string
    actorType?: string
    timestamp?: string
    [key: string]: string | undefined
  }
}

/** One of the server's unified search providers (Files, Mails, Messages, …) */
export interface SearchProvider {
  id: string
  appId?: string
  name: string
  order?: number
  /** The filters it understands: term, since, until, person, conversation, … */
  filters?: Record<string, string>
}

export interface SearchResult {
  name: string
  isPaginated: boolean
  entries: UnifiedSearchEntry[]
  cursor: number | string | null
}

/** A Smart Picker provider: what can be linked in a message, and how to find it */
export interface ReferenceProvider {
  id: string
  title: string
  icon_url: string
  order: number
  /** The unified search providers that find its items; none means it has a picker of its own */
  search_providers_ids: string[] | null
}
