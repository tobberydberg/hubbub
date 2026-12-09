// The left bar's buttons for a server: its parts (Chat, Calendar, …) and your shortcuts, in the usual
// order or as dragged into.

export type ModeId =
  'chat' | 'mail' | 'calls' | 'calendar' | 'contacts' | 'files' | 'notes' | 'tasks' | 'deck' | 'assistant'
const DEFAULT_ORDER: ModeId[] = [
  'chat',
  'mail',
  'calls',
  'calendar',
  'contacts',
  'files',
  'notes',
  'tasks',
  'deck',
  'assistant'
]

/** A shortcut's place in the order */
export const shortcutKey = (id: string): string => `sc:${id}`

/**
 * The buttons in the order chosen: parts not placed yet keep their usual place, shortcuts not placed yet
 * come last, and anything gone (a removed shortcut) is left out
 */
export function modeOrder(chosen: string[], shortcuts: string[] = []): string[] {
  const valid = new Set<string>([...DEFAULT_ORDER, ...shortcuts.map(shortcutKey)])
  const out = [...new Set(chosen.filter((m) => valid.has(m)))]
  for (const [i, m] of DEFAULT_ORDER.entries()) {
    if (out.includes(m)) continue
    // After the one before it in the usual order, or first
    const before = DEFAULT_ORDER.slice(0, i)
      .reverse()
      .find((x) => out.includes(x))
    out.splice(before ? out.indexOf(before) + 1 : 0, 0, m)
  }
  for (const id of shortcuts) if (!out.includes(shortcutKey(id))) out.push(shortcutKey(id))
  return out
}

export type FilesList = 'recent' | 'favorites' | 'shared-with-you' | 'shared-by-you' | 'whiteboards'

/** What a shortcut opens */
export type ShortcutTarget =
  | { kind: 'folder'; path: string }
  /** One of Files' lists: Recent, Favorites, the shares, Whiteboards */
  | { kind: 'files-list'; list: FilesList }
  | { kind: 'file'; path: string; fileId: string; mime?: string }
  | { kind: 'whiteboard'; path?: string; fileId: string }
  | { kind: 'note'; noteId: number }
  | { kind: 'conversation'; token: string }
  | { kind: 'link'; url: string; inside: boolean }
  /** A mail folder: its mail account and its id there */
  | { kind: 'mailbox'; account: string; folder: string }

export interface RailShortcut {
  id: string
  name: string
  /** The icon's name (see SHORTCUT_ICONS in the bar) */
  icon: string
  target: ShortcutTarget
}

/** The icon a shortcut starts with */
export function defaultIcon(t: ShortcutTarget): string {
  if (t.kind === 'files-list')
    return {
      recent: 'clock',
      favorites: 'star',
      'shared-with-you': 'users',
      'shared-by-you': 'share',
      whiteboards: 'whiteboard'
    }[t.list]
  return {
    folder: 'folder',
    file: 'file',
    whiteboard: 'whiteboard',
    note: 'note',
    conversation: 'chat',
    link: 'globe',
    mailbox: 'mail'
  }[t.kind]
}
