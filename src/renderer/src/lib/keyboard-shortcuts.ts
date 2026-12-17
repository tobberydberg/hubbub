// Every keyboard shortcut in Hubbub, in one list. The Keyboard shortcuts overlay (⌘/ or Ctrl+/, and Help →
// Keyboard Shortcuts) shows it, docs/keyboard-shortcuts.md is made from it (npm run docs:shortcuts, checked
// by a test), and the keys of Calendar, Tasks and Notes are read from it (components/keys/view-keys.ts).
// The other keys are handled where they live (main/menu.ts, App, Composer, MailView, FilesView, …): a key
// added or changed there belongs here too.
// The names and descriptions here are the English, which docs/keyboard-shortcuts.md is made from; the window
// shows them in its language from locales/<language>/shortcuts.json (areaName(), shortcutDescription(),
// shortcutWhen()), whose English a test keeps the same as this list.

import { t } from '@renderer/i18n'

export type Platform = 'mac' | 'other'

export type ShortcutArea =
  | 'general'
  | 'find'
  | 'chat'
  | 'composer'
  | 'calls'
  | 'mail'
  | 'mail-compose'
  | 'calendar'
  | 'tasks'
  | 'notes'
  | 'note-editor'
  | 'files'
  | 'viewer'
  | 'lists'

/** The areas in the order they're shown */
export const SHORTCUT_AREAS: { id: ShortcutArea; name: string }[] = [
  { id: 'general', name: 'Everywhere' },
  { id: 'find', name: 'Finding and searching' },
  { id: 'chat', name: 'Chat' },
  { id: 'composer', name: 'The message box' },
  { id: 'calls', name: 'Calls' },
  { id: 'mail', name: 'Mail' },
  { id: 'mail-compose', name: 'Writing mail' },
  { id: 'calendar', name: 'Calendar' },
  { id: 'tasks', name: 'Tasks' },
  { id: 'notes', name: 'Notes' },
  { id: 'note-editor', name: 'Writing a note' },
  { id: 'files', name: 'Files' },
  { id: 'viewer', name: 'The file viewer' },
  { id: 'lists', name: 'Lists and menus' }
]

export interface Shortcut {
  /** Stable, for code that reads the keys from here */
  id: string
  area: ShortcutArea
  /**
   * Each way to press it, as keys joined by "+". "Mod" is ⌘ on macOS and Ctrl elsewhere. Single letters are
   * written in capitals but pressed without Shift (write "Shift+J" for that).
   */
  keys: string[]
  /** Keys only on macOS, when they differ from `keys` */
  mac?: string[]
  /** The keys are pressed one after the other ("G then I") rather than being alternatives */
  sequence?: boolean
  description: string
  /** When it works, if not always within its area */
  when?: string
}

export const SHORTCUTS: Shortcut[] = [
  // Everywhere (the menu's keys in main/menu.ts, and App.tsx)
  {
    id: 'general.find',
    area: 'general',
    keys: ['Mod+K'],
    description: 'Find a conversation or person on any server'
  },
  { id: 'general.search', area: 'general', keys: ['Mod+Shift+F'], description: 'Search across Hubbub' },
  {
    id: 'general.server',
    area: 'general',
    keys: ['Mod+1…9'],
    description: 'Switch to the first to ninth server'
  },
  { id: 'general.previous', area: 'general', keys: ['Alt+Up'], description: 'Previous conversation' },
  { id: 'general.next', area: 'general', keys: ['Alt+Down'], description: 'Next conversation' },
  {
    id: 'general.previous-unread',
    area: 'general',
    keys: ['Alt+Shift+Up'],
    description: 'Previous unread conversation'
  },
  {
    id: 'general.next-unread',
    area: 'general',
    keys: ['Alt+Shift+Down'],
    description: 'Next unread conversation'
  },
  { id: 'general.new-message', area: 'general', keys: ['Mod+N'], description: 'New direct message' },
  { id: 'general.add-server', area: 'general', keys: ['Mod+Shift+N'], description: 'Add a server' },
  { id: 'general.sidebar', area: 'general', keys: ['Mod+Shift+D'], description: 'Show or hide the sidebar' },
  { id: 'general.settings', area: 'general', keys: ['Mod+,'], description: 'Settings' },
  { id: 'general.shortcuts', area: 'general', keys: ['Mod+/'], description: 'Show these keyboard shortcuts' },
  {
    id: 'general.area-keys',
    area: 'general',
    keys: ['?'],
    description: 'Show the keys of the part you’re in',
    when: 'In Mail, Calendar, Tasks and Notes'
  },
  {
    id: 'general.select-draft',
    area: 'general',
    keys: ['Mod+A'],
    description: 'Select what you’re writing in the message box',
    when: 'Outside a text field'
  },
  { id: 'general.zoom-in', area: 'general', keys: ['Mod++'], description: 'Make everything larger' },
  { id: 'general.zoom-out', area: 'general', keys: ['Mod+-'], description: 'Make everything smaller' },
  { id: 'general.zoom-reset', area: 'general', keys: ['Mod+0'], description: 'Usual size' },
  {
    id: 'general.full-screen',
    area: 'general',
    keys: ['F11'],
    mac: ['Ctrl+Mod+F'],
    description: 'Full screen'
  },
  { id: 'general.close', area: 'general', keys: ['Esc'], description: 'Close a dialog or menu' },
  {
    id: 'general.regions',
    area: 'general',
    keys: ['F6', 'Shift+F6'],
    description: 'Go to the next or previous part of the window',
    when: 'Also into a page from the server (a whiteboard, an office document) and back out of it'
  },
  {
    id: 'general.context-menu',
    area: 'general',
    keys: ['Menu', 'Shift+F10'],
    description: 'Open the menu a right-click opens, for what has the focus'
  },

  // Find a conversation (⌘K), the search at the top, and Settings' search
  {
    id: 'find.choose',
    area: 'find',
    keys: ['Up', 'Down'],
    description: 'Choose a conversation, a result or a setting'
  },
  { id: 'find.open', area: 'find', keys: ['Enter'], description: 'Open what’s chosen' },
  {
    id: 'find.filters',
    area: 'find',
    keys: ['Tab', 'Shift+Tab'],
    description: 'Switch between All, Unread and Meetings',
    when: 'In Find a conversation'
  },
  {
    id: 'find.messages',
    area: 'find',
    keys: ['Enter'],
    description: 'Search messages, with filters in the side panel',
    when: 'In the search at the top, with no result chosen'
  },
  { id: 'find.clear', area: 'find', keys: ['Esc'], description: 'Clear the search' },

  // Chat
  {
    id: 'chat.close-panel',
    area: 'chat',
    keys: ['Esc'],
    description: 'Close the side panel (thread, members, info, search)',
    when: 'When you’re not typing'
  },
  {
    id: 'chat.mark-unread',
    area: 'chat',
    keys: ['Alt+Click'],
    description: 'Mark a message as unread, from there on'
  },
  {
    id: 'chat.stop-choosing',
    area: 'chat',
    keys: ['Esc'],
    description: 'Stop choosing messages to mail',
    when: 'While choosing messages for “Mail these”'
  },
  { id: 'chat.save-edit', area: 'chat', keys: ['Enter'], description: 'Save a message you’re editing' },
  { id: 'chat.cancel-edit', area: 'chat', keys: ['Esc'], description: 'Stop editing a message' },

  // The message box (Composer.tsx)
  {
    id: 'composer.send',
    area: 'composer',
    keys: ['Enter'],
    description: 'Send',
    when: 'Unless “Send messages on Ctrl/⌘+Enter” is on'
  },
  {
    id: 'composer.newline',
    area: 'composer',
    keys: ['Shift+Enter'],
    description: 'New line',
    when: 'Unless “Send messages on Ctrl/⌘+Enter” is on'
  },
  {
    id: 'composer.send-mod',
    area: 'composer',
    keys: ['Mod+Enter'],
    description: 'Send',
    when: 'With “Send messages on Ctrl/⌘+Enter” on (Settings → Chat and calls)'
  },
  {
    id: 'composer.edit-last',
    area: 'composer',
    keys: ['Up'],
    description: 'Edit your last message',
    when: 'In an empty message box'
  },
  {
    id: 'composer.bold',
    area: 'composer',
    keys: ['Mod+B'],
    description: 'Bold',
    when: 'Also in a message you’re editing'
  },
  {
    id: 'composer.italic',
    area: 'composer',
    keys: ['Mod+I'],
    description: 'Italic',
    when: 'Also in a message you’re editing'
  },
  {
    id: 'composer.suggest-choose',
    area: 'composer',
    keys: ['Up', 'Down'],
    description: 'Choose a suggestion',
    when: 'While /commands, @mentions or :emoji: are suggested'
  },
  {
    id: 'composer.suggest-pick',
    area: 'composer',
    keys: ['Enter', 'Tab'],
    description: 'Take the suggestion',
    when: 'While /commands, @mentions or :emoji: are suggested'
  },
  {
    id: 'composer.suggest-close',
    area: 'composer',
    keys: ['Esc'],
    description: 'Close the suggestions'
  },
  {
    id: 'composer.undo-emoji',
    area: 'composer',
    keys: ['Backspace'],
    description: 'Turn an emoji back into the emoticon you typed',
    when: 'Right after it changed'
  },
  {
    id: 'composer.cancel-reply',
    area: 'composer',
    keys: ['Esc'],
    description: 'Stop quoting the message you reply to'
  },

  // Calls
  {
    id: 'calls.push-to-talk',
    area: 'calls',
    keys: ['Space'],
    description: 'Hold to talk while you’re muted',
    when: 'With “Push to talk” on (Settings → Chat and calls), when you’re not typing'
  },
  {
    id: 'calls.full-screen',
    area: 'calls',
    keys: ['Double-click'],
    description: 'Full screen for a shared screen, and back'
  },
  { id: 'calls.leave-full-screen', area: 'calls', keys: ['Esc'], description: 'Leave full screen' },

  // Mail (MailView.tsx)
  { id: 'mail.next', area: 'mail', keys: ['J', 'Down'], description: 'Next conversation' },
  { id: 'mail.previous', area: 'mail', keys: ['K', 'Up'], description: 'Previous conversation' },
  {
    id: 'mail.select-more',
    area: 'mail',
    keys: ['Shift+Down', 'Shift+Up', 'Shift+J', 'Shift+K'],
    description: 'Choose more conversations'
  },
  { id: 'mail.select', area: 'mail', keys: ['X'], description: 'Choose the open conversation, or not' },
  {
    id: 'mail.open-window',
    area: 'mail',
    keys: ['Enter'],
    description: 'Open the chosen conversation in its own window',
    when: 'With the message shown off'
  },
  {
    id: 'mail.close-window',
    area: 'mail',
    keys: ['Esc'],
    description: 'Close a message’s own window',
    when: 'In a message’s own window'
  },
  { id: 'mail.select-all', area: 'mail', keys: ['Mod+A'], description: 'Choose all that are loaded' },
  { id: 'mail.clear-selection', area: 'mail', keys: ['Esc'], description: 'Choose none' },
  { id: 'mail.new', area: 'mail', keys: ['C'], description: 'Write a new message' },
  { id: 'mail.reply', area: 'mail', keys: ['R'], description: 'Reply' },
  { id: 'mail.reply-all', area: 'mail', keys: ['A'], description: 'Reply all' },
  { id: 'mail.reply-list', area: 'mail', keys: ['L'], description: 'Reply to the mailing list' },
  { id: 'mail.forward', area: 'mail', keys: ['F'], description: 'Forward' },
  { id: 'mail.archive', area: 'mail', keys: ['E'], description: 'Archive' },
  { id: 'mail.delete', area: 'mail', keys: ['#', 'Delete', 'Backspace'], description: 'Delete' },
  { id: 'mail.junk', area: 'mail', keys: ['!'], description: 'Report as junk' },
  { id: 'mail.star', area: 'mail', keys: ['S'], description: 'Star, or take the star away' },
  { id: 'mail.read', area: 'mail', keys: ['U'], description: 'Mark as read or unread' },
  { id: 'mail.undo', area: 'mail', keys: ['Z'], description: 'Undo the last move, archive or delete' },
  { id: 'mail.search', area: 'mail', keys: ['/'], description: 'Search mail' },
  { id: 'mail.go-inbox', area: 'mail', keys: ['G', 'I'], sequence: true, description: 'Go to Inbox' },
  { id: 'mail.go-sent', area: 'mail', keys: ['G', 'S'], sequence: true, description: 'Go to Sent' },
  { id: 'mail.go-drafts', area: 'mail', keys: ['G', 'D'], sequence: true, description: 'Go to Drafts' },
  { id: 'mail.go-archive', area: 'mail', keys: ['G', 'A'], sequence: true, description: 'Go to Archive' },
  { id: 'mail.go-trash', area: 'mail', keys: ['G', 'T'], sequence: true, description: 'Go to Trash' },
  { id: 'mail.help', area: 'mail', keys: ['?'], description: 'Mail’s keys' },

  // Writing mail (MailComposer.tsx)
  { id: 'mail-compose.send', area: 'mail-compose', keys: ['Mod+Enter'], description: 'Send' },
  {
    id: 'mail-compose.close',
    area: 'mail-compose',
    keys: ['Esc'],
    description: 'Close the message (asks whether to keep it as a draft)'
  },
  {
    id: 'mail-compose.add-address',
    area: 'mail-compose',
    keys: ['Enter', 'Tab'],
    description: 'Add the address typed or suggested',
    when: 'In To, Cc or Bcc'
  },
  {
    id: 'mail-compose.choose-address',
    area: 'mail-compose',
    keys: ['Up', 'Down'],
    description: 'Choose a suggested address',
    when: 'In To, Cc or Bcc'
  },
  {
    id: 'mail-compose.remove-address',
    area: 'mail-compose',
    keys: ['Backspace'],
    description: 'Take the last address away',
    when: 'In an empty To, Cc or Bcc'
  },

  // Calendar (components/keys/view-keys.ts)
  { id: 'calendar.today', area: 'calendar', keys: ['T'], description: 'Go to today' },
  { id: 'calendar.next', area: 'calendar', keys: ['J', 'Right'], description: 'Next day, week or month' },
  {
    id: 'calendar.previous',
    area: 'calendar',
    keys: ['K', 'Left'],
    description: 'Previous day, week or month'
  },
  { id: 'calendar.day', area: 'calendar', keys: ['D'], description: 'Day view' },
  { id: 'calendar.week', area: 'calendar', keys: ['W'], description: 'Week view' },
  { id: 'calendar.month', area: 'calendar', keys: ['M'], description: 'Month view' },
  { id: 'calendar.agenda', area: 'calendar', keys: ['A'], description: 'Agenda' },
  {
    id: 'calendar.new',
    area: 'calendar',
    keys: ['C'],
    description: 'New event',
    when: 'When Hubbub may change your calendars (Settings → Calendar)'
  },
  // The grid's own keys, while it has the focus (components/calendar/grid-keys.ts)
  {
    id: 'calendar.grid',
    area: 'calendar',
    keys: ['Tab'],
    description: 'Into the grid: a time or day to choose, then that day’s events'
  },
  {
    id: 'calendar.grid-move',
    area: 'calendar',
    keys: ['Up', 'Down'],
    description: 'The half hour before or after (a week in the month); ← and → the day before or after',
    when: 'In the grid'
  },
  {
    id: 'calendar.grid-new',
    area: 'calendar',
    keys: ['Enter'],
    description: 'Make an event at the time or day chosen; on an event, open it',
    when: 'In the grid'
  },
  {
    id: 'calendar.grid-shift',
    area: 'calendar',
    keys: ['Shift+Up', 'Shift+Down', 'Shift+Left', 'Shift+Right'],
    description: 'Move the event by a half hour or a day (a week in the month)',
    when: 'On an event in the grid you may change'
  },
  {
    id: 'calendar.grid-menu',
    area: 'calendar',
    keys: ['Shift+F10'],
    description: 'The menu of the event, or of the time or day chosen',
    when: 'In the grid'
  },

  // Tasks (components/keys/view-keys.ts)
  { id: 'tasks.new', area: 'tasks', keys: ['C'], description: 'New task' },
  { id: 'tasks.next', area: 'tasks', keys: ['J', 'Down'], description: 'Next task' },
  { id: 'tasks.previous', area: 'tasks', keys: ['K', 'Up'], description: 'Previous task' },
  { id: 'tasks.done', area: 'tasks', keys: ['X'], description: 'Tick the task off, or on again' },
  {
    id: 'tasks.delete',
    area: 'tasks',
    keys: ['#', 'Delete', 'Backspace'],
    description: 'Delete the task (asks first)'
  },
  { id: 'tasks.close', area: 'tasks', keys: ['Esc'], description: 'Close the task’s details' },
  {
    id: 'tasks.next-list',
    area: 'tasks',
    keys: [']'],
    description: 'Next view or list in the sidebar'
  },
  {
    id: 'tasks.previous-list',
    area: 'tasks',
    keys: ['['],
    description: 'Previous view or list in the sidebar'
  },
  { id: 'tasks.go-all', area: 'tasks', keys: ['G', 'A'], sequence: true, description: 'Go to All' },
  { id: 'tasks.go-today', area: 'tasks', keys: ['G', 'T'], sequence: true, description: 'Go to Today' },
  { id: 'tasks.go-upcoming', area: 'tasks', keys: ['G', 'U'], sequence: true, description: 'Go to Upcoming' },
  {
    id: 'tasks.go-important',
    area: 'tasks',
    keys: ['G', 'I'],
    sequence: true,
    description: 'Go to Important'
  },
  {
    id: 'tasks.go-completed',
    area: 'tasks',
    keys: ['G', 'C'],
    sequence: true,
    description: 'Go to Completed'
  },

  // Notes (components/keys/view-keys.ts)
  { id: 'notes.new', area: 'notes', keys: ['C'], description: 'New note' },
  { id: 'notes.search', area: 'notes', keys: ['/'], description: 'Search notes' },
  { id: 'notes.next', area: 'notes', keys: ['J', 'Down'], description: 'Open the next note' },
  { id: 'notes.previous', area: 'notes', keys: ['K', 'Up'], description: 'Open the previous note' },
  {
    id: 'notes.delete',
    area: 'notes',
    keys: ['#', 'Delete', 'Backspace'],
    description: 'Delete the open note (asks first)'
  },

  // Writing a note, in Hubbub's own editor (its Tiptap extensions, lib/collab/schema.ts)
  { id: 'note-editor.bold', area: 'note-editor', keys: ['Mod+B'], description: 'Bold' },
  { id: 'note-editor.italic', area: 'note-editor', keys: ['Mod+I'], description: 'Italic' },
  { id: 'note-editor.underline', area: 'note-editor', keys: ['Mod+U'], description: 'Underline' },
  { id: 'note-editor.strike', area: 'note-editor', keys: ['Mod+Shift+S'], description: 'Strikethrough' },
  { id: 'note-editor.code', area: 'note-editor', keys: ['Mod+E'], description: 'Code' },
  { id: 'note-editor.highlight', area: 'note-editor', keys: ['Mod+Shift+H'], description: 'Highlight' },
  { id: 'note-editor.heading', area: 'note-editor', keys: ['Mod+Alt+1…6'], description: 'Heading 1 to 6' },
  { id: 'note-editor.bullets', area: 'note-editor', keys: ['Mod+Shift+8'], description: 'Bulleted list' },
  { id: 'note-editor.numbers', area: 'note-editor', keys: ['Mod+Shift+7'], description: 'Numbered list' },
  { id: 'note-editor.todo', area: 'note-editor', keys: ['Mod+Shift+9'], description: 'To-do list' },
  { id: 'note-editor.quote', area: 'note-editor', keys: ['Mod+Shift+B'], description: 'Quote' },
  { id: 'note-editor.code-block', area: 'note-editor', keys: ['Mod+Alt+C'], description: 'Code block' },
  { id: 'note-editor.line-break', area: 'note-editor', keys: ['Shift+Enter'], description: 'Line break' },
  {
    id: 'note-editor.indent',
    area: 'note-editor',
    keys: ['Tab', 'Shift+Tab'],
    description: 'Indent or outdent a list item; next or previous cell in a table'
  },
  { id: 'note-editor.undo', area: 'note-editor', keys: ['Mod+Z'], description: 'Undo' },
  { id: 'note-editor.redo', area: 'note-editor', keys: ['Mod+Shift+Z', 'Mod+Y'], description: 'Redo' },

  // Files (FilesView.tsx)
  {
    id: 'files.open',
    area: 'files',
    keys: ['Enter'],
    description: 'Open the chosen file',
    when: 'With one file chosen'
  },
  {
    id: 'files.delete',
    area: 'files',
    keys: ['Delete'],
    mac: ['Mod+Backspace', 'Delete'],
    description: 'Delete the chosen files (to the trash in Nextcloud)'
  },
  {
    id: 'files.choose',
    area: 'files',
    keys: ['Up', 'Down'],
    description: 'Choose the file above or below',
    when: 'In the list; ← and → too when shown as a grid'
  },
  {
    id: 'files.choose-more',
    area: 'files',
    keys: ['Shift+Up', 'Shift+Down'],
    description: 'Choose more files, from the last one chosen'
  },
  {
    id: 'files.move-focus',
    area: 'files',
    keys: ['Mod+Up', 'Mod+Down'],
    description: 'Move without choosing'
  },
  {
    id: 'files.preview',
    area: 'files',
    keys: ['Space'],
    description: 'Show the file in the viewer, as Quick Look does',
    when: 'Any kind of file, whatever Open does for it'
  },
  { id: 'files.toggle', area: 'files', keys: ['Ctrl+Space'], description: 'Choose the file, or not' },
  { id: 'files.rename', area: 'files', keys: ['F2'], description: 'Rename the file' },
  {
    id: 'files.clear-search',
    area: 'files',
    keys: ['Esc'],
    description: 'Clear the search',
    when: 'In the search'
  },

  // The file viewer (components/preview, lib/preview.ts)
  { id: 'viewer.step', area: 'viewer', keys: ['Left', 'Right'], description: 'Previous or next file' },
  { id: 'viewer.ends', area: 'viewer', keys: ['Home', 'End'], description: 'First or last file' },
  {
    id: 'viewer.scroll',
    area: 'viewer',
    keys: ['Up', 'Down', 'PageUp', 'PageDown'],
    description: 'Scroll the file'
  },
  {
    id: 'viewer.play',
    area: 'viewer',
    keys: ['Space'],
    description: 'Play or pause',
    when: 'A video or a sound; on anything else Space closes the viewer'
  },
  {
    id: 'viewer.seek',
    area: 'viewer',
    keys: ['Shift+Left', 'Shift+Right'],
    description: 'Back or forward 10 seconds',
    when: 'A video or a sound'
  },
  {
    id: 'viewer.find',
    area: 'viewer',
    keys: ['Mod+F'],
    description: 'Search in the file',
    when: 'PDFs, text, tables'
  },
  { id: 'viewer.details', area: 'viewer', keys: ['I'], description: 'Details: size, changed, shared with' },
  { id: 'viewer.zoom-in', area: 'viewer', keys: ['+'], description: 'Zoom in' },
  { id: 'viewer.zoom-out', area: 'viewer', keys: ['-'], description: 'Zoom out' },
  { id: 'viewer.zoom-wheel', area: 'viewer', keys: ['Mod+Scroll'], description: 'Zoom in or out' },
  { id: 'viewer.fit', area: 'viewer', keys: ['0'], description: 'Fit the window' },
  { id: 'viewer.actual', area: 'viewer', keys: ['1'], description: 'Actual size' },
  {
    id: 'viewer.toggle',
    area: 'viewer',
    keys: ['Double-click'],
    description: 'Switch between fitted and actual size'
  },
  { id: 'viewer.close', area: 'viewer', keys: ['Esc'], description: 'Close the viewer' },

  // Lists walked with the keys (components/common/roving.ts) and the menus of their rows
  {
    id: 'lists.next',
    area: 'lists',
    keys: ['Up', 'Down'],
    description: 'Go to the row above or below',
    when: 'In the sidebar’s conversations, Files, Contacts and the left bar; in Notes and Tasks it opens it too'
  },
  { id: 'lists.ends', area: 'lists', keys: ['Home', 'End'], description: 'Go to the first or last row' },
  {
    id: 'lists.type',
    area: 'lists',
    keys: ['A…Z'],
    description: 'Go to the row whose name starts with the letters you type',
    when: 'In the sidebar’s conversations, Files and Contacts'
  },
  { id: 'lists.open', area: 'lists', keys: ['Enter'], description: 'Open the row' },
  {
    id: 'lists.category',
    area: 'lists',
    keys: ['Left', 'Right'],
    description: 'Close or open a category',
    when: 'On a category in the sidebar'
  },
  {
    id: 'lists.reorder',
    area: 'lists',
    keys: ['Alt+Up', 'Alt+Down'],
    description: 'Move it up or down, as dragging does',
    when: 'On a server or a button in the left bar, or on a task sorted in your own order'
  },
  {
    id: 'lists.dock',
    area: 'lists',
    keys: ['Left', 'Right'],
    description: 'Go to the button before or after',
    when: 'In the dock under the sidebar'
  },
  {
    id: 'lists.dockReorder',
    area: 'lists',
    keys: ['Alt+Left', 'Alt+Right'],
    description: 'Move it left or right, as dragging does',
    when: 'On a button in the dock under the sidebar'
  },
  {
    id: 'lists.submenu',
    area: 'lists',
    keys: ['Right', 'Left'],
    description: 'Open a submenu (›), or go back from it',
    when: 'In a menu; Esc closes the submenu too, and again the menu'
  }
]

/** The ways to press a shortcut on this platform */
export const keysOn = (s: Shortcut, platform: Platform): string[] =>
  platform === 'mac' && s.mac ? s.mac : s.keys

const MAC: Record<string, string> = {
  Mod: '⌘',
  Shift: '⇧',
  Alt: '⌥',
  Ctrl: '⌃',
  Enter: '↩',
  Backspace: '⌫',
  Delete: '⌦',
  Tab: '⇥'
}
const OTHER: Record<string, string> = { Mod: 'Ctrl', Delete: 'Del' }
const BOTH: Record<string, string> = {
  Up: '↑',
  Down: '↓',
  Left: '←',
  Right: '→',
  Click: 'click',
  Scroll: 'scroll'
}

/** One key combination as the keys to show, one by one: "Mod+Shift+F" is ⌘ ⇧ F on macOS, Ctrl Shift F elsewhere */
export function keyGlyphs(combo: string, platform: Platform): string[] {
  // "+" alone, or at the end ("Mod++"), is the plus key
  const parts =
    combo === '+' ? ['+'] : combo.endsWith('++') ? [...combo.slice(0, -2).split('+'), '+'] : combo.split('+')
  return parts.map((k) => (platform === 'mac' ? MAC[k] : OTHER[k]) ?? BOTH[k] ?? k)
}

/** A key combination written out in one piece, for the docs and for searching: "⌘⇧F", "Ctrl+Shift+F" */
export function keyText(combo: string, platform: Platform): string {
  const glyphs = keyGlyphs(combo, platform)
  return platform === 'mac' && glyphs.slice(0, -1).every((g) => /^[⌘⇧⌥⌃]$/.test(g))
    ? glyphs.join('')
    : glyphs.join('+')
}

/** A key event, or what tests make of one */
export interface KeyPress {
  key: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
}

const NAMED: Record<string, string> = {
  Up: 'ArrowUp',
  Down: 'ArrowDown',
  Left: 'ArrowLeft',
  Right: 'ArrowRight',
  Esc: 'Escape'
}

/** Whether a key press is one key combination (one of a shortcut's `keys`) */
export function matchesCombo(e: KeyPress, combo: string, platform: Platform): boolean {
  const parts = combo.split('+')
  const key = parts.pop() ?? ''
  const mods = new Set(parts)
  const mod = platform === 'mac' ? e.metaKey : e.ctrlKey
  if (mod !== mods.has('Mod')) return false
  if (platform === 'mac' ? e.ctrlKey !== mods.has('Ctrl') : e.metaKey) return false
  // A sign (?, #, [, /) is whatever it takes to type it on the keyboard's layout: Shift, or ⌥ on a Mac
  if (key.length === 1 && !/^[A-Z]$/.test(key)) return e.key === key
  if (e.altKey !== mods.has('Alt') || e.shiftKey !== mods.has('Shift')) return false
  // A letter is pressed as itself
  if (/^[A-Z]$/.test(key)) return e.key.toLowerCase() === key.toLowerCase()
  return e.key === (NAMED[key] ?? key)
}

/** Whether a key press is the shortcut, in any of its ways (not for sequences) */
export const matches = (e: KeyPress, s: Shortcut, platform: Platform): boolean =>
  !s.sequence && keysOn(s, platform).some((c) => matchesCombo(e, c, platform))

const byId = new Map(SHORTCUTS.map((s) => [s.id, s]))

/** A shortcut by its id; throws on a typo, so a handler can't quietly read nothing */
export function shortcut(id: string): Shortcut {
  const s = byId.get(id)
  if (!s) throw new Error(`No shortcut "${id}"`)
  return s
}

/** The shortcuts of the sequences that start with G in an area: the second letter, and its shortcut */
export const goTo = (area: ShortcutArea): Shortcut[] =>
  SHORTCUTS.filter((s) => s.area === area && s.sequence && s.keys[0] === 'G')

/** The shortcuts that match a search: in their description, when, area or keys */
export function searchShortcuts(query: string, platform: Platform, list = SHORTCUTS): Shortcut[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return list
  const area = (id: ShortcutArea): string => SHORTCUT_AREAS.find((a) => a.id === id)?.name ?? ''
  return list.filter((s) => {
    const keys = keysOn(s, platform)
    // In the window's language, and in English
    const text = [
      shortcutDescription(s),
      shortcutWhen(s) ?? '',
      areaName(s.area),
      s.description,
      s.when ?? '',
      area(s.area),
      ...keys,
      ...keys.map((k) => keyText(k, platform))
    ]
      .join(' ')
      .toLowerCase()
    return words.every((w) => text.includes(w))
  })
}

/** The translate function, for keys made from ids (the types know only the keys written out) */
const tr = t as unknown as (key: string, options: { defaultValue: string }) => string

/** An area's name in the window's language */
export const areaName = (id: ShortcutArea): string =>
  tr(`shortcuts:areas.${id}`, { defaultValue: SHORTCUT_AREAS.find((a) => a.id === id)?.name ?? id })

/** What a shortcut does, in the window's language */
export const shortcutDescription = (s: Shortcut): string =>
  tr(`shortcuts:items.${s.id}.description`, { defaultValue: s.description })

/** When it works, in the window's language */
export const shortcutWhen = (s: Shortcut): string | undefined =>
  s.when && tr(`shortcuts:items.${s.id}.when`, { defaultValue: s.when })
