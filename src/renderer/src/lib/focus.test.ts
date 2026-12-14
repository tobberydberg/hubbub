import { describe, expect, it } from 'vitest'
import {
  focusReason,
  heldCount,
  heldGroups,
  hold,
  inQuietHours,
  missedOf,
  missedSummary,
  type FocusSettings,
  type Held
} from './focus'

const at = (h: number, m = 0): number => new Date(2026, 11, 2, h, m).getTime()
const all: FocusSettings = {
  busy: true,
  calls: true,
  dnd: true,
  quiet: true,
  quietFrom: '18:00',
  quietTo: '08:00'
}

describe('focus time', () => {
  it('knows quiet hours, also over midnight', () => {
    expect(inQuietHours(at(19), '18:00', '08:00')).toBe(true)
    expect(inQuietHours(at(7, 59), '18:00', '08:00')).toBe(true)
    expect(inQuietHours(at(8), '18:00', '08:00')).toBe(false)
    expect(inQuietHours(at(12), '12:00', '13:00')).toBe(true)
    expect(inQuietHours(at(13), '12:00', '13:00')).toBe(false)
    expect(inQuietHours(at(12), 'noon', '13:00')).toBe(false)
  })

  it('says why, calls first, and only for what is switched on', () => {
    expect(focusReason(all, { inCall: true, dnd: true, now: at(10) })).toBe('In a call')
    expect(focusReason(all, { inCall: false, dnd: false, busyEvent: 'Standup', now: at(10) })).toBe(
      'In Standup'
    )
    expect(
      focusReason({ ...all, busy: false }, { inCall: false, dnd: false, busyEvent: 'Standup', now: at(10) })
    ).toBeNull()
    expect(focusReason(all, { inCall: false, dnd: false, now: at(22) })).toBe('Quiet hours')
    expect(focusReason({ ...all, quiet: false }, { inCall: false, dnd: false, now: at(22) })).toBeNull()
  })

  it('sums up what came meanwhile', () => {
    expect(missedSummary({ chat: {}, mail: 0 })).toBeNull()
    expect(missedSummary({ chat: { Design: 3 }, mail: 0 })).toBe(
      'While you were focused: 3 messages in Design'
    )
    expect(missedSummary({ chat: { Design: 3, Ops: 1 }, mail: 1 })).toBe(
      'While you were focused: 4 messages in 2 conversations and 1 mail'
    )
  })
  it('sums up invitations and Nextcloud notifications too', () => {
    expect(missedSummary({ chat: {}, mail: 0, other: 2 })).toBe(
      'While you were focused: 2 other notifications'
    )
    expect(missedSummary({ chat: { Design: 1 }, mail: 2, other: 1 })).toBe(
      'While you were focused: 1 message in Design, 2 mails and 1 other notification'
    )
    expect(missedSummary({ chat: {}, mail: 1, other: 1 })).toBe(
      'While you were focused: 1 mail and 1 other notification'
    )
  })
})

const open = (): void => undefined
const chat = (room: string, author: string, text: string, at: number): Omit<Held, 'count'> => ({
  kind: 'chat',
  key: `acc/${room}`,
  accountId: 'acc',
  title: room,
  author,
  text,
  at,
  open
})
const mail = (key: string, from: string, at: number): Omit<Held, 'count'> => ({
  kind: 'mail',
  key,
  accountId: 'acc',
  title: from,
  text: 'Plan for the offsite',
  at,
  open
})

describe('what focus time holds back', () => {
  it('keeps a conversation’s messages in one row, with the latest on top', () => {
    let list: Held[] = []
    list = hold(list, chat('Design review', 'Alice Test', 'First', 1))
    list = hold(list, mail('m1', 'Bob Test', 2))
    list = hold(list, chat('Design review', 'Bob Test', 'Can we move it?', 3))
    expect(list.map((h) => h.key)).toEqual(['acc/Design review', 'm1'])
    expect(list[0]).toMatchObject({ count: 2, author: 'Bob Test', text: 'Can we move it?', at: 3 })
    expect(heldCount(list)).toBe(3)
  })

  it('counts every message one notification stands for', () => {
    let list = hold([], { ...chat('Ops', 'Alice Test', 'Third', 1), count: 3 })
    list = hold(list, chat('Ops', 'Alice Test', 'Fourth', 2))
    expect(list[0].count).toBe(4)
  })

  it('keeps the same mail or notification once', () => {
    let list = hold([], mail('m1', 'Bob Test', 1))
    list = hold(list, mail('m1', 'Bob Test', 2))
    expect(list).toHaveLength(1)
    expect(heldCount(list)).toBe(1)
  })

  it('keeps the newest rows only', () => {
    let list: Held[] = []
    for (let i = 0; i < 5; i++) list = hold(list, mail(`m${i}`, 'Bob Test', i), 3)
    expect(list.map((h) => h.key)).toEqual(['m4', 'm3', 'm2'])
  })

  it('groups them as the list shows them, newest first in each', () => {
    let list: Held[] = []
    list = hold(list, { ...mail('n1', 'Deck', 1), kind: 'nextcloud' })
    list = hold(list, chat('Ops', 'Alice Test', 'Hi', 2))
    list = hold(list, { ...mail('i1', 'Design review', 3), kind: 'invitation' })
    list = hold(list, mail('m1', 'Bob Test', 4))
    list = hold(list, chat('Design', 'Bob Test', 'Hello', 5))
    const g = heldGroups(list)
    expect(g.chat.map((h) => h.title)).toEqual(['Design', 'Ops'])
    expect(g.mail.map((h) => h.key)).toEqual(['m1'])
    expect(g.other.map((h) => h.key)).toEqual(['i1', 'n1'])
  })

  it('sums up by conversation for the notification when focus time ends', () => {
    let list: Held[] = []
    list = hold(list, chat('Design', 'Alice Test', 'a', 1))
    list = hold(list, chat('Design', 'Alice Test', 'b', 2))
    list = hold(list, mail('m1', 'Bob Test', 3))
    list = hold(list, { ...mail('n1', 'Deck', 4), kind: 'nextcloud' })
    expect(missedOf(list)).toEqual({ chat: { Design: 2 }, mail: 1, other: 1 })
    expect(missedSummary(missedOf([]))).toBeNull()
  })
})
