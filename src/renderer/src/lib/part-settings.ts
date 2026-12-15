import type { ModeId } from './rail'
import type { SettingsPage } from './settings-index'

// Where each part's settings are, for the shortcuts to them: the gear in a part's sidebar header, and
// "… settings…" when its button in the left bar is right-clicked. Its own page, or the section of another
// page its settings live in (Tasks and Deck's boards show in the calendar; meeting notes go into Notes;
// suggested contacts come from your mail).

/** The parts with settings (Activity has none) */
export type PartWithSettings = Exclude<ModeId, 'activity'>

export const PART_SETTINGS: Record<PartWithSettings, { page: SettingsPage; section?: string }> = {
  chat: { page: 'chat' },
  calls: { page: 'chat', section: 'calls' },
  mail: { page: 'mail' },
  calendar: { page: 'calendar' },
  contacts: { page: 'mail', section: 'suggestions' },
  files: { page: 'files' },
  notes: { page: 'calendar', section: 'meetings' },
  tasks: { page: 'calendar', section: 'tasks' },
  deck: { page: 'calendar', section: 'tasks' },
  assistant: { page: 'ai' }
}
