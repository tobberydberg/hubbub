// The left bar's buttons for a server: its parts (Today, Chat, Calendar, …) and your shortcuts, in the usual
// order or as dragged into.

export type ModeId =
  | 'today'
  | 'chat'
  | 'mail'
  | 'calendar'
  | 'activity'
  | 'contacts'
  | 'files'
  | 'notes'
  | 'tasks'
  | 'deck'
  | 'assistant'
const DEFAULT_ORDER: ModeId[] = [
  'today',
  'chat',
  'mail',
  'calendar',
  'activity',
  'contacts',
  'files',
  'notes',
  'tasks',
  'deck',
  'assistant'
]

/**
 * Parts that start under More, on the bar and under the dock, until you place them elsewhere (`placed`):
 * those added later that would crowd a left bar set up before. None now: Activity started there until Calls
 * folded into it (see foldCalls).
 */
export const MORE_AT_FIRST: readonly string[] = []

/** The left bar's arrangement, as kept in the preferences */
export interface RailPlaces {
  railOrder: string[]
  railMore: string[]
  railPlaced: string[]
}

/**
 * Calls folded into Activity (with Follow up and Whiteboards): an arrangement made before keeps its places.
 * Activity takes Calls' place, in the order and on the bar or under More, unless you had placed Activity
 * yourself, when it stays where you put it. Null when there's no Calls left to fold.
 */
export function foldCalls(p: RailPlaces): RailPlaces | null {
  if (![p.railOrder, p.railMore, p.railPlaced].some((l) => l.includes('calls'))) return null
  const own = p.railPlaced.includes('activity')
  const fold = (list: string[]): string[] =>
    own
      ? list.filter((m) => m !== 'calls')
      : list.filter((m) => m !== 'activity').map((m) => (m === 'calls' ? 'activity' : m))
  return {
    railOrder: fold(p.railOrder),
    railMore: fold(p.railMore),
    railPlaced: p.railPlaced.filter((m) => m !== 'calls' && m !== 'activity')
  }
}

/** Those of MORE_AT_FIRST still under More, not placed elsewhere */
export const keptUnderMore = (placed: string[]): string[] => MORE_AT_FIRST.filter((m) => !placed.includes(m))

/** The bar's buttons under More: those put there, and those that start there and haven't been placed */
export const underMore = (railMore: string[], placed: string[]): string[] => [
  ...railMore,
  ...keptUnderMore(placed).filter((m) => !railMore.includes(m))
]

/** A button put under More (`under`) or taken out of it, on the bar or in the dock: the lists as they then are */
export function placeMore(
  railMore: string[],
  placed: string[],
  id: string,
  under: boolean
): { railMore: string[]; railPlaced: string[] } {
  if (!MORE_AT_FIRST.includes(id)) return { railMore: setUnderMore(railMore, id, under), railPlaced: placed }
  return {
    railMore: railMore.filter((m) => m !== id),
    railPlaced: under ? placed.filter((m) => m !== id) : [...new Set([...placed, id])]
  }
}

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

/**
 * The two styles of the left bar: "bar", the apps on a bar at the far left (with their names), and "dock",
 * no bar, the apps in a dock at the bottom of the sidebar with the server's switcher at its top
 */
export type RailStyle = 'bar' | 'dock'

/** The bar: the buttons shown on it and those put under More, each in the order chosen */
export function barSplit(shown: string[], underMore: string[]): { bar: string[]; more: string[] } {
  const more = new Set(underMore)
  return { bar: shown.filter((m) => !more.has(m)), more: shown.filter((m) => more.has(m)) }
}

/** Puts a button under More (or back on the bar) */
export function setUnderMore(underMore: string[], id: string, under: boolean): string[] {
  const rest = underMore.filter((m) => m !== id)
  return under ? [...rest, id] : rest
}

/** A dock button's least width and the room between two, in pixels (as in app.css: .rail-dock) */
export const DOCK_SLOT = 40
export const DOCK_GAP = 2
/** What the sidebar's width leaves for the dock's buttons: its edges, margins and padding */
export const DOCK_INSET = 25

/** How many buttons a dock this wide has room for (More takes one of them) */
export function dockRoom(width: number, slot = DOCK_SLOT, gap = DOCK_GAP): number {
  return Math.max(0, Math.floor((width + gap) / (slot + gap)))
}

/**
 * The dock: the first buttons that fit, and the rest under More. When they don't all fit, More takes the
 * last place. Those `kept` under More (see MORE_AT_FIRST) are under it wherever they are in the order.
 */
export function dockSplit(
  shown: string[],
  room: number,
  kept: string[] = []
): { dock: string[]; more: string[] } {
  const rest = shown.filter((m) => !kept.includes(m))
  const more = rest.length < shown.length
  if (!more && rest.length <= room) return { dock: rest, more: [] }
  const dock = rest.slice(0, more && rest.length < room ? rest.length : Math.max(0, room - 1))
  return { dock, more: shown.filter((m) => !dock.includes(m)) }
}

/** With the sidebar hidden, the dock in the top bar: a few buttons in a narrow window, more in a wide one */
export function topDockRoom(windowWidth: number): number {
  return Math.max(2, Math.min(8, Math.floor((windowWidth - 700) / 60)))
}

/** The order with `id` moved just before or after `target` */
export function placeBy(order: string[], id: string, target: string, after: boolean): string[] {
  if (id === target || !order.includes(target)) return order
  const next = order.filter((m) => m !== id)
  const at = next.indexOf(target)
  next.splice(after ? at + 1 : at, 0, id)
  return next
}

/**
 * The order with `id` one place up (-1) or down (1) among `shown`, the buttons it's shown with (others in
 * the order, such as a part switched off, keep their places); null when it's already first or last
 */
export function moveAmong(order: string[], id: string, shown: string[], d: -1 | 1): string[] | null {
  const at = shown.indexOf(id)
  const other = at < 0 ? undefined : shown[at + d]
  return other ? placeBy(order, id, other, d > 0) : null
}

/** The dock: a button in it moved under More, swapping places with the first one there */
export function outOfDock(order: string[], id: string, more: string[]): string[] | null {
  return more[0] && !more.includes(id) ? placeBy(order, id, more[0], true) : null
}

/** The dock: a button under More moved into the dock's last place, the one there going under More */
export function intoDock(order: string[], id: string, dock: string[]): string[] | null {
  const last = dock[dock.length - 1]
  if (dock.includes(id)) return null
  return last ? placeBy(order, id, last, false) : [id, ...order.filter((m) => m !== id)]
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
