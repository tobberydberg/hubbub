import { describe, expect, it } from 'vitest'
import { dueFrom, groupFollowUps, groupOf, tickActionItem, type FollowItem } from './followup'

// Wednesday 2 December 2026, 10:00 local
const now = new Date(2026, 11, 2, 10, 0).getTime()
const at = (d: number, h = 0, m = 0): number => new Date(2026, 11, d, h, m).getTime()

describe('follow up groups', () => {
  it('sorts by when', () => {
    expect(groupOf({ due: at(2, 9) }, now)).toBe('overdue')
    expect(groupOf({ due: at(2), allDay: true }, now)).toBe('today')
    expect(groupOf({ due: at(1), allDay: true }, now)).toBe('overdue')
    expect(groupOf({ due: at(2, 15) }, now)).toBe('today')
    expect(groupOf({ due: at(4, 9) }, now)).toBe('week')
    expect(groupOf({ due: at(6, 23) }, now)).toBe('week')
    expect(groupOf({ due: at(7, 9) }, now)).toBe('later')
    expect(groupOf({ due: null }, now)).toBe('none')
  })

  it('keeps the order of the groups and leaves out empty ones', () => {
    const items: FollowItem[] = [
      { key: 'a', source: 'task', title: 'Later', due: at(20) },
      { key: 'b', source: 'mail-starred', title: 'Starred', due: null },
      { key: 'c', source: 'reminder', title: 'Late', due: at(1, 9) },
      { key: 'd', source: 'task', title: 'Earlier late', due: at(1, 8) }
    ]
    const g = groupFollowUps(items, now)
    expect(g.map((x) => x.label)).toEqual(['Overdue', 'Later', 'No date'])
    expect(g[0].items.map((i) => i.key)).toEqual(['d', 'c'])
  })
})

describe('due dates of action items', () => {
  it('reads weekdays from the meeting on, dates, today and tomorrow', () => {
    expect(dueFrom('Fri', now)).toBe(at(4))
    expect(dueFrom('wednesday', now)).toBe(at(9))
    expect(dueFrom('2026-12-24', now)).toBe(at(24))
    expect(dueFrom('tomorrow', now)).toBe(at(3))
    expect(dueFrom('Anna', now)).toBeNull()
    expect(dueFrom(undefined, now)).toBeNull()
  })
})

describe('ticking an action item off', () => {
  it('ticks the first open one with the text', () => {
    const note =
      '## Action items\n- [x] Send the slides · you\n- [ ] Send the slides · you · Fri\n- [ ] Other'
    expect(tickActionItem(note, 'Send the slides')).toBe(
      '## Action items\n- [x] Send the slides · you\n- [x] Send the slides · you · Fri\n- [ ] Other'
    )
    expect(tickActionItem(note, 'Nothing like it')).toBe(note)
  })
})
