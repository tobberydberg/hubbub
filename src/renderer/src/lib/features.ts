// The parts of Hubbub besides the chat, which can each be turned off in Settings → Features. A part that
// is off doesn't show anywhere (its switch, its sidebar entry, its menu items, its links) and does no
// work in the background. The chat itself and calling are always there; the list of calls can be off.

export type FeatureId =
  | 'calls'
  | 'mail'
  | 'today'
  | 'threads'
  | 'activity'
  | 'followup'
  | 'calendar'
  | 'contacts'
  | 'files'
  | 'notes'
  | 'tasks'
  | 'whiteboard'
  | 'assistant'
  | 'menubar'

export interface Feature {
  id: FeatureId
  name: string
  description: string
  /** The Nextcloud app a server needs for it; servers without it don't show it */
  needs?: string
}

export const FEATURES: Feature[] = [
  {
    id: 'today',
    name: 'Today',
    description: 'Your day at a glance: meetings, mentions, tasks and recent files'
  },
  {
    id: 'threads',
    name: 'Threads',
    description: 'The threads you follow, in one place; off, replies count as unread in their conversation'
  },
  {
    id: 'activity',
    name: 'Activity',
    description: 'What happened in Nextcloud: files, shares, calendars, comments'
  },
  {
    id: 'followup',
    name: 'Follow up',
    description:
      'What you said you’d come back to, in one list: starred and snoozed mail, reminders, the “Follow up” task list, invitations and your action items'
  },
  {
    id: 'mail',
    name: 'Mail',
    description:
      'Read, write and organize your mail, through Nextcloud Mail or your mail server (Settings → Accounts)',
    needs: 'Nextcloud Mail or a mail server'
  },
  {
    id: 'calls',
    name: 'Calls',
    description: 'The calls you made, took and missed, with when and for how long'
  },
  {
    id: 'calendar',
    name: 'Calendar',
    description: 'Your calendars, meetings and invitations; how much Hubbub may change is in Calendar'
  },
  {
    id: 'contacts',
    name: 'Contacts',
    description: 'Your address books: find, call, message and edit people'
  },
  {
    id: 'files',
    name: 'Files',
    description: 'Your Nextcloud files: browse, open, upload, share and organize'
  },
  {
    id: 'notes',
    name: 'Notes',
    description: 'Your notes in Markdown, kept in Nextcloud Notes',
    needs: 'Notes'
  },
  {
    id: 'tasks',
    name: 'Tasks',
    description:
      'Your to-dos in task lists, as in Nextcloud Tasks: subtasks, dates, priorities and tags; what’s due shows in Today'
  },
  {
    id: 'whiteboard',
    name: 'Whiteboard',
    description: 'Draw together: open whiteboards in Hubbub and in calls',
    needs: 'Whiteboard'
  },
  {
    id: 'menubar',
    name: 'Menu bar icon',
    description:
      'The next meeting with Join and its hub, the rest of today, unread chat and mail, and your status: in the macOS menu bar, or the tray on Windows and Linux'
  },
  {
    id: 'assistant',
    name: 'Assistant (AI)',
    description: 'The server’s AI: the Assistant, summaries and writing help',
    needs: 'an AI provider'
  }
]

/** Whether a part is on: one never switched off is (the menu bar icon has its own default) */
export const isOn = (features: Partial<Record<FeatureId, boolean>>, id: FeatureId): boolean =>
  id === 'menubar' && features[id] === undefined ? MENU_BAR_DEFAULT : features[id] !== false

/** The menu bar icon starts on in macOS; on Windows and Linux, where it's the tray, when you turn it on */
const MENU_BAR_DEFAULT = typeof window !== 'undefined' && window.hubbub?.platform === 'darwin'
