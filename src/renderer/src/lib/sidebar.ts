import type { AccountView } from '@renderer/store/app'

// The left sidebar (the list next to the left bar) can be hidden, for each part on its own: the chat's
// conversations, Mail's folders, the calendars, … A part's views share its sidebar: Threads and Today are
// the chat's, Follow up and Calls are Activity's, a whiteboard is in Files.

export type SidebarPart =
  | 'chat'
  | 'mail'
  | 'activity'
  | 'calendar'
  | 'contacts'
  | 'files'
  | 'notes'
  | 'tasks'
  | 'deck'
  | 'assistant'
  | 'page'

export function sidebarPart(view: AccountView): SidebarPart {
  switch (view) {
    case 'mail':
    case 'calendar':
    case 'contacts':
    case 'files':
    case 'notes':
    case 'tasks':
    case 'deck':
    case 'assistant':
    case 'page':
      return view
    case 'activity':
    case 'followup':
    case 'calls':
      return 'activity'
    case 'whiteboard':
      return 'files'
    default:
      return 'chat'
  }
}

/** Today has no sidebar: it's a page of its own, the whole width, with nothing to show or hide */
export const noSidebar = (view: AccountView): boolean => view === 'today'

/** The parts whose sidebar has a New button (or menu) the top bar shows while the sidebar is hidden */
export type NewSection =
  'chat' | 'mail' | 'calendar' | 'tasks' | 'notes' | 'deck' | 'contacts' | 'files' | 'assistant'

/**
 * Whose New button a view has: that of the sidebar shown with it (App.tsx and Workspace.tsx), the chat's
 * for Today, Activity's places (which have none of their own) and a page of the server, and Files' for a
 * whiteboard or a document
 */
export function newSection(view: AccountView): NewSection {
  switch (view) {
    case 'mail':
    case 'calendar':
    case 'tasks':
    case 'notes':
    case 'deck':
    case 'contacts':
    case 'files':
    case 'assistant':
      return view
    case 'whiteboard':
    case 'office':
      return 'files'
    default:
      return 'chat'
  }
}

/** The key that shows or hides the sidebar, as shown in titles (the View menu has it too) */
export const sidebarKey = (mac: boolean): string => (mac ? '⌘⇧D' : 'Ctrl+Shift+D')
