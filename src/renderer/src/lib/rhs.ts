import type { AccountView, RhsState } from '@renderer/store/app'

// The right-hand panel, as in Mattermost: a thread (or the chat's other panels) stays open while you
// move between conversations, and is put away while the chat doesn't show (Mail, Files, another
// server …), to come back as you left it.

/** The views beside which the chat's panels show */
const CHAT_VIEWS: AccountView[] = ['room', 'threads', 'unread', 'drafts', 'today', 'activity', 'followup']

export const chatShows = (view: AccountView | undefined): boolean => !!view && CHAT_VIEWS.includes(view)

/** A panel of the chat (rather than a calendar event, or someone, which show anywhere) */
export const isChatPanel = (rhs: RhsState): boolean => rhs.type !== 'event' && rhs.type !== 'person'

/** The panel after opening another conversation of the server: a thread, search results and reminders
 *  stay, the conversation's own panels (members, info, …) follow to the new one, a summary closes */
export function rhsForRoom(rhs: RhsState | null, accountId: string, token: string): RhsState | null {
  if (!rhs || rhs.accountId !== accountId) return rhs
  switch (rhs.type) {
    case 'members':
    case 'info':
    case 'shared':
    case 'scheduled':
      return rhs.token === token ? rhs : { ...rhs, token }
    case 'summary':
      return rhs.token === token ? rhs : null
    default:
      return rhs
  }
}

/** Whether the panel is about a conversation the server no longer has for you (left, removed) */
export function rhsGone(rhs: RhsState, rooms: Record<string, unknown>): boolean {
  return 'token' in rhs && !rooms[rhs.token]
}

export interface RhsPlace {
  rhs: RhsState | null
  /** The chat's panel of each server while it doesn't show */
  chatRhs: Record<string, RhsState>
  activeAccountId: string | null
  /** What the active server shows */
  view?: AccountView
}

/** Puts the chat's panel away while the chat doesn't show, and back when it does again (unless
 *  something else is open there) */
export function placeRhs(p: RhsPlace): void {
  const shows = chatShows(p.view)
  if (p.rhs && isChatPanel(p.rhs) && (p.rhs.accountId !== p.activeAccountId || !shows)) {
    p.chatRhs[p.rhs.accountId] = p.rhs
    p.rhs = null
  }
  const id = p.activeAccountId
  if (!p.rhs && shows && id && p.chatRhs[id]) {
    p.rhs = p.chatRhs[id]
    delete p.chatRhs[id]
  }
}
