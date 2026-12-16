import { NotificationLevel, type Room } from '@shared/talk-types'

// The lists at the top of the chat's sidebar besides Threads: Unread, every conversation with something
// new, and Drafts, what you started writing and didn't send (kept per conversation and per thread, see
// Composer), each newest first.

/** The conversations with unread messages, newest first (archived ones only when they're shown) */
export function unreadRooms(rooms: Room[], showArchived: boolean): Room[] {
  return rooms
    .filter(
      (r) =>
        r.unreadMessages > 0 &&
        // Breakout rooms show under their conversation
        r.objectType !== 'room' &&
        (showArchived || !r.isArchived)
    )
    .sort((a, b) => b.lastActivity - a.lastActivity)
}

/** What Unread counts: the unread messages of the conversations that aren't muted (as in the sidebar) */
export const unreadCount = (rooms: Room[]): number =>
  rooms.reduce((n, r) => (r.notificationLevel === NotificationLevel.Never ? n : n + r.unreadMessages), 0)

/** An unsent message, in a conversation or in one of its threads */
export interface ChatDraft {
  /** Its key among the drafts: `server/token`, with `#root` for a thread's */
  key: string
  token: string
  /** The thread's first message, for a draft written in a thread */
  rootId: number | null
  text: string
  /** When it was last changed (ms); null for one kept from before drafts had a time */
  at: number | null
}

/** A server's unsent drafts, newest first; those without a time (from before) come last */
export function draftsOf(
  accountId: string,
  drafts: Record<string, string>,
  times: Record<string, number>
): ChatDraft[] {
  const prefix = `${accountId}/`
  const out: ChatDraft[] = []
  for (const [key, text] of Object.entries(drafts)) {
    if (!key.startsWith(prefix) || !text.trim()) continue
    const [token, root] = key.slice(prefix.length).split('#')
    if (!token) continue
    const rootId = root ? Number(root) : null
    out.push({
      key,
      token,
      rootId: rootId !== null && Number.isFinite(rootId) ? rootId : null,
      text,
      at: times[key] ?? null
    })
  }
  return out.sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
}

/**
 * When each draft was last changed: those that changed between `before` and `after` get `now`, those gone
 * lose their time. The same object when nothing changed.
 */
export function stampDrafts(
  before: Record<string, string>,
  after: Record<string, string>,
  times: Record<string, number>,
  now: number
): Record<string, number> {
  let next: Record<string, number> | null = null
  const change = (): Record<string, number> => (next ??= { ...times })
  for (const [key, text] of Object.entries(after))
    if (before[key] !== text && text.trim()) change()[key] = now
  for (const key of Object.keys(times)) if (!after[key]?.trim()) delete change()[key]
  return next ?? times
}
