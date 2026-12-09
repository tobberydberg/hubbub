import type { AccountView } from '@renderer/store/app'

// The left sidebar (the list next to the left bar) can be hidden, for each part on its own: the chat's
// conversations, Mail's folders, the calendars, … A part's views share its sidebar: Threads, Today and
// Activity are the chat's, a whiteboard is in Files.

export type SidebarPart =
  | 'chat'
  | 'mail'
  | 'calls'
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
    case 'calls':
    case 'calendar':
    case 'contacts':
    case 'files':
    case 'notes':
    case 'tasks':
    case 'deck':
    case 'assistant':
    case 'page':
      return view
    case 'whiteboard':
      return 'files'
    default:
      return 'chat'
  }
}

/** The key that shows or hides the sidebar, as shown in titles (the View menu has it too) */
export const sidebarKey = (mac: boolean): string => (mac ? '⌘⇧D' : 'Ctrl+Shift+D')
