import { FEATURES } from './features'

// Settings' pages and their sections, in the order they show; where the places Settings was opened at
// before went (old links keep working); and what the search at the top of Settings finds: every setting
// by the name it has on its page, with words people may look for it by.

export type SettingsPage =
  | 'accounts'
  | 'features'
  | 'appearance'
  | 'notifications'
  | 'chat'
  | 'mail'
  | 'calendar'
  | 'search'
  | 'ai'
  | 'desktop'
  | 'advanced'
  | 'about'

/** The tabs Settings had before, which other places in Hubbub may still open */
export type LegacyTab = 'display' | 'sidebar' | 'calls' | 'microsoft'

/** Where Settings opens */
export type SettingsTarget = SettingsPage | LegacyTab

export interface SettingsSection {
  id: string
  title: string
}

export interface SettingsPageInfo {
  id: SettingsPage
  label: string
  sections: SettingsSection[]
}

export const SETTINGS_PAGES: SettingsPageInfo[] = [
  {
    id: 'accounts',
    label: 'Accounts',
    sections: [
      { id: 'servers', title: 'Servers' },
      { id: 'mail-accounts', title: 'Mail accounts' },
      { id: 'microsoft', title: 'Microsoft 365 and Outlook.com' },
      { id: 'other-calendars', title: 'Calendars from elsewhere' },
      { id: 'addresses', title: 'Your email addresses' }
    ]
  },
  {
    id: 'features',
    label: 'Features',
    sections: [{ id: 'parts', title: 'Parts of Hubbub' }]
  },
  {
    id: 'appearance',
    label: 'Appearance',
    sections: [
      { id: 'language', title: 'Language' },
      { id: 'theme', title: 'Theme' },
      { id: 'conversations', title: 'Conversations' },
      { id: 'left-bar', title: 'Left bar' },
      { id: 'conversation-list', title: 'Conversation list' }
    ]
  },
  {
    id: 'notifications',
    label: 'Notifications',
    sections: [
      { id: 'out-of-office', title: 'When you’re away' },
      { id: 'desktop', title: 'What notifies you' },
      { id: 'focus', title: 'Focus time' }
    ]
  },
  {
    id: 'chat',
    label: 'Chat and calls',
    sections: [
      { id: 'writing', title: 'Writing messages' },
      { id: 'calls', title: 'Calls' },
      { id: 'devices', title: 'Audio and video' }
    ]
  },
  {
    id: 'mail',
    label: 'Mail',
    sections: [
      { id: 'reading', title: 'Reading' },
      { id: 'writing', title: 'Writing' },
      { id: 'large-files', title: 'Large files' },
      { id: 'invitations', title: 'Invitations' },
      { id: 'rules', title: 'Rules' },
      { id: 'suggestions', title: 'Suggested contacts' },
      { id: 'offline', title: 'Offline' },
      { id: 'security', title: 'Signing and encryption' }
    ]
  },
  {
    id: 'calendar',
    label: 'Calendar',
    sections: [
      { id: 'access', title: 'What Hubbub may do' },
      { id: 'view', title: 'View' },
      { id: 'meetings', title: 'Meetings' }
    ]
  },
  {
    id: 'search',
    label: 'Search',
    sections: [
      { id: 'find-channel', title: 'Find channel' },
      { id: 'top-search', title: 'Search at the top' }
    ]
  },
  {
    id: 'ai',
    label: 'AI',
    sections: [{ id: 'server-ai', title: 'Your server’s AI' }]
  },
  {
    id: 'desktop',
    label: 'Desktop',
    sections: [
      { id: 'startup', title: 'Startup' },
      { id: 'menubar', title: 'Menu bar' },
      { id: 'mail-app', title: 'Mail app' },
      { id: 'spelling', title: 'Spelling' }
    ]
  },
  {
    id: 'advanced',
    label: 'Advanced',
    sections: [
      { id: 'live-updates', title: 'Connection' },
      { id: 'certificates', title: 'Trusted certificates' }
    ]
  },
  {
    id: 'about',
    label: 'About',
    sections: [
      { id: 'version', title: 'Version and updates' },
      { id: 'diagnostics', title: 'Diagnostics' }
    ]
  }
]

/** Where the old tabs went */
const LEGACY: Record<LegacyTab, { page: SettingsPage; section?: string }> = {
  display: { page: 'appearance' },
  sidebar: { page: 'appearance', section: 'conversation-list' },
  calls: { page: 'chat', section: 'calls' },
  microsoft: { page: 'accounts', section: 'microsoft' }
}

const isPage = (id: string): id is SettingsPage => SETTINGS_PAGES.some((p) => p.id === id)

/** The page (and section) to open for a tab, an old tab, or nothing (the first page) */
export function resolveSettingsTarget(
  tab?: string,
  section?: string
): { page: SettingsPage; section?: string } {
  if (tab && isPage(tab)) return { page: tab, ...(section ? { section } : {}) }
  const old = tab ? LEGACY[tab as LegacyTab] : undefined
  if (old) return { page: old.page, ...(section || old.section ? { section: section ?? old.section } : {}) }
  return { page: SETTINGS_PAGES[0].id }
}

export const pageInfo = (id: SettingsPage): SettingsPageInfo => SETTINGS_PAGES.find((p) => p.id === id)!

export interface SettingEntry {
  page: SettingsPage
  section: string
  /** As the setting is named on its page (the start of it, for names that add the server's) */
  title: string
  /** Other words it may be looked for by */
  keywords?: string
  /** What it changes: keys of the preferences, or "where:what" for what's kept elsewhere */
  keys?: string[]
  /** Only on macOS, or only elsewhere */
  platform?: 'mac' | 'other'
}

const e = (
  page: SettingsPage,
  section: string,
  title: string,
  keywords?: string,
  keys?: string[],
  platform?: 'mac' | 'other'
): SettingEntry => ({
  page,
  section,
  title,
  ...(keywords ? { keywords } : {}),
  ...(keys ? { keys } : {}),
  ...(platform ? { platform } : {})
})

export const SETTINGS_INDEX: SettingEntry[] = [
  // Accounts
  e('accounts', 'servers', 'Servers', 'nextcloud add server sign out colour color name url', [
    'server:accounts'
  ]),
  e(
    'accounts',
    'mail-accounts',
    'Mail account',
    'imap smtp mail server incoming outgoing password port nextcloud mail find settings',
    ['mailInvitationSource', 'imap:settings']
  ),
  e(
    'accounts',
    'mail-accounts',
    'Sender addresses and signatures',
    'signature alias identity from reply-to replies',
    ['mailIdentities']
  ),
  e(
    'accounts',
    'microsoft',
    'Microsoft 365 and Outlook.com',
    'outlook exchange office graph entra azure client id tenant hotmail',
    ['microsoft:accounts']
  ),
  e(
    'accounts',
    'other-calendars',
    'Calendars from elsewhere',
    'google icloud caldav ics ical link subscribe busy time outlook',
    ['sources:calendars']
  ),
  e('accounts', 'addresses', 'Your email addresses', 'alias invitations organizer my addresses'),

  // Features
  ...FEATURES.filter((f) => f.id !== 'menubar').map((f) =>
    e('features', 'parts', f.name, `${f.description} part on off turn`, ['features'])
  ),

  // Appearance
  e('appearance', 'language', 'Language', 'språk svenska swedish english locale translation dates times', [
    'language'
  ]),
  e('appearance', 'theme', 'Theme', 'dark light mode colour color match system', ['theme']),
  e('appearance', 'conversations', 'Message layout', 'teams style right left own messages', ['chatLayout']),
  e('appearance', 'conversations', 'Boxes around messages', 'bubbles colours colors box', [
    'chatBubbles',
    'bubbleTheme'
  ]),
  e('appearance', 'conversations', 'Collapsed reply threads', 'threads replies crt', ['collapsedThreads']),
  e('appearance', 'conversations', 'Show link previews', 'url preview unfurl', ['linkPreviews']),
  e('appearance', 'left-bar', 'Larger buttons', 'rail big size', ['railLarge']),
  e('appearance', 'left-bar', 'Names under the buttons', 'rail labels text', ['railLabels']),
  e('appearance', 'left-bar', 'Simple bar for one server', 'rail server icon', ['railSimple']),
  e('appearance', 'left-bar', 'Shortcuts', 'rail links folders pin', ['railShortcuts']),
  e('appearance', 'left-bar', 'Order of the buttons', 'rail drag reset usual order', ['railOrder']),
  e('appearance', 'conversation-list', 'Show archived conversations', 'archive sidebar categories', [
    'showArchived'
  ]),

  // Notifications
  e('notifications', 'out-of-office', 'Out of office', 'vacation holiday absence auto-reply away'),
  e('notifications', 'desktop', 'Desktop notifications', 'messages mentions direct alerts', [
    'notificationsEnabled'
  ]),
  e('notifications', 'desktop', 'Notification sound', 'sound audio silent', ['notifySound']),
  e('notifications', 'desktop', 'Notify me of new mail', 'mail inbox email', ['mailNotify']),
  e('notifications', 'desktop', 'Event reminders', 'calendar alarm reminder', ['eventReminders']),
  e('notifications', 'desktop', 'Ring for incoming calls', 'call ringtone ring', ['ringForCalls']),
  e('notifications', 'desktop', 'Test', 'test notification check'),
  e('notifications', 'focus', 'Focus time', 'vip do not disturb dnd quiet', []),
  e('notifications', 'focus', 'In meetings', 'focus busy calendar', ['focusBusy']),
  e('notifications', 'focus', 'In calls', 'focus', ['focusCalls']),
  e('notifications', 'focus', 'With Do not disturb', 'focus dnd status', ['focusDnd']),
  e('notifications', 'focus', 'Quiet hours', 'focus night evening', [
    'focusQuiet',
    'focusQuietFrom',
    'focusQuietTo'
  ]),
  e('notifications', 'focus', 'Mentions get through', 'focus vip', ['focusMentions']),
  e('notifications', 'focus', 'Sum up when it ends', 'focus summary', ['focusSummary']),

  // Chat and calls
  e('chat', 'writing', 'Send messages on Ctrl/⌘+Enter', 'enter new line send cmd', ['sendOnCtrlEnter']),
  e('chat', 'writing', 'Turn emoticons into emoji', 'smileys emoji :-)', ['convertEmoticons']),
  e('chat', 'calls', 'Show call options before a call', 'preview devices check', ['callSetup']),
  e('chat', 'calls', 'Show calls', 'sidebar window pop out popout', ['callStartView']),
  e('chat', 'calls', 'Share recordings in the chat', 'recording transcript summary', ['shareRecordings']),
  e('chat', 'devices', 'Microphone', 'mic input audio device', ['microphoneId']),
  e('chat', 'devices', 'Camera', 'video webcam device', ['cameraId']),
  e('chat', 'devices', 'Speaker', 'output headphones audio device', ['speakerId']),
  e('chat', 'devices', 'Blur my background', 'background blur camera', ['backgroundBlur']),
  e('chat', 'devices', 'Noise suppression', 'microphone noise filter', ['noiseSuppression']),
  e('chat', 'devices', 'Push to talk', 'space mute', ['pushToTalk']),

  // Mail
  e('mail', 'reading', 'Mark messages read when opened', 'unread read', ['mailMarkRead']),
  e('mail', 'reading', 'Group messages into conversations', 'threads threading', ['mailConversations']),
  e('mail', 'reading', 'Pictures from the internet', 'images remote content trusted senders tracking', [
    'mailTrustedImages'
  ]),
  e('mail', 'writing', 'Write in plain text', 'html formatting', ['mailPlainText']),
  e('mail', 'writing', 'Time to take back a sent message', 'undo send delay', ['mailUndoSend']),
  e('mail', 'writing', 'Templates', 'canned responses', ['mailTemplates']),
  e('mail', 'writing', 'Ask for read receipts', 'mdn receipt', ['mailReceiptDefault']),
  e('mail', 'writing', 'When a message asks for a read receipt', 'mdn receipt', ['mailReceipts']),
  e('mail', 'large-files', 'Large files as links', 'attachments size share link', ['mailLinkLimitMb']),
  e('mail', 'large-files', 'Links to large files work for', 'expire days attachments', ['mailLinkDays']),
  e('mail', 'large-files', 'Protect links to large files with a password', 'password attachments share', [
    'mailLinkPassword'
  ]),
  e(
    'mail',
    'invitations',
    'Invitations from mail',
    'imip meeting teams outlook google calendar folders check',
    ['mailInvitations', 'mailInvitationMailboxes', 'imap:folders']
  ),
  e('mail', 'invitations', 'After answering an invitation in a mail', 'trash delete invitation', [
    'mailInviteTrash'
  ]),
  e('mail', 'rules', 'Mail rules', 'filters sieve managesieve sort move vacation', [
    'mailRulesVia',
    'sieveServers'
  ]),
  e('mail', 'suggestions', 'Suggested contacts from mail', 'contacts address book senders', [
    'contactSuggestions'
  ]),
  e('mail', 'offline', 'Keep mail for offline reading', 'offline days cache storage', ['mailOfflineKeep']),
  e('mail', 'offline', 'Kept on this computer', 'clear offline data storage space'),
  e(
    'mail',
    'security',
    'Signing and encryption',
    'openpgp pgp gpg s/mime smime keys certificates encrypt sign',
    ['mailSecurityDefaults', 'keys:store']
  ),
  e('mail', 'security', 'New messages', 'sign encrypt default pgp smime', ['mailSecurityAuto']),
  e('mail', 'security', 'Keep passphrases on keys you add', 'passphrase password key', [
    'mailKeepPassphrase'
  ]),
  e('mail', 'security', 'Passphrases given', 'forget passphrase'),
  e('mail', 'security', 'S/MIME with Nextcloud Mail', 'smime certificate server', ['mailSmimeWhere']),
  e('mail', 'security', 'Look up other people’s keys', 'wkd key server keyserver openpgp', [
    'mailKeyLookup',
    'mailKeyServers'
  ]),

  // Calendar
  e('calendar', 'access', 'Calendar', 'view only change answer off access permissions', ['calendarAccess']),
  e('calendar', 'access', 'Default calendar for new events', 'new event calendar', ['defaultCalendars']),
  e('calendar', 'view', 'Show week numbers', 'week number iso', ['calendarWeekNumbers']),
  e('calendar', 'view', 'Show weekends in the week view', 'saturday sunday', ['calendarWeekends']),
  e('calendar', 'view', 'Show tasks with a due date', 'tasks todo due', ['calendarTasks']),
  e('calendar', 'view', 'Count unanswered invitations', 'badge invitations', ['invitationBadge']),
  e('calendar', 'meetings', 'Next meeting in the chat sidebar', 'join meeting strip', ['meetingStrip']),
  e('calendar', 'meetings', 'Create meeting notes automatically', 'notes meeting hub', ['meetingNotesAuto']),
  e('calendar', 'meetings', 'Let everyone invited edit the notes', 'meeting notes share edit', [
    'meetingNotesEditable'
  ]),

  // Search
  e(
    'search',
    'find-channel',
    'Find channel also finds',
    'cmd+k ctrl+k ⌘k quick switcher jump conversations files',
    ['switcherSearch']
  ),
  e('search', 'top-search', 'Search at the top', 'search messages mail files events contacts notes tasks', [
    'searchParts'
  ]),

  // AI
  e('ai', 'server-ai', 'Your server’s AI', 'assistant model openai tokens answer length llm', ['aiOptions']),

  // Desktop
  e('desktop', 'startup', 'Start Hubbub when you log in', 'login startup autostart boot', [
    'desktop:openAtLogin'
  ]),
  e(
    'desktop',
    'startup',
    'Keep running in the background',
    'tray close window background',
    ['desktop:runInBackground'],
    'other'
  ),
  e('desktop', 'menubar', 'Menu bar icon', 'tray menubar status icon next meeting', ['features']),
  e('desktop', 'mail-app', 'Hubbub as your mail app', 'mailto default email app links', ['mailto:handler']),
  e('desktop', 'spelling', 'Check spelling', 'spell checker spellcheck dictionary', ['desktop:spellcheck']),

  // Advanced
  e('advanced', 'live-updates', 'Live updates', 'push notify_push server'),
  e('advanced', 'certificates', 'Trusted certificates', 'self-signed tls ssl certificate security', [
    'certs:trusted'
  ]),

  // About
  e('about', 'version', 'Hubbub', 'version check for updates update download restart'),
  e('about', 'version', 'Source code', 'github license open source'),
  e('about', 'diagnostics', 'Export diagnostics', 'problem report bug support crash error log file'),
  e('about', 'diagnostics', 'Log', 'open log folder logs crash error problem')
]

/** Lower case, without accents, with plain quotes: as typed */
const norm = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’‘]/g, "'").toLowerCase()

/**
 * The settings for what's typed: each word must be in the name, the words it may be looked for by, or its
 * section's or page's name. Names that start with what's typed come first, then names that hold every
 * word, then the rest, each in the order of Settings.
 */
export function searchSettings(query: string, isMac: boolean, index = SETTINGS_INDEX): SettingEntry[] {
  const q = norm(query.trim())
  if (!q) return []
  const words = q.split(/\s+/)
  const scored: { entry: SettingEntry; score: number; at: number }[] = []
  index.forEach((entry, at) => {
    if (entry.platform === (isMac ? 'other' : 'mac')) return
    const page = pageInfo(entry.page)
    const section = page.sections.find((s) => s.id === entry.section)
    const title = norm(entry.title)
    const all = [title, norm(entry.keywords ?? ''), norm(section?.title ?? ''), norm(page.label)].join(' ')
    if (!words.every((w) => all.includes(w))) return
    const score = title.startsWith(q) ? 0 : words.every((w) => title.includes(w)) ? 1 : 2
    scored.push({ entry, score, at })
  })
  return scored.sort((a, b) => a.score - b.score || a.at - b.at).map((s) => s.entry)
}
