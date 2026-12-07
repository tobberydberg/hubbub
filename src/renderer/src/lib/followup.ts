import { t } from '@renderer/i18n'

// The Follow up list: what you said you'd come back to, from wherever it is (starred and snoozed mail, chat
// reminders, tasks in the list "Follow up", invitations not answered, your action items in meeting notes),
// grouped by when: overdue, today, this week, later, and without a date.

export type FollowSource = 'mail-starred' | 'mail-snoozed' | 'reminder' | 'task' | 'invitation' | 'action'

export interface FollowItem {
  /** Unique within the list */
  key: string
  source: FollowSource
  title: string
  /** Where it's from: a sender, a conversation, a meeting */
  sub?: string
  /** ms; null without a date */
  due: number | null
  /** A day rather than a moment */
  allDay?: boolean
}

export type FollowGroup = 'overdue' | 'today' | 'week' | 'later' | 'none'

/** The groups' names, translated when shown */
export const GROUP_LABEL = {
  overdue: 'today:followUp.groups.overdue',
  today: 'today:followUp.groups.today',
  week: 'today:followUp.groups.week',
  later: 'today:followUp.groups.later',
  none: 'today:followUp.groups.none'
} as const satisfies Record<FollowGroup, string>

const startOfDay = (ms: number): number => {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** The end of this week: the coming Monday at midnight */
function endOfWeek(now: number): number {
  const d = new Date(startOfDay(now))
  const toMonday = (8 - d.getDay()) % 7 || 7
  d.setDate(d.getDate() + toMonday)
  return d.getTime()
}

export function groupOf(item: Pick<FollowItem, 'due' | 'allDay'>, now: number): FollowGroup {
  if (item.due === null) return 'none'
  const today = startOfDay(now)
  const tomorrow = new Date(today)
  tomorrow.setDate(tomorrow.getDate() + 1)
  // A day is overdue once it's over; a time once it's passed
  if (item.allDay ? item.due < today : item.due < now) return 'overdue'
  if (item.due < tomorrow.getTime()) return 'today'
  if (item.due < endOfWeek(now)) return 'week'
  return 'later'
}

/** The list in its groups, soonest first in each, empty groups left out */
export function groupFollowUps<T extends FollowItem>(
  items: T[],
  now: number
): { group: FollowGroup; label: string; items: T[] }[] {
  const order: FollowGroup[] = ['overdue', 'today', 'week', 'later', 'none']
  const by = new Map<FollowGroup, T[]>(order.map((g) => [g, []]))
  for (const i of items) by.get(groupOf(i, now))!.push(i)
  return order
    .map((group) => ({
      group,
      label: t(GROUP_LABEL[group]),
      items: by
        .get(group)!
        .sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity) || a.title.localeCompare(b.title))
    }))
    .filter((g) => g.items.length)
}

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

/**
 * When an action item is due, as written after it: a weekday ("Fri", "friday": the next one from the
 * meeting), a date ("2026-12-04", "4/12" is left alone as ambiguous), "today" or "tomorrow". null when it
 * says nothing that's a date.
 */
export function dueFrom(text: string | undefined, from: number): number | null {
  if (!text) return null
  const t = text.trim().toLowerCase()
  const day = startOfDay(from)
  if (t === 'today') return day
  if (t === 'tomorrow') return day + 86_400_000
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t)
  if (iso) return new Date(+iso[1], +iso[2] - 1, +iso[3]).getTime()
  const w = WEEKDAYS.findIndex((d) => t.startsWith(d))
  if (w >= 0) {
    const d = new Date(day)
    const ahead = (w - d.getDay() + 7) % 7 || 7
    d.setDate(d.getDate() + ahead)
    return d.getTime()
  }
  return null
}

/** Ticks an action item off in a note's text (the first open one with this text) */
export function tickActionItem(markdown: string, text: string): string {
  const lines = markdown.split('\n')
  const i = lines.findIndex((l) => /^\s*[-*]\s+\[ \]/.test(l) && l.includes(text))
  if (i < 0) return markdown
  lines[i] = lines[i].replace('[ ]', '[x]')
  return lines.join('\n')
}
