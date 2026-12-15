import type { Room } from '@shared/talk-types'

// The conversation list as last known, kept on this computer per server: Hubbub started without a
// connection shows the sidebar from it (and messages waiting to be sent in their conversations) until the
// server answers, whose list then replaces it. What the list needs is kept, nothing that was said in the
// conversations: no last message, no call that was going on, no PIN for joining by phone.

/** How the list is kept; a number so a later Hubbub can tell what it reads */
export const KEPT_ROOMS_VERSION = 1

export interface KeptRooms {
  v: number
  rooms: Room[]
}

/** The server's list as it's kept */
export function keptRooms(rooms: Room[]): KeptRooms {
  return {
    v: KEPT_ROOMS_VERSION,
    rooms: rooms.map((r) => {
      const {
        lastMessage: _m,
        hasCall: _c,
        callFlag: _f,
        callStartTime: _s,
        attendeePin: _p,
        callRecording: _r,
        ...rest
      } = r
      return rest
    })
  }
}

const isRoom = (r: unknown): r is Room => {
  const x = r as Partial<Room> | null
  return (
    !!x &&
    typeof x === 'object' &&
    typeof x.token === 'string' &&
    !!x.token &&
    typeof x.type === 'number' &&
    typeof x.displayName === 'string'
  )
}

/**
 * The conversations in a kept list, by token: this version's, or a later one's that this Hubbub can still
 * read (one it can't make sense of is left out). Nothing kept, or unreadable: none.
 */
export function readKeptRooms(kept: unknown): Record<string, Room> {
  const list = (kept as Partial<KeptRooms> | null)?.rooms
  if (!Array.isArray(list) || typeof (kept as KeptRooms).v !== 'number') return {}
  const out: Record<string, Room> = {}
  for (const r of list) if (isRoom(r)) out[r.token] = r
  return out
}
