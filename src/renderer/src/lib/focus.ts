// Focus time: while you're in a busy meeting, in a call, on Do not disturb, or in your quiet hours, only VIPs
// (and calls) reach you, and mentions if you like; what came meanwhile is summed up when it ends.

export interface FocusSettings {
  busy: boolean
  calls: boolean
  dnd: boolean
  quiet: boolean
  /** "HH:MM" */
  quietFrom: string
  quietTo: string
}

export interface FocusNow {
  /** A meeting going on that blocks the time (not free, not all day), its title */
  busyEvent?: string
  inCall: boolean
  dnd: boolean
  now: number
}

const minutesOf = (hhmm: string): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim())
  if (!m || +m[1] > 23 || +m[2] > 59) return null
  return +m[1] * 60 + +m[2]
}

/** Whether a moment is in the quiet hours (which may run over midnight) */
export function inQuietHours(now: number, from: string, to: string): boolean {
  const a = minutesOf(from)
  const b = minutesOf(to)
  if (a === null || b === null || a === b) return false
  const d = new Date(now)
  const t = d.getHours() * 60 + d.getMinutes()
  return a < b ? t >= a && t < b : t >= a || t < b
}

/** Why it's focus time now, in words; null when it isn't */
export function focusReason(s: FocusSettings, n: FocusNow): string | null {
  if (s.calls && n.inCall) return 'In a call'
  if (s.dnd && n.dnd) return 'Do not disturb'
  if (s.busy && n.busyEvent) return `In ${n.busyEvent}`
  if (s.quiet && inQuietHours(n.now, s.quietFrom, s.quietTo)) return 'Quiet hours'
  return null
}

export interface Missed {
  /** Messages by conversation name */
  chat: Record<string, number>
  mail: number
}

/** "While you were focused: 5 messages in 2 conversations and 1 mail" */
export function missedSummary(m: Missed): string | null {
  const rooms = Object.keys(m.chat)
  const messages = Object.values(m.chat).reduce((a, b) => a + b, 0)
  const parts = [
    messages
      ? `${messages} ${messages === 1 ? 'message' : 'messages'} in ${
          rooms.length === 1 ? rooms[0] : `${rooms.length} conversations`
        }`
      : '',
    m.mail ? `${m.mail} ${m.mail === 1 ? 'mail' : 'mails'}` : ''
  ].filter(Boolean)
  return parts.length ? `While you were focused: ${parts.join(' and ')}` : null
}
