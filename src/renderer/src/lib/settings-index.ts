import type { ParseKeys } from 'i18next'
import { i18next } from '@renderer/i18n'
import { FEATURES } from './features'

// Settings' pages and their sections, in the order they show; the groups the pages are listed in, and the
// sub-pages the larger pages are split into (each a few of the page's sections); where the places Settings
// was opened at before went (old links keep working); and what the search at the top of Settings finds:
// every setting by the name it has on its page, with words people may look for it by.
//
// Names are kept as keys of settings.json and translated when shown or searched, never here. The search
// looks in the language of the window and in English, so "dark" finds Theme in Swedish too; each
// language has its own words to look for a setting by (settings:index.<setting>).

/** A string of settings.json */
export type SettingsKey = ParseKeys<'settings'>

export type SettingsPage =
  | 'accounts'
  | 'features'
  | 'appearance'
  | 'notifications'
  | 'chat'
  | 'mail'
  | 'calendar'
  | 'files'
  | 'search'
  | 'ai'
  | 'desktop'
  | 'advanced'
  | 'microsoft'
  | 'about'

/** The tabs Settings had before, which other places in Hubbub may still open */
export type LegacyTab = 'display' | 'sidebar' | 'calls' | 'microsoft'

/** Where Settings opens */
export type SettingsTarget = SettingsPage | LegacyTab

export interface SettingsSection {
  id: string
  /** Its heading (a key) */
  title: SettingsKey
}

/** A part of a larger page, listed under it: some of the page's sections, shown on their own */
export interface SettingsSubPage {
  id: string
  /** Its name in the list of pages and as its title (a key) */
  label: SettingsKey
  /** The page's sections it holds, by id */
  sections: string[]
}

export interface SettingsPageInfo {
  id: SettingsPage
  /** Its name in the list of pages (a key) */
  label: SettingsKey
  sections: SettingsSection[]
  /** Its sub-pages, when it's split into them; each of its sections is in one */
  subPages?: SettingsSubPage[]
}

/** A heading in the list of pages, with the pages under it */
export interface SettingsGroup {
  id: string
  label: SettingsKey
  pages: SettingsPage[]
}

/** The list of pages: under these headings, in this order */
export const SETTINGS_GROUPS: SettingsGroup[] = [
  { id: 'accounts', label: 'nav.groups.accounts', pages: ['accounts', 'microsoft'] },
  {
    id: 'general',
    label: 'nav.groups.general',
    pages: ['appearance', 'notifications', 'features', 'search']
  },
  { id: 'apps', label: 'nav.groups.apps', pages: ['chat', 'mail', 'calendar', 'files', 'ai'] },
  { id: 'system', label: 'nav.groups.system', pages: ['desktop', 'advanced', 'about'] }
]

export const SETTINGS_PAGES: SettingsPageInfo[] = [
  {
    id: 'accounts',
    label: 'nav.accounts',
    sections: [{ id: 'servers', title: 'sections.accounts.servers' }]
  },
  {
    id: 'features',
    label: 'nav.features',
    sections: [{ id: 'parts', title: 'sections.features.parts' }]
  },
  {
    id: 'appearance',
    label: 'nav.appearance',
    sections: [
      { id: 'language', title: 'sections.appearance.language' },
      { id: 'theme', title: 'sections.appearance.theme' },
      { id: 'conversations', title: 'sections.appearance.conversations' },
      { id: 'left-bar', title: 'sections.appearance.left-bar' },
      { id: 'conversation-list', title: 'sections.appearance.conversation-list' }
    ],
    subPages: [
      { id: 'theme', label: 'nav.sub.appearance.theme', sections: ['language', 'theme'] },
      { id: 'conversations', label: 'nav.sub.appearance.conversations', sections: ['conversations'] },
      { id: 'left-bar', label: 'nav.sub.appearance.left-bar', sections: ['left-bar', 'conversation-list'] }
    ]
  },
  {
    id: 'notifications',
    label: 'nav.notifications',
    sections: [
      { id: 'out-of-office', title: 'sections.notifications.out-of-office' },
      { id: 'desktop', title: 'sections.notifications.desktop' },
      { id: 'kinds', title: 'notify.sections.kinds' },
      { id: 'focus', title: 'sections.notifications.focus' }
    ],
    subPages: [
      { id: 'general', label: 'nav.sub.notifications.general', sections: ['desktop'] },
      { id: 'kinds', label: 'nav.sub.notifications.kinds', sections: ['kinds'] },
      { id: 'focus', label: 'nav.sub.notifications.focus', sections: ['focus'] },
      { id: 'away', label: 'nav.sub.notifications.away', sections: ['out-of-office'] }
    ]
  },
  {
    id: 'chat',
    label: 'nav.chat',
    sections: [
      { id: 'writing', title: 'sections.chat.writing' },
      { id: 'sidebar', title: 'sections.chat.sidebar' },
      { id: 'calls', title: 'sections.chat.calls' },
      { id: 'call-view', title: 'sections.chat.call-view' },
      { id: 'during-call', title: 'sections.chat.during-call' },
      { id: 'devices', title: 'sections.chat.devices' }
    ],
    subPages: [
      { id: 'writing', label: 'nav.sub.chat.writing', sections: ['writing'] },
      { id: 'sidebar', label: 'nav.sub.chat.sidebar', sections: ['sidebar'] },
      { id: 'calls', label: 'nav.sub.chat.calls', sections: ['calls', 'call-view', 'during-call'] },
      { id: 'devices', label: 'nav.sub.chat.devices', sections: ['devices'] }
    ]
  },
  {
    id: 'mail',
    label: 'nav.mail',
    sections: [
      { id: 'mail-accounts', title: 'sections.mail.mail-accounts' },
      { id: 'account', title: 'settingsTidy.sections.account' },
      { id: 'reading', title: 'sections.mail.reading' },
      { id: 'writing', title: 'sections.mail.writing' },
      { id: 'signatures', title: 'sections.mail.signatures' },
      { id: 'labels', title: 'sections.mail.labels' },
      { id: 'large-files', title: 'sections.mail.large-files' },
      { id: 'invitations', title: 'sections.mail.invitations' },
      { id: 'rules', title: 'sections.mail.rules' },
      { id: 'blocked', title: 'sections.mail.blocked' },
      { id: 'suggestions', title: 'sections.mail.suggestions' },
      { id: 'offline', title: 'sections.mail.offline' },
      { id: 'security', title: 'sections.mail.security' }
    ],
    subPages: [
      { id: 'account', label: 'nav.sub.mail.account', sections: ['mail-accounts', 'account'] },
      { id: 'reading', label: 'nav.sub.mail.reading', sections: ['reading'] },
      { id: 'writing', label: 'nav.sub.mail.writing', sections: ['writing', 'large-files'] },
      { id: 'signatures', label: 'nav.sub.mail.signatures', sections: ['signatures'] },
      { id: 'labels', label: 'nav.sub.mail.labels', sections: ['labels'] },
      {
        id: 'invitations',
        label: 'nav.sub.mail.invitations',
        sections: ['invitations', 'rules', 'blocked', 'suggestions']
      },
      { id: 'offline', label: 'nav.sub.mail.offline', sections: ['offline', 'security'] }
    ]
  },
  {
    id: 'calendar',
    label: 'nav.calendar',
    sections: [
      { id: 'access', title: 'sections.calendar.access' },
      { id: 'other-calendars', title: 'settingsTidy.sections.otherCalendars' },
      { id: 'view', title: 'sections.calendar.view' },
      { id: 'tasks', title: 'settingsTidy.sections.tasks' },
      { id: 'meetings', title: 'sections.calendar.meetings' },
      { id: 'places', title: 'sections.calendar.places' },
      { id: 'addresses', title: 'settingsTidy.sections.addresses' }
    ],
    subPages: [
      {
        id: 'calendars',
        label: 'nav.sub.calendar.calendars',
        sections: ['access', 'other-calendars', 'addresses']
      },
      { id: 'view', label: 'nav.sub.calendar.view', sections: ['view', 'tasks'] },
      { id: 'meetings', label: 'nav.sub.calendar.meetings', sections: ['meetings'] },
      { id: 'places', label: 'nav.sub.calendar.places', sections: ['places'] }
    ]
  },
  {
    id: 'files',
    label: 'settingsTidy.nav.files',
    sections: [{ id: 'open', title: 'filesOpen.section' }]
  },
  {
    id: 'search',
    label: 'nav.search',
    sections: [
      { id: 'find-channel', title: 'sections.search.find-channel' },
      { id: 'top-search', title: 'sections.search.top-search' }
    ]
  },
  {
    id: 'ai',
    label: 'nav.ai',
    sections: [{ id: 'server-ai', title: 'sections.ai.server-ai' }]
  },
  {
    id: 'desktop',
    label: 'nav.desktop',
    sections: [
      { id: 'startup', title: 'sections.desktop.startup' },
      { id: 'menubar', title: 'sections.desktop.menubar' },
      { id: 'mail-app', title: 'sections.desktop.mail-app' },
      { id: 'spelling', title: 'sections.desktop.spelling' }
    ]
  },
  {
    id: 'advanced',
    label: 'nav.advanced',
    sections: [
      { id: 'live-updates', title: 'sections.advanced.live-updates' },
      { id: 'certificates', title: 'sections.advanced.certificates' }
    ]
  },
  {
    id: 'microsoft',
    label: 'nav.microsoft',
    sections: [
      { id: 'registration', title: 'sections.microsoft.registration' },
      { id: 'sign-in', title: 'sections.microsoft.sign-in' },
      { id: 'signed-in', title: 'sections.microsoft.signed-in' }
    ]
  },
  {
    id: 'about',
    label: 'nav.about',
    sections: [
      { id: 'version', title: 'sections.about.version' },
      { id: 'diagnostics', title: 'sections.about.diagnostics' }
    ]
  }
]

/** Where the old tabs went */
const LEGACY: Record<LegacyTab, { page: SettingsPage; section?: string }> = {
  display: { page: 'appearance' },
  sidebar: { page: 'appearance', section: 'conversation-list' },
  calls: { page: 'chat', section: 'calls' },
  microsoft: { page: 'microsoft' }
}

/** Where sections moved to from the page they were on before ("page#section") */
const MOVED: Record<string, { page: SettingsPage; section: string }> = {
  'accounts#mail-accounts': { page: 'mail', section: 'account' },
  'accounts#other-calendars': { page: 'calendar', section: 'other-calendars' },
  'accounts#addresses': { page: 'calendar', section: 'addresses' },
  'desktop#files': { page: 'files', section: 'open' }
}

const isPage = (id: string): id is SettingsPage => SETTINGS_PAGES.some((p) => p.id === id)

/** The page (and section) to open for a tab, an old tab, or nothing (the first page); a moved section where it went */
export function resolveSettingsTarget(
  tab?: string,
  section?: string
): { page: SettingsPage; section?: string } {
  const old = tab && !isPage(tab) ? LEGACY[tab as LegacyTab] : undefined
  const page = tab && isPage(tab) ? tab : old?.page
  if (!page) return { page: SETTINGS_PAGES[0].id }
  const at = section ?? old?.section
  return MOVED[`${page}#${at}`] ?? { page, ...(at ? { section: at } : {}) }
}

export const pageInfo = (id: SettingsPage): SettingsPageInfo => SETTINGS_PAGES.find((p) => p.id === id)!

export interface SettingEntry {
  page: SettingsPage
  section: string
  /** The key of its name as on its page (the start of it, for names that add the server's) */
  title: SettingsKey
  /** Keys of other words it may be looked for by */
  words: SettingsKey[]
  /** What it changes: keys of the preferences, or "where:what" for what's kept elsewhere */
  keys?: string[]
  /** Only on macOS, or only elsewhere */
  platform?: 'mac' | 'other'
}

const e = (
  page: SettingsPage,
  section: string,
  title: SettingsKey,
  words: SettingsKey[],
  keys?: string[],
  platform?: 'mac' | 'other'
): SettingEntry => ({
  page,
  section,
  title,
  words,
  ...(keys ? { keys } : {}),
  ...(platform ? { platform } : {})
})

export const SETTINGS_INDEX: SettingEntry[] = [
  // Accounts
  e('accounts', 'servers', 'sections.accounts.servers', ['index.servers'], ['server:accounts']),

  // Microsoft 365
  e(
    'microsoft',
    'registration',
    'sections.microsoft.registration',
    ['index.msRegistration'],
    ['msRegistration']
  ),
  e('microsoft', 'sign-in', 'sections.microsoft.sign-in', ['index.microsoft'], ['microsoft:accounts']),
  e('microsoft', 'signed-in', 'sections.microsoft.signed-in', ['index.msAccounts']),

  // Features
  ...FEATURES.filter((f) => f.id !== 'menubar').map((f) =>
    e(
      'features',
      'parts',
      `features.${f.id}.name`,
      [`features.${f.id}.description`, 'index.featureWords'],
      ['features']
    )
  ),

  // Appearance
  e('appearance', 'language', 'sections.appearance.language', ['index.language'], ['language']),
  e('appearance', 'theme', 'sections.appearance.theme', ['index.theme'], ['theme']),
  e('appearance', 'conversations', 'chatLayout.layout.title', ['index.chatLayout'], ['chatLayout']),
  e(
    'appearance',
    'conversations',
    'chatLayout.bubbles.title',
    ['index.chatBubbles'],
    ['chatBubbles', 'bubbleTheme']
  ),
  e(
    'appearance',
    'conversations',
    'appearance.collapsedThreads.title',
    ['index.collapsedThreads'],
    ['collapsedThreads']
  ),
  e('appearance', 'conversations', 'appearance.linkPreviews.title', ['index.linkPreviews'], ['linkPreviews']),
  e(
    'appearance',
    'conversations',
    'appearance.groupedPictures.title',
    ['index.groupedPictures'],
    ['groupedPictures']
  ),
  e('appearance', 'left-bar', 'appearance.railLarge.title', ['index.railLarge'], ['railLarge']),
  e('appearance', 'left-bar', 'appearance.railLabels.title', ['index.railLabels'], ['railLabels']),
  e('appearance', 'left-bar', 'appearance.railSimple.title', ['index.railSimple'], ['railSimple']),
  e('appearance', 'left-bar', 'appearance.railStyle.title', ['index.railStyle'], ['railStyle']),
  e('appearance', 'left-bar', 'appearance.railList.barTitle', ['index.railMore'], ['railMore']),
  e('appearance', 'left-bar', 'appearance.shortcuts.title', ['index.railShortcuts'], ['railShortcuts']),
  e('appearance', 'left-bar', 'appearance.railOrder.title', ['index.railOrder'], ['railOrder']),
  e(
    'appearance',
    'conversation-list',
    'appearance.showArchived.title',
    ['index.showArchived'],
    ['showArchived']
  ),

  // Notifications
  e('notifications', 'out-of-office', 'notifications.outOfOffice.title', ['index.outOfOffice']),
  e(
    'notifications',
    'desktop',
    'notifications.desktop.title',
    ['index.desktopNotifications'],
    ['notificationsEnabled']
  ),
  e('notifications', 'desktop', 'notifications.sound.title', ['index.notifySound'], ['notifySound']),
  e('notifications', 'kinds', 'notify.sections.kinds', ['notify.index.kinds'], []),
  e('notifications', 'kinds', 'notify.kinds.chat.title', ['notify.index.chat'], ['notifyChat']),
  e('notifications', 'kinds', 'notify.kinds.calls.title', ['index.ringForCalls'], ['ringForCalls']),
  e('notifications', 'kinds', 'notify.callStyle.title', ['notify.index.callStyle'], ['incomingCallStyle']),
  e(
    'notifications',
    'kinds',
    'notify.kinds.mail.title',
    ['index.mailNotify', 'notify.index.mail'],
    ['mailNotify']
  ),
  e(
    'notifications',
    'kinds',
    'notify.mailAccounts.title',
    ['notify.index.mailAccounts'],
    ['mailNotifyAccounts']
  ),
  e('notifications', 'kinds', 'notify.kinds.events.title', ['index.eventReminders'], ['eventReminders']),
  e(
    'notifications',
    'kinds',
    'notify.reminderStyle.title',
    ['notify.index.reminderStyle'],
    ['eventReminderStyle']
  ),
  e(
    'notifications',
    'kinds',
    'notify.kinds.invitations.title',
    ['notify.index.invitations'],
    ['notifyInvitations']
  ),
  e(
    'notifications',
    'kinds',
    'notify.kinds.messageReminders.title',
    ['notify.index.messageReminders'],
    ['notifyMessageReminders']
  ),
  e(
    'notifications',
    'kinds',
    'notify.kinds.recordings.title',
    ['notify.index.recordings'],
    ['notifyRecordings']
  ),
  e('notifications', 'kinds', 'notify.kinds.deck.title', ['notify.index.deck'], ['notifyDeck']),
  e('notifications', 'kinds', 'notify.kinds.shares.title', ['notify.index.shares'], ['notifyShares']),
  e('notifications', 'kinds', 'notify.kinds.mentions.title', ['notify.index.mentions'], ['notifyMentions']),
  e(
    'notifications',
    'kinds',
    'notify.kinds.nextcloud.title',
    ['notify.index.nextcloud'],
    ['notifyNextcloud']
  ),
  e('notifications', 'desktop', 'notifications.test.title', ['index.testNotification']),
  e('notifications', 'focus', 'sections.notifications.focus', ['index.focusTime'], []),
  e('notifications', 'focus', 'focus.busy.title', ['index.focusBusy'], ['focusBusy']),
  e('notifications', 'focus', 'focus.calendars.title', ['index.focusCalendars'], ['focusCalendars']),
  e('notifications', 'focus', 'focus.calls', ['index.focusCalls'], ['focusCalls']),
  e('notifications', 'focus', 'focus.dnd.title', ['index.focusDnd'], ['focusDnd']),
  e(
    'notifications',
    'focus',
    'focus.quiet.title',
    ['index.focusQuiet'],
    ['focusQuiet', 'focusQuietFrom', 'focusQuietTo']
  ),
  e('notifications', 'focus', 'focus.mentions.title', ['index.focusMentions'], ['focusMentions']),
  e('notifications', 'focus', 'focus.summary.title', ['index.focusSummary'], ['focusSummary']),

  // Chat and calls
  e('chat', 'writing', 'chat.sendOnCtrlEnter.title', ['index.sendOnCtrlEnter'], ['sendOnCtrlEnter']),
  e('chat', 'writing', 'chat.convertEmoticons.title', ['index.convertEmoticons'], ['convertEmoticons']),
  e(
    'chat',
    'sidebar',
    'chat.unreadConversations.title',
    ['index.unreadConversations'],
    ['unreadConversations']
  ),
  e('chat', 'calls', 'chat.callSetup.title', ['index.callSetup'], ['callSetup']),
  e('chat', 'calls', 'chat.callStartView.title', ['index.callStartView'], ['callStartView']),
  e('chat', 'calls', 'chat.shareRecordings.title', ['index.shareRecordings'], ['shareRecordings']),
  e('chat', 'call-view', 'callsUx.selfInGrid.title', ['callsUx.index.selfInGrid'], ['callSelfInGrid']),
  e('chat', 'call-view', 'callsUx.selfView.title', ['callsUx.index.selfView'], ['callSelfView']),
  e('chat', 'call-view', 'callsUx.corner.title', ['callsUx.index.corner'], ['callSelfViewCorner']),
  e('chat', 'call-view', 'callsUx.mirror.title', ['callsUx.index.mirror'], ['callMirrorSelf']),
  e('chat', 'during-call', 'callsUx.controls.title', ['callsUx.index.controls'], ['callControls']),
  e(
    'chat',
    'during-call',
    'callsUx.sidebarStyle.title',
    ['callsUx.index.sidebarStyle'],
    ['callSidebarStyle']
  ),
  e('chat', 'during-call', 'callsUx.mini.title', ['callsUx.index.mini'], ['callMiniWindow']),
  e('chat', 'devices', 'chat.microphone', ['index.microphone'], ['microphoneId']),
  e('chat', 'devices', 'chat.camera', ['index.camera'], ['cameraId']),
  e('chat', 'devices', 'chat.speaker', ['index.speaker'], ['speakerId']),
  e('chat', 'devices', 'chat.backgroundBlur.title', ['index.backgroundBlur'], ['backgroundBlur']),
  e('chat', 'devices', 'chat.noiseSuppression.title', ['index.noiseSuppression'], ['noiseSuppression']),
  e('chat', 'devices', 'chat.pushToTalk.title', ['index.pushToTalk'], ['pushToTalk']),

  // Mail
  e(
    'mail',
    'account',
    'accounts.mail.account',
    ['index.mailAccount'],
    ['mailInvitationSource', 'imap:settings']
  ),
  e('mail', 'account', 'mailPrefs.identities.title', ['index.senders'], ['mailIdentities']),
  e('mail', 'mail-accounts', 'mailList.name.title', ['index.mailAccountNames'], ['mailAccountNames']),
  e(
    'mail',
    'mail-accounts',
    'sections.mail.mail-accounts',
    ['index.mailAdded'],
    ['mailAdded', 'mailUnifiedSkip']
  ),
  e('mail', 'account', 'mailQuota.title', ['index.mailQuota']),
  e(
    'mail',
    'reading',
    'mailLayout.place.title',
    ['index.mailReaderPlace'],
    ['mailReaderPlace', 'mailListHeight']
  ),
  e('mail', 'reading', 'mailFb.markRead.title', ['index.mailMarkRead'], ['mailMarkRead']),
  e('mail', 'reading', 'openwith.quoted.title', ['openwith.quoted.index'], ['mailQuotedText']),
  e('mail', 'reading', 'mailRead.order.title', ['mailRead.order.index'], ['mailConversationOrder']),
  e('mail', 'reading', 'mailRead.dark.title', ['mailRead.dark.index'], ['mailDarkMail']),
  e('mail', 'reading', 'mailPrefs.conversations.title', ['index.mailConversations'], ['mailConversations']),
  e('mail', 'reading', 'mailPrefs.pictures.title', ['index.mailTrustedImages'], ['mailTrustedImages']),
  e('mail', 'reading', 'mailPrefs.unified.title', ['index.mailUnified'], ['mailUnified']),
  e('mail', 'reading', 'mailList.unread.title', ['index.mailUnreadStyle'], ['mailUnreadStyle']),
  e('mail', 'reading', 'mailList.unfold.title', ['index.mailUnfold'], ['mailUnfold']),
  e('mail', 'reading', 'mailList.pictures.title', ['index.mailSenderPictures'], ['mailSenderPictures']),
  e('mail', 'reading', 'mailList.preview.title', ['index.mailPreview'], ['mailPreview']),
  e('mail', 'reading', 'mailList.labelsAt.title', ['index.mailLabelsInList'], ['mailLabelsInList']),
  e('mail', 'labels', 'sections.mail.labels', ['index.mailLabels'], ['mailLabels', 'mailLabelColors']),
  e('mail', 'labels', 'mailLabels.spaces.title', ['mailLabels.spaces.index'], ['mailLabelSpaces']),
  e('mail', 'writing', 'mailPrefs.plainText.title', ['index.mailPlainText'], ['mailPlainText']),
  e('mail', 'writing', 'mailPrefs.font.title', ['index.mailFont'], ['mailFont', 'mailFontSize']),
  e('mail', 'writing', 'mailRead.window.title', ['mailRead.window.index'], ['mailComposeWindow']),
  e(
    'mail',
    'signatures',
    'sections.mail.signatures',
    ['mailRead.signatures.index', 'index.senders'],
    ['mailSignatures']
  ),
  e('mail', 'writing', 'mailPrefs.undoSend.title', ['index.mailUndoSend'], ['mailUndoSend']),
  e('mail', 'writing', 'mailPrefs.templates.title', ['index.mailTemplates'], ['mailTemplates']),
  e('mail', 'writing', 'mailPrefs.receipts.ask.title', ['index.mailReceiptDefault'], ['mailReceiptDefault']),
  e('mail', 'writing', 'mailPrefs.receipts.whenAsked.title', ['index.mailReceipts'], ['mailReceipts']),
  e('mail', 'large-files', 'mailPrefs.largeFiles.title', ['index.mailLinkLimit'], ['mailLinkLimitMb']),
  e('mail', 'large-files', 'mailPrefs.largeFiles.days.title', ['index.mailLinkDays'], ['mailLinkDays']),
  e(
    'mail',
    'large-files',
    'mailPrefs.largeFiles.password.title',
    ['index.mailLinkPassword'],
    ['mailLinkPassword']
  ),
  e(
    'mail',
    'invitations',
    'invitations.title',
    ['index.mailInvitations'],
    ['mailInvitations', 'mailInvitationMailboxes', 'imap:folders']
  ),
  e('mail', 'invitations', 'mailPrefs.inviteTrash.title', ['index.mailInviteTrash'], ['mailInviteTrash']),
  e('mail', 'rules', 'mailFilters.title', ['index.mailRules'], ['mailRulesVia', 'sieveServers']),
  e('mail', 'blocked', 'sections.mail.blocked', ['index.mailBlocked'], ['mailBlocked']),
  e('mail', 'suggestions', 'mail.suggestions.title', ['index.contactSuggestions'], ['contactSuggestions']),
  e('mail', 'offline', 'offlineMail.keep.title', ['index.mailOfflineKeep'], ['mailOfflineKeep']),
  e('mail', 'offline', 'offlineMail.kept.title', ['index.mailOfflineData']),
  e(
    'mail',
    'security',
    'sections.mail.security',
    ['index.mailSecurity'],
    ['mailSecurityDefaults', 'keys:store']
  ),
  e('mail', 'security', 'mailKeysMore.newMessages.title', ['index.mailSecurityAuto'], ['mailSecurityAuto']),
  e(
    'mail',
    'security',
    'mailKeysMore.keepPassphrase.title',
    ['index.mailKeepPassphrase'],
    ['mailKeepPassphrase']
  ),
  e('mail', 'security', 'mailKeysMore.passphrasesGiven.title', ['index.passphrasesGiven']),
  e('mail', 'security', 'mailKeysMore.smime.title', ['index.mailSmimeWhere'], ['mailSmimeWhere']),
  e(
    'mail',
    'security',
    'mailKeysMore.lookup.title',
    ['index.mailKeyLookup'],
    ['mailKeyLookup', 'mailKeyServers']
  ),

  // Calendar
  e('calendar', 'access', 'calendar.access.title', ['index.calendarAccess'], ['calendarAccess']),
  e('calendar', 'access', 'calendar.defaultCalendar', ['index.defaultCalendars'], ['defaultCalendars']),
  e(
    'calendar',
    'other-calendars',
    'settingsTidy.sections.otherCalendars',
    ['index.otherCalendars'],
    ['sources:calendars']
  ),
  e('calendar', 'view', 'calendar.weekNumbers.title', ['index.weekNumbers'], ['calendarWeekNumbers']),
  e('calendar', 'view', 'calendar.weekends.title', ['index.weekends'], ['calendarWeekends']),
  e('calendar', 'view', 'calendar.invitationBadge.title', ['index.invitationBadge'], ['invitationBadge']),
  e('calendar', 'tasks', 'calendar.tasks.title', ['index.calendarTasks'], ['calendarTasks']),
  e('calendar', 'tasks', 'deck.calendar.title', ['deck.index'], ['deck:calendar']),
  e('calendar', 'meetings', 'calendar.eventTalk.title', ['index.eventTalk'], ['eventTalk']),
  e('calendar', 'meetings', 'calendar.meetingStrip.title', ['index.meetingStrip'], ['meetingStrip']),
  e('calendar', 'meetings', 'calendar.sharedAlerts.title', ['index.sharedAlerts'], ['sharedCalendarAlerts']),
  e(
    'calendar',
    'meetings',
    'calendar.meetingNotesAuto.title',
    ['index.meetingNotesAuto'],
    ['meetingNotesAuto']
  ),
  e(
    'calendar',
    'meetings',
    'calendar.meetingNotesEditable.title',
    ['index.meetingNotesEditable'],
    ['meetingNotesEditable']
  ),
  e('calendar', 'access', 'calendar.deletedEvents.title', ['index.deletedEvents'], ['deletedEvents']),
  e('calendar', 'places', 'calendar.placeLookup.title', ['index.placeLookup'], ['placeLookup']),
  e('calendar', 'places', 'calendar.mapService.title', ['index.mapService'], ['mapService']),
  e('calendar', 'addresses', 'settingsTidy.sections.addresses', ['index.addresses']),

  // Files
  e('files', 'open', 'filesOpen.section', ['filesOpen.index'], ['filesOpenOutside']),

  // Search
  e('search', 'find-channel', 'searchPage.switcher.title', ['index.switcherSearch'], ['switcherSearch']),
  e('search', 'top-search', 'sections.search.top-search', ['index.searchParts'], ['searchParts']),

  // AI
  e('ai', 'server-ai', 'sections.ai.server-ai', ['index.aiOptions'], ['aiOptions']),

  // Desktop
  e('desktop', 'startup', 'desktop.openAtLogin.title', ['index.openAtLogin'], ['desktop:openAtLogin']),
  e(
    'desktop',
    'startup',
    'desktop.runInBackground.title',
    ['index.runInBackground'],
    ['desktop:runInBackground'],
    'other'
  ),
  e('desktop', 'menubar', 'features.menubar.name', ['index.menubar'], ['features']),
  e('desktop', 'mail-app', 'mailKeys.mailto.title', ['index.mailto'], ['mailto:handler']),
  e('desktop', 'spelling', 'desktop.spellcheck.title', ['index.spellcheck'], ['desktop:spellcheck']),

  // Advanced
  e('advanced', 'live-updates', 'advanced.liveUpdates.title', ['index.liveUpdates']),
  e('advanced', 'certificates', 'sections.advanced.certificates', ['index.certificates'], ['certs:trusted']),

  // About
  e('about', 'version', 'about.name', ['index.version']),
  e('about', 'version', 'about.source.title', ['index.sourceCode']),
  e('about', 'diagnostics', 'diagnostics.export.title', ['index.exportDiagnostics']),
  e('about', 'diagnostics', 'diagnostics.log.title', ['index.log'])
]

/** Lower case, without accents, with plain quotes: as typed */
const norm = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’‘]/g, "'").toLowerCase()

/**
 * The settings for what's typed: each word must be in the name, the words it may be looked for by, or its
 * section's or page's name, in the language of the window or in English. Names that start with what's
 * typed come first, then names that hold every word, then the rest, each in the order of Settings.
 */
export function searchSettings(query: string, isMac: boolean, index = SETTINGS_INDEX): SettingEntry[] {
  const q = norm(query.trim())
  if (!q) return []
  const words = q.split(/\s+/)
  // The window's language, and English (the same function twice when that's English)
  const languages = [i18next.getFixedT(null, 'settings'), i18next.getFixedT('en', 'settings')]
  const scored: { entry: SettingEntry; score: number; at: number }[] = []
  index.forEach((entry, at) => {
    if (entry.platform === (isMac ? 'other' : 'mac')) return
    const page = pageInfo(entry.page)
    const section = page.sections.find((s) => s.id === entry.section)
    const titles = languages.map((t) => norm(t(entry.title)))
    const all = languages
      .flatMap((t) => [...entry.words.map((w) => t(w)), section ? t(section.title) : '', t(page.label)])
      .map(norm)
      .concat(titles)
      .join(' ')
    if (!words.every((w) => all.includes(w))) return
    const score = titles.some((t) => t.startsWith(q))
      ? 0
      : titles.some((t) => words.every((w) => t.includes(w)))
        ? 1
        : 2
    scored.push({ entry, score, at })
  })
  return scored.sort((a, b) => a.score - b.score || a.at - b.at).map((s) => s.entry)
}
