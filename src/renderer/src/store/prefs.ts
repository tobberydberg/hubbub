import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { BubbleTheme, ChatLayout } from '@renderer/lib/chat-style'
import type { FeatureId } from '@renderer/lib/features'
import type { InviteTrash } from '@renderer/lib/invitations'
import type { MapService } from '@renderer/lib/places'
import type { LanguagePref } from '@renderer/lib/locale'
import { foldCalls, type RailShortcut, type RailStyle } from '@renderer/lib/rail'
import type { ActivityPlace } from '@renderer/lib/server-parts'
import type { SearchPart } from '@renderer/lib/search-parts'
import type { SidebarPart } from '@renderer/lib/sidebar'
import type { TaskSort } from '@renderer/lib/tasks'
import type { Corner } from '@renderer/calls/selfview'
import type { PeoplePlacement } from '@renderer/calls/people-placement'
import type { CallControls } from '@renderer/calls/controls'
import type { MailOfflineKeep } from '@renderer/lib/mail-offline'
import type { PlaceFilters } from '@renderer/lib/mail-list-view'
import type { OpenGroup } from '@renderer/lib/open-outside'
import type { GroupedPictures } from '@renderer/lib/picture-grid'
import type { AddedMailAccount } from '@renderer/lib/mail-added'
import { migrateMarkRead, type MailMarkRead } from '@renderer/lib/mail-mark-read'
import type { SettingsPlaceKept } from '@renderer/lib/settings-place'
import type { SignatureSet } from '@renderer/lib/mail-signatures'
import type { BlockedSender } from '@renderer/lib/mail-block'
import type { MailNotifyChoice } from '@renderer/lib/mail-notify'
import type { MutedThread } from '@renderer/lib/mail-mute'
import { DEFAULT_FONT, DEFAULT_SIZE, type FontId } from '@renderer/lib/mail-format'
import { NOTIFY_DEFAULTS } from '@renderer/lib/notify-kinds'
import type { MailFolderRole, MailIdentity, SecurityRequest } from '@shared/mail'

export type ThemeName =
  'denim' | 'sapphire' | 'quartz' | 'indigo' | 'onyx' | 'cleura' | 'cleura-ai' | 'cleura-ai-night' | 'system'
export type SortMode = 'recent' | 'alpha'
/**
 * How much Hubbub does with a server's calendars: nothing (no calendar), only show them, also answer
 * invitations, or everything (create, change, move and delete events)
 */
export type CalendarAccess = 'off' | 'view' | 'answer' | 'full'

/** Custom sidebar category kept locally, used when the server has no conversation-tags support. */
/** What Hubbub remembers of a conversation you joined through its link */
export interface VisitedRoom {
  token: string
  name: string
  displayName: string
  type: number
  objectType?: string
  objectId?: string
  lastActivity: number
}

/** A message written once, to start others from (Mail) */
export interface MailTemplate {
  id: string
  name: string
  subject: string
  /** The text, as HTML */
  html: string
}

/** What Hubbub set for an out-of-office, to take it back (see sync/out-of-office.ts) */
export interface OooPlan {
  firstDay: string
  lastDay: string
  /** The short message (the status Hubbub set, when it did) */
  message: string
  parts: { mail: boolean; status: boolean; calendar: boolean }
  /** Nextcloud Mail accounts set to follow the absence, and whether they did before */
  ncMail?: { id: number; followedBefore: boolean }[]
  /** The mail server rule that replies */
  sieveRule?: string
  /** Hubbub set the status (Do not disturb with the message) */
  statusSet?: boolean
  /** To set on the first day (servers that don't) */
  statusPending?: boolean
  /** The event blocking the days (servers without out-of-office) */
  eventHref?: string
}

/** Times offered to someone, held in the calendar */
export interface OfferHold {
  accountId: string
  /** The events holding them */
  hrefs: string[]
  /** ms: the times, and their length */
  slots: number[]
  minutes: number
  /** ms: when they're let go anyway */
  until: number
}

/** A search kept in Mail's sidebar */
export interface MailSavedSearch {
  id: string
  name: string
  query: string
}

export interface LocalCategory {
  id: string
  name: string
  tokens: string[]
}

export interface PrefsState {
  theme: ThemeName
  /** The language of the window (Settings → Appearance); 'system' is Swedish when the system's is, else English */
  language: LanguagePref
  notificationsEnabled: boolean
  notifySound: boolean
  showArchived: boolean
  /** Unread conversations: in their own list (Unread, under Threads), or also gathered at the top of the sidebar */
  unreadConversations: 'list' | 'top'
  sendOnCtrlEnter: boolean
  /** Mattermost's "collapsed reply threads": replies are shown only in the thread panel */
  collapsedThreads: boolean
  /** Hide meetings this many days after they ended; null never hides them */
  hidePastMeetingsDays: number | null
  /** Conversations the user marked as (not) a meeting: meetingOverrides[accountId][token] */
  meetingOverrides: Record<string, Record<string, boolean>>
  /** The user's order of the sidebar categories by account, as category ids */
  categoryOrder: Record<string, string[]>
  /** The user's order of the cards in Today by account, as card ids */
  todayOrder: Record<string, string[]>
  /** collapsed[accountId][categoryId] */
  collapsed: Record<string, Record<string, boolean>>
  sortMode: Record<string, Record<string, SortMode>>
  localCategories: Record<string, LocalCategory[]>
  recentEmojis: string[]
  /** Call devices; null uses the system default */
  microphoneId: string | null
  speakerId: string | null
  cameraId: string | null
  /** Blur the background of our camera in calls */
  backgroundBlur: boolean
  /** The browser's noise suppression on the microphone */
  noiseSuppression: boolean
  /** While muted in a call, holding Space talks */
  pushToTalk: boolean
  /** Show the call options (devices, preview, how to show the call) before starting or joining */
  callSetup: boolean
  /** How a call shows when it starts: the sidebar widget, the call view, or its own window */
  callStartView: 'sidebar' | 'expanded' | 'popout'
  /** Last choices in the call options */
  startWithCamera: boolean
  startMuted: boolean
  /** Calendar: the view, whether the week shows Saturday and Sunday, calendars hidden per account */
  calendarView: 'day' | 'week' | 'month' | 'agenda'
  calendarWeekends: boolean
  /** ISO week numbers in the mini month, the week and the month view */
  calendarWeekNumbers: boolean
  hiddenCalendars: Record<string, string[]>
  /** Hubbub adds invitations from the Nextcloud Mail inbox to the calendar, per account */
  mailInvitations: Record<string, boolean>
  /** Mail messages whose invitations were handled, per account */
  mailInvitesSeen: Record<string, (number | string)[]>
  /** Where invitations come from, per server: Nextcloud Mail, or a mail server directly (IMAP) */
  mailInvitationSource: Record<string, 'nextcloud' | 'imap'>
  /**
   * The Nextcloud Mail folders looked through for invitations, per server and Mail account (by the folder's
   * name); a Mail account left out has its inbox looked through
   */
  mailInvitationMailboxes: Record<string, Record<number, string[]>>
  /** The last check for invitations per server, and what went wrong */
  mailInvitationCheck: Record<string, { at: number; error?: string; added?: number; changed?: number }>
  /** The calendar new events go into, per account (its href) */
  defaultCalendars: Record<string, string>
  /** New events start with a Talk conversation (where the server has Talk); each event can turn it off */
  eventTalk: boolean
  /** Look up places by their address with OpenStreetMap (what's typed then goes to openstreetmap.org) */
  placeLookup: boolean
  /** Where "Open in map" shows an event's place */
  mapService: MapService
  /**
   * What a Nextcloud event deleted in Hubbub becomes: kept in Nextcloud's calendar trash bin (restorable for
   * a while), or deleted for good (taken out of the trash bin straight away)
   */
  deletedEvents: 'trash' | 'forGood'
  /** A strip in the chat sidebar for the next meeting with a call, from 10 minutes before */
  meetingStrip: boolean
  /**
   * Calendars others share with you also remind you, and count in Today, Follow up, the meeting strip, the
   * menu bar and being busy. Off: they only show in the calendar.
   */
  sharedCalendarAlerts: boolean
  /** Focus time: when it is, and what gets through */
  focusBusy: boolean
  focusCalls: boolean
  focusDnd: boolean
  focusQuiet: boolean
  focusQuietFrom: string
  focusQuietTo: string
  focusMentions: boolean
  focusSummary: boolean
  /**
   * Calendars whose meetings turn on focus time ("In meetings"), as the user chose them: on or off by
   * calendar path, per server. A calendar not chosen counts by its kind (lib/focus-calendars.ts).
   */
  focusCalendars: Record<string, Record<string, boolean>>
  /** Opening a meeting's hub makes its notes (from the template "Meeting notes") when it has none */
  meetingNotesAuto: boolean
  /** Meeting notes found or made on this computer: note id by "server|event uid|occurrence" */
  meetingNotes: Record<string, number>
  /** New meeting notes of meetings you organize are shared with everyone invited, to edit */
  meetingNotesEditable: boolean
  /**
   * Meeting notes everyone invited can edit (on) or not, and the shares of them Hubbub made (share id by
   * user), by "server|note id"
   */
  meetingNoteShares: Record<string, { on: boolean; made: Record<string, string> }>
  /** What Hubbub may do with each server's calendars; a server left out has 'full' */
  calendarAccess: Record<string, CalendarAccess>
  /** Event reminders (from Nextcloud, and of the events' own reminders) */
  eventReminders: boolean
  /** Event reminders stay in the Reminders window until handled, or show as a notification only */
  eventReminderStyle: 'window' | 'notification'
  /** Where the Reminders window was moved to; null: the top right corner of the screen */
  remindersPos: { x: number; y: number } | null
  /** What else notifies (lib/notify-kinds.ts): chat messages, invitations from mail, Talk's message
   * reminders, call recordings, and Nextcloud's own notifications of Deck, shares and mentions, and others */
  notifyChat: boolean
  notifyInvitations: boolean
  notifyMessageReminders: boolean
  notifyRecordings: boolean
  notifyDeck: boolean
  notifyShares: boolean
  notifyMentions: boolean
  notifyNextcloud: boolean
  /** The number of unanswered invitations on the calendar switch */
  invitationBadge: boolean
  /** ":-)" becomes 🙂 and ":tada:" 🎉 while typing */
  convertEmoticons: boolean
  /** Ring and show a notification when a call starts in a conversation */
  ringForCalls: boolean
  /** Width of the left sidebar in pixels; null is the default */
  sidebarWidth: number | null
  /** The left sidebar hidden, per part (chat, mail, calendar, …; see lib/sidebar.ts) */
  sidebarHidden: Partial<Record<SidebarPart, boolean>>
  /** Calendar's sidebar: the groups of calendars folded away, per server ('mine', 'shared', …) */
  calendarGroupsFolded: Record<string, string[]>
  /** Previews of the first link in messages, from Nextcloud */
  linkPreviews: boolean
  /** Several pictures sent together in one message: as a grid of tiles, or each a file card */
  groupedPictures: GroupedPictures
  /**
   * Conversations: your own messages on the right ('teams', shown as Standard), or everyone on the left
   * ('standard', shown as Newsgroup, like Mattermost)
   */
  chatLayout: ChatLayout
  /** Conversations: a box around each message, in these colours */
  chatBubbles: boolean
  bubbleTheme: BubbleTheme
  /** Width of the right-hand panel (threads, members, …) in pixels; null is the default */
  rhsWidth: number | null
  /** The folder "Share from Nextcloud Files" opened last, per server */
  filesPickerFolder: Record<string, string>
  /** The language messages were translated to last */
  translateTo: string | null
  /**
   * The AI options for everything Hubbub asks a server's AI, per server: the model, the answer
   * length, … (task inputs many tasks share); one left out is the server's default
   */
  aiOptions: Record<string, Record<string, string | number>>
  /** Conversations joined through their link, per server (Talk drops you from them when you leave) */
  visitedRooms: Record<string, VisitedRoom[]>
  /** What Find channel (Cmd+K) searches besides conversations and people: Nextcloud search providers */
  switcherSearch: string[]
  /** The files you changed lately, in Today */
  todayRecentFiles: boolean
  /** Share your call recordings (and transcripts, summaries) in the chat as soon as they're ready */
  shareRecordings: boolean
  /** The task list new tasks go into, per server (its href) */
  defaultTaskLists: Record<string, string>
  /** Nextcloud dashboard widgets in Today, per server; none chosen shows those of the web dashboard */
  todayWidgets: Record<string, string[]>
  /** Call view: everyone the same size, or the speaker large */
  callLayout: 'grid' | 'speaker'
  /** Call view: where the people go while a shared screen, a whiteboard or the speaker is on the stage */
  callPeople: PeoplePlacement
  /** Call view: your own video as a small floating tile, never, while you share your screen, or always */
  callSelfView: 'off' | 'sharing' | 'always'
  /** The corner of the call the floating self view sits in */
  callSelfViewCorner: Corner
  /** Where your own video is among the others in the grid: the first tile or the last */
  callSelfInGrid: 'first' | 'last'
  /** The corner of the call the speaker box sits in (callPeople 'speaker') */
  callSpeakerCorner: Corner
  /** Your own video is shown mirrored to you, like a mirror (others always see it the right way round) */
  callMirrorSelf: boolean
  /**
   * Where a call's controls show while you're elsewhere in Hubbub: at the bottom of the sidebar, on the left
   * bar above your servers (the sidebar with the dock style), or nowhere
   */
  callControls: CallControls
  /** The call at the bottom of the sidebar: everything (people, devices, sharing), or a compact one */
  callSidebarStyle: 'full' | 'compact'
  /** A small window with the call, on top of other apps, while Hubbub's window with the call isn't in front */
  callMiniWindow: boolean
  /** Where you last put that window on the screen; null puts it in the bottom right corner */
  callMiniPos: { x: number; y: number } | null
  /** Ringing calls, while Hubbub isn't in front: in a window over other apps, or as a notification only */
  incomingCallStyle: 'window' | 'notification'
  /** Where that window was moved to; null: the top right corner of the screen */
  incomingCallPos: { x: number; y: number } | null
  /** The parts of Hubbub switched off in Settings → Features; one left out is on */
  features: Partial<Record<FeatureId, boolean>>
  /** Tasks: by due date, priority, or the order chosen by hand */
  tasksSort: TaskSort
  /** Calendar: tasks with a due date show on their day (off unless switched on) */
  calendarTasks: boolean
  /** The parts the search at the top leaves out (Settings → Search); one left out here is searched */
  searchParts: Partial<Record<SearchPart, boolean>>
  /** Files: a list or a grid of pictures */
  filesLayout: 'list' | 'grid'
  /** Files: the kinds of files opened in the computer's own app rather than in Hubbub (Settings → Desktop) */
  filesOpenOutside: Partial<Record<OpenGroup, boolean>>
  /** Files: for those kinds, the app chosen (an id from the computer's list), else the default app */
  filesOpenWith: Partial<Record<OpenGroup, string>>
  /** Suggested contacts from who sends you mail, per server (off unless switched on) */
  contactSuggestions: Record<string, boolean>
  /** Suggested contacts you said no to, per server (their addresses) */
  dismissedSuggestions: Record<string, string[]>
  /** The filter server (ManageSieve) per server, when not the mail server's own at port 4190 */
  sieveServers: Record<string, { host?: string; port?: number }>
  /** The left bar: the order of the buttons for Chat, Calendar, Contacts, …; ones left out keep their place */
  railOrder: string[]
  /** The left bar: larger buttons */
  railLarge: boolean
  /** The left bar: names under the buttons */
  railLabels: boolean
  /** The left bar with one server: without its icon and the button to add a server */
  railSimple: boolean
  /** The left bar's style: the bar at the far left, or a dock at the bottom of the sidebar */
  railStyle: RailStyle
  /** The bar style: the buttons put under More (parts and shortcuts, as in railOrder) */
  railMore: string[]
  /** Parts that start under More that you placed on the bar or in the dock (see MORE_AT_FIRST) */
  railPlaced: string[]
  /** Where Activity was last, per server: the feed, Follow up or Calls, where its button opens next */
  activityPlace: Record<string, ActivityPlace>
  /** When the Calls view was last looked at, per server (unix time): missed calls since then are counted */
  callsSeen: Record<string, number>
  /** Your shortcuts in the left bar, per server */
  railShortcuts: Record<string, RailShortcut[]>
  /** Where each server's mail rules are kept: through Nextcloud Mail, on the mail server, or whichever works */
  mailRulesVia: Record<string, 'auto' | 'nextcloud' | 'imap'>
  /** Mail: blocked senders (addresses, and "@domain"), per server, with where each block is kept */
  mailBlocked: Record<string, BlockedSender[]>
  /** Mail: the addresses you send from a mail server account (the account's own first), with signatures */
  mailIdentities: Record<string, MailIdentity[]>
  /** Mail: your signatures, by sender address (lower case), with the ones new messages and replies get */
  mailSignatures: Record<string, SignatureSet>
  /** Mail: pictures from the internet are loaded for these senders and domains ("@example.com") */
  mailTrustedImages: string[]
  /** Mail: seconds to take a sent message back (0: sent right away) */
  mailUndoSend: number
  /** Mail: ask for a read receipt on every new message */
  mailReceiptDefault: boolean
  /** Mail: when a message asks for a read receipt, ask you, or never send one */
  mailReceipts: 'ask' | 'never'
  /** Mail: an invitation's mail goes to Trash once you answer it from the mail (yes only, or any answer) */
  mailInviteTrash: InviteTrash
  /** Mail: when an opened message is marked read: right away, after 3 or 10 seconds, or only by hand */
  mailMarkRead: MailMarkRead
  /** Mail: the earlier messages quoted at the end of a reply, folded away (until asked for) or shown */
  mailQuotedText: 'folded' | 'shown'
  /** Mail: the messages of a conversation in the reader, the newest or the oldest on top */
  mailConversationOrder: 'newest' | 'oldest'
  /** Mail in a dark theme: its colours adapted to the dark background, or shown on white as it was sent */
  mailDarkMail: 'adapt' | 'sent'
  /** Mail: messages grouped into conversations in the list */
  mailConversations: boolean
  /** Mail: pictures of senders in the list and the reader, and where they may come from (initials otherwise) */
  mailSenderPictures: { show: boolean; nextcloud: boolean; microsoft: boolean }
  /** Mail: how an unread message shows in the list (always in bold): a dot, a bar at the edge, or bold only */
  mailUnreadStyle: 'dot' | 'bar' | 'bold'
  /** Mail: a conversation opened also unfolds in the list, a line per message (else only in the reader) */
  mailUnfold: boolean
  /** Mail: the list's order, for every folder: newest or oldest on top */
  mailListOrder: 'newest' | 'oldest'
  /** Mail: the list's filters on (Unread, Starred, …), per server, by place (its key without the search) */
  mailListFilters: Record<string, PlaceFilters>
  /** Mail: the folders shown for all accounts at once (Inbox, Sent, …), per server; none when off */
  mailUnified: Record<string, MailFolderRole[]>
  /** Mail: the accounts shown folded in the sidebar (by mail account id, "unified" for All accounts), per server */
  mailCollapsedAccounts: Record<string, string[]>
  /** Mail: names given to mail accounts in Hubbub (shown instead of their address), per server, by mail account id */
  mailAccountNames: Record<string, Record<string, string>>
  /** Mail: accounts added besides each server's own (Gmail, iCloud, any mail server), in order; see lib/mail-added.ts */
  mailAdded: AddedMailAccount[]
  /** Mail: a server's own and Microsoft accounts left out of its All inboxes, per server, by mail account id */
  mailUnifiedSkip: Record<string, string[]>
  /** Mail: write new messages as plain text */
  mailPlainText: boolean
  /** Mail: the font and size (px) new messages, replies and forwards are written in */
  mailFont: FontId
  mailFontSize: number
  /** Mail: new messages (and replies and forwards) open in windows of their own */
  mailComposeWindow: boolean
  /** Files larger than this (MB) are offered as a link instead of attached */
  mailLinkLimitMb: number
  /** How much mail is kept on this computer to read offline: days, all of it, or none */
  mailOfflineKeep: MailOfflineKeep
  /**
   * The app registration in Microsoft Entra that signing in with Microsoft uses (Settings → Microsoft 365):
   * its Application (client) ID and the tenant. Neither is a secret.
   */
  msRegistration: { clientId: string; tenant: string }
  /** Microsoft accounts that answered "Not now" to signing in again for the mailbox's settings (by id) */
  msSignInAgainNotNow: string[]
  /** Days a link to a large file works; 0 for no end */
  mailLinkDays: number
  /** Links to large files get a password */
  mailLinkPassword: boolean
  /** Mail: a desktop notification for new mail in the inbox */
  mailNotify: boolean
  /** Mail: which new mail notifies, per server, by mail account id (all of it when not chosen) */
  mailNotifyAccounts: Record<string, Record<string, MailNotifyChoice>>
  /** Mail: muted conversations, per server, by mail account id (newest first, capped) */
  mailMuted: Record<string, Record<string, MutedThread[]>>
  mailTemplates: MailTemplate[]
  /** Mail: searches kept in the sidebar, per server */
  mailSavedSearches: Record<string, MailSavedSearch[]>
  /** Mail: labels known, per server (mail server accounts; Nextcloud Mail keeps its own) */
  mailLabels: Record<string, string[]>
  /** Mail: label colours by keyword, per server, for a mail server that can't keep them (no METADATA) */
  mailLabelColors: Record<string, Record<string, string>>
  /** Mail: "_" in a mail server's label names shown as spaces ("Project_Y" as "Project Y") */
  mailLabelSpaces: boolean
  /** Mail: the first words of each message in the list: none, one line or two */
  mailPreview: 'off' | 'one' | 'two'
  /** Mail: labels in the list: after the subject, on a row of their own under the preview, or not shown */
  mailLabelsInList: 'subject' | 'row' | 'off'
  /** Mail: the width of the message list */
  mailListWidth: number | null
  /** Mail: where the message read shows: right of the list, below it, or not (it opens in a window of its own) */
  mailReaderPlace: 'right' | 'below' | 'off'
  /** Mail: the height of the message list, with the message below it */
  mailListHeight: number | null
  /** Mail: signing and encrypting new messages by default, per sender address (lower case) */
  mailSecurityDefaults: Record<string, SecurityRequest>
  /** Mail: new messages without a choice for their address: nothing, signed, or also encrypted when they can be */
  mailSecurityAuto: 'none' | 'sign' | 'sign-encrypt'
  /** Mail: where S/MIME is done for a server's Nextcloud Mail accounts: here, or by Nextcloud Mail */
  mailSmimeWhere: Record<string, 'local' | 'server'>
  /** Mail: looking up recipients' OpenPGP keys: never, at their domain (WKD), or also on key servers */
  mailKeyLookup: 'off' | 'wkd' | 'all'
  /** Mail: key servers besides keys.openpgp.org (https:// for VKS, hkps:// for HKP) */
  mailKeyServers: string[]
  /** Mail: a passphrase-protected key being added stays protected (asked for when used) */
  mailKeepPassphrase: boolean
  /** Out of office: what Hubbub set, per server */
  oooPlans: Record<string, OooPlan>
  /** Offered times held in the calendar (tentative), until one is taken or they're old */
  offerHolds: OfferHold[]
  lastAccountId: string | null
  lastRooms: Record<string, string>
  /** Where Settings was left: its page, sub-page and how far down; it opens there again */
  settingsPlace: SettingsPlaceKept | null

  set: (patch: Partial<Omit<PrefsState, 'set'>>) => void
  setCollapsed: (accountId: string, categoryId: string, collapsed: boolean) => void
  setSortMode: (accountId: string, categoryId: string, mode: SortMode) => void
  setLocalCategories: (accountId: string, cats: LocalCategory[]) => void
  setMeetingOverride: (accountId: string, token: string, meeting: boolean | null) => void
  rememberEmoji: (emoji: string) => void
}

export const usePrefs = create<PrefsState>()(
  persist(
    (set) => ({
      theme: 'denim',
      language: 'system',
      notificationsEnabled: true,
      notifySound: true,
      showArchived: false,
      unreadConversations: 'list',
      sendOnCtrlEnter: false,
      collapsedThreads: true,
      hidePastMeetingsDays: 30,
      meetingOverrides: {},
      categoryOrder: {},
      todayOrder: {},
      collapsed: {},
      sortMode: {},
      localCategories: {},
      recentEmojis: ['👍', '✅', '😂', '❤️', '🎉', '👀'],
      microphoneId: null,
      speakerId: null,
      cameraId: null,
      backgroundBlur: false,
      noiseSuppression: true,
      pushToTalk: true,
      callSetup: true,
      callStartView: 'sidebar',
      sidebarWidth: null,
      sidebarHidden: {},
      calendarGroupsFolded: {},
      linkPreviews: true,
      // Everyone starts on the grid, also who used Hubbub before (prefs kept without it take this)
      groupedPictures: 'grid',
      // New users start with Teams' layout; who used Hubbub before keeps theirs (see migrate)
      chatLayout: 'teams',
      chatBubbles: false,
      bubbleTheme: 'blue',
      calendarView: 'week',
      calendarWeekends: false,
      calendarWeekNumbers: false,
      hiddenCalendars: {},
      defaultCalendars: {},
      eventTalk: true,
      placeLookup: false,
      mapService: 'osm',
      deletedEvents: 'trash',
      mailInvitations: {},
      mailInvitesSeen: {},
      mailInvitationSource: {},
      mailInvitationMailboxes: {},
      mailInvitationCheck: {},
      meetingStrip: true,
      sharedCalendarAlerts: false,
      focusBusy: true,
      focusCalls: true,
      focusDnd: true,
      focusQuiet: false,
      focusQuietFrom: '18:00',
      focusQuietTo: '08:00',
      focusMentions: false,
      focusSummary: true,
      focusCalendars: {},
      meetingNotesAuto: false,
      meetingNotes: {},
      meetingNotesEditable: true,
      meetingNoteShares: {},
      calendarAccess: {},
      eventReminders: true,
      eventReminderStyle: 'window',
      remindersPos: null,
      ...NOTIFY_DEFAULTS,
      invitationBadge: true,
      startWithCamera: false,
      startMuted: false,
      ringForCalls: true,
      convertEmoticons: true,
      callLayout: 'grid',
      callPeople: 'below',
      callSelfView: 'sharing',
      callSelfViewCorner: 'bottom-right',
      callSelfInGrid: 'last',
      callSpeakerCorner: 'top-right',
      callMirrorSelf: true,
      callControls: 'sidebar',
      callSidebarStyle: 'compact',
      callMiniWindow: true,
      callMiniPos: null,
      incomingCallStyle: 'window',
      incomingCallPos: null,
      rhsWidth: null,
      filesPickerFolder: {},
      translateTo: null,
      aiOptions: {},
      visitedRooms: {},
      todayWidgets: {},
      defaultTaskLists: {},
      switcherSearch: [],
      todayRecentFiles: true,
      shareRecordings: false,
      features: {},
      searchParts: {},
      tasksSort: 'due',
      calendarTasks: false,
      filesLayout: 'list',
      filesOpenOutside: {},
      filesOpenWith: {},
      contactSuggestions: {},
      dismissedSuggestions: {},
      sieveServers: {},
      mailRulesVia: {},
      mailBlocked: {},
      mailIdentities: {},
      mailSignatures: {},
      mailTrustedImages: [],
      mailUndoSend: 10,
      mailReceiptDefault: false,
      mailReceipts: 'ask',
      mailInviteTrash: 'off',
      mailMarkRead: '3s',
      mailQuotedText: 'folded',
      mailConversationOrder: 'newest',
      mailDarkMail: 'adapt',
      mailConversations: true,
      mailSenderPictures: { show: true, nextcloud: true, microsoft: true },
      mailUnreadStyle: 'dot',
      mailUnfold: true,
      mailListOrder: 'newest',
      mailListFilters: {},
      mailUnified: {},
      mailCollapsedAccounts: {},
      mailAccountNames: {},
      mailAdded: [],
      mailUnifiedSkip: {},
      mailPlainText: false,
      mailFont: DEFAULT_FONT,
      mailFontSize: DEFAULT_SIZE,
      mailComposeWindow: false,
      mailLinkLimitMb: 10,
      mailOfflineKeep: 30,
      msRegistration: { clientId: '', tenant: 'common' },
      msSignInAgainNotNow: [],
      mailLinkDays: 30,
      mailLinkPassword: false,
      mailNotify: true,
      mailNotifyAccounts: {},
      mailMuted: {},
      mailTemplates: [],
      mailSavedSearches: {},
      mailLabels: {},
      mailLabelColors: {},
      mailLabelSpaces: true,
      mailPreview: 'one',
      mailLabelsInList: 'subject',
      mailListWidth: null,
      mailReaderPlace: 'right',
      mailListHeight: null,
      mailSecurityDefaults: {},
      mailSecurityAuto: 'sign',
      mailSmimeWhere: {},
      mailKeyLookup: 'off',
      mailKeyServers: [],
      mailKeepPassphrase: false,
      oooPlans: {},
      offerHolds: [],
      railOrder: [],
      railLarge: false,
      railLabels: true,
      railSimple: false,
      railStyle: 'bar',
      railMore: [],
      railPlaced: [],
      activityPlace: {},
      railShortcuts: {},
      callsSeen: {},
      lastAccountId: null,
      lastRooms: {},
      settingsPlace: null,

      set: (patch) => set(patch),
      setCollapsed: (accountId, categoryId, collapsed) =>
        set((s) => ({
          collapsed: { ...s.collapsed, [accountId]: { ...s.collapsed[accountId], [categoryId]: collapsed } }
        })),
      setSortMode: (accountId, categoryId, mode) =>
        set((s) => ({
          sortMode: { ...s.sortMode, [accountId]: { ...s.sortMode[accountId], [categoryId]: mode } }
        })),
      setLocalCategories: (accountId, cats) =>
        set((s) => ({ localCategories: { ...s.localCategories, [accountId]: cats } })),
      setMeetingOverride: (accountId, token, meeting) =>
        set((s) => {
          const next = { ...s.meetingOverrides[accountId] }
          if (meeting === null) delete next[token]
          else next[token] = meeting
          return { meetingOverrides: { ...s.meetingOverrides, [accountId]: next } }
        }),
      rememberEmoji: (emoji) =>
        set((s) => ({ recentEmojis: [emoji, ...s.recentEmojis.filter((e) => e !== emoji)].slice(0, 6) }))
    }),
    {
      name: 'hubbub-prefs',
      version: 6,
      migrate: (persisted, version) => {
        const prefs = persisted as Partial<PrefsState>
        // Past meetings stayed 3 days by default; now as long as Talk keeps them (about 30 days)
        if (version < 2 && prefs.hidePastMeetingsDays === 3) prefs.hidePastMeetingsDays = 30
        // Hubbub was in English only: it now follows the system's language until one is chosen
        if (version < 3 && !prefs.language) prefs.language = 'system'
        // Marking read got seconds: "when opened" (the old default) becomes 3 seconds; "manually" stays
        if (version < 4) prefs.mailMarkRead = migrateMarkRead(prefs.mailMarkRead)
        // Hiding the people in a call became one of four places for them
        if (version < 5) {
          const old = prefs as { callHidePeople?: boolean }
          if (old.callHidePeople) prefs.callPeople = 'hidden'
          delete old.callHidePeople
        }
        // Your floating video started in the bottom left corner, and now starts in the bottom right; there
        // because it started there, it moves too (one moved to another corner stays)
        if (version < 6 && prefs.callSelfViewCorner === 'bottom-left')
          prefs.callSelfViewCorner = 'bottom-right'
        // The layout used to start as 'standard' (Newsgroup) and is now 'teams': what was kept from before it
        // could be chosen had the old one. (Prefs kept since version 5 always have it.)
        if (!prefs.chatLayout) prefs.chatLayout = 'standard'
        return prefs as PrefsState
      }
    }
  )
)

// The left bar's Calls folded into Activity: an arrangement kept from before keeps its places (see foldCalls)
{
  const folded = foldCalls(usePrefs.getState())
  if (folded) usePrefs.getState().set(folded)
}
