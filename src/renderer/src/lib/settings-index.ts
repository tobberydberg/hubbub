// Settings' pages and their sections, in the order they show; and where the places Settings was opened at
// before went (old links keep working).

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
      { id: 'out-of-office', title: 'Out of office' },
      { id: 'desktop', title: 'Desktop notifications' },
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
      { id: 'live-updates', title: 'Live updates' },
      { id: 'certificates', title: 'Trusted certificates' }
    ]
  },
  {
    id: 'about',
    label: 'About',
    sections: [{ id: 'version', title: 'Version and updates' }]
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
