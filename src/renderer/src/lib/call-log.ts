import type { ChatMessage } from '@shared/talk-types'

// The call log, read from conversations: Talk writes a system message when a call starts, when someone
// joins it, and when it ends (with how long it lasted and who took part), or that a one-to-one call went
// unanswered. Together they say who called whom, when, for how long, and which calls you missed.

export type CallDirection = 'outgoing' | 'incoming' | 'missed' | 'unanswered'

export interface CallEntry {
  /** The message that started it (or ended it, for a call whose start isn't known), for keys and jumping */
  id: number
  token: string
  direction: CallDirection
  /** Unix time */
  startedAt: number
  /** Seconds; undefined when it didn't happen or isn't known */
  duration?: number
  /** Who started it */
  startedBy: { id: string; name: string }
  /** The others in it (or who you called, or who called you) */
  people: { id: string; name: string }[]
}

const CALL = /^call_(started|joined|ended|ended_everyone|missed|tried)$/

/** Seconds from "(Duration 1:02:03)" or "(Duration 0:13)" */
export function durationOf(text: string): number | undefined {
  const m = /\(Duration ((?:\d+:)?\d+:\d\d)\)/.exec(text)
  if (!m) return undefined
  return m[1].split(':').reduce((n, part) => n * 60 + Number(part), 0)
}

const person = (m: ChatMessage): { id: string; name: string } => ({
  id: m.actorId,
  name: m.actorDisplayName || m.actorId
})

const params = (m: ChatMessage): Record<string, { type?: string; id?: string; name?: string }> =>
  m.messageParameters && !Array.isArray(m.messageParameters)
    ? (m.messageParameters as Record<string, { type?: string; id?: string; name?: string }>)
    : {}

/**
 * The calls in a conversation's messages (any order). `counterpart` is the other person in a one-to-one
 * conversation, who the call was with when the messages don't say.
 */
export function callsFrom(
  messages: ChatMessage[],
  token: string,
  selfId: string,
  counterpart?: { id: string; name: string }
): CallEntry[] {
  const sorted = messages.filter((m) => CALL.test(m.systemMessage ?? '')).sort((a, b) => a.id - b.id)
  const calls: CallEntry[] = []
  let open: { start: ChatMessage; joined: Map<string, string> } | null = null
  const others = (ids: Map<string, string>): { id: string; name: string }[] => {
    const list = [...ids].filter(([id]) => id !== selfId).map(([id, name]) => ({ id, name }))
    return list.length || !counterpart ? list : [counterpart]
  }
  for (const m of sorted) {
    switch (m.systemMessage) {
      case 'call_started':
        open = { start: m, joined: new Map([[m.actorId, person(m).name]]) }
        break
      case 'call_joined':
        open?.joined.set(m.actorId, person(m).name)
        break
      case 'call_ended':
      case 'call_ended_everyone': {
        const p = params(m)
        // Group calls name who took part (user1, user2, …); one-to-one calls don't
        const named = Object.entries(p)
          .filter(([k, v]) => /^user\d+$/.test(k) && v.type === 'user' && v.id)
          .map(([, v]) => [v.id!, v.name ?? v.id!] as [string, string])
        const took = new Map([...(open?.joined ?? []), ...named])
        const starter = open ? person(open.start) : person(m)
        const tookPart = took.has(selfId) || (!open && !named.length)
        calls.push({
          id: open?.start.id ?? m.id,
          token,
          direction: starter.id === selfId ? 'outgoing' : tookPart ? 'incoming' : 'missed',
          startedAt: open?.start.timestamp ?? m.timestamp - (durationOf(m.message) ?? 0),
          duration: durationOf(m.message),
          startedBy: starter,
          people: others(took.size ? took : new Map([[starter.id, starter.name]]))
        })
        open = null
        break
      }
      case 'call_missed':
      case 'call_tried': {
        // A one-to-one call nobody answered: the caller is its actor
        const caller = open ? person(open.start) : person(m)
        const mine = caller.id === selfId
        const p = params(m)
        const callee = p.user?.id ? { id: p.user.id, name: p.user.name ?? p.user.id } : counterpart
        calls.push({
          id: open?.start.id ?? m.id,
          token,
          direction: mine ? 'unanswered' : 'missed',
          startedAt: open?.start.timestamp ?? m.timestamp,
          startedBy: caller,
          people: mine ? (callee ? [callee] : []) : [caller]
        })
        open = null
        break
      }
    }
  }
  return calls
}
