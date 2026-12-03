import { describe, expect, it } from 'vitest'
import { focusReason, inQuietHours, missedSummary, type FocusSettings } from './focus'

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
})
