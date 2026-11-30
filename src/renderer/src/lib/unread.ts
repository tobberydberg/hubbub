import type { ChatMessage, Room } from '@shared/talk-types'
import { isCollapsedReply } from './messages'

// Talk counts every message after the read marker as unread, replies in threads included. Replies that
// show only in their thread are unread in the Threads view instead, as in Mattermost's collapsed reply
// threads: the conversation counts only what shows in it.

export interface ThreadOpts {
  collapseReplies: boolean
  nativeThreads: boolean
}

/**
 * How many of a conversation's unread messages show only in their threads, from the messages loaded.
 * What isn't loaded counts in the conversation, so an unread message always shows somewhere.
 */
export function unreadInThreads(
  room: Pick<Room, 'unreadMessages' | 'lastReadMessage'>,
  chat: { ids: number[]; byId: Record<number, ChatMessage> } | undefined,
  opts: ThreadOpts,
  selfId: string | undefined
): number {
  if (room.unreadMessages <= 0 || !chat) return 0
  let count = 0
  for (let i = chat.ids.length - 1; i >= 0; i--) {
    const id = chat.ids[i]
    if (id <= room.lastReadMessage) break
    const m = chat.byId[id]
    if (!m || m.systemMessage || (m.actorType === 'users' && m.actorId === selfId)) continue
    if (isCollapsedReply(m, chat.byId, opts)) count++
  }
  return Math.min(count, room.unreadMessages)
}

/** The conversation as its own chat shows it: without the unread replies that are in threads */
export function withoutThreadReplies(room: Room, inThreads: number): Room {
  if (inThreads <= 0) return room
  const unread = Math.max(0, room.unreadMessages - inThreads)
  return unread > 0
    ? { ...room, unreadMessages: unread }
    : { ...room, unreadMessages: 0, unreadMention: false, unreadMentionDirect: false }
}
