import { describe, expect, it } from 'vitest'
import { offerSlots, offerText, slotText } from './offer-times'

// Monday 7 December 2026, 08:00 local
const monday = new Date(2026, 11, 7, 8, 0).getTime()
const at = (day: number, h: number, m = 0): number => new Date(2026, 11, 7 + day, h, m).getTime()

describe('offerSlots', () => {
  it('finds free times in working hours, spread over the days', () => {
    const busy: [number, number][] = [[at(0, 9), at(0, 11)]]
    const slots = offerSlots(busy, monday, 30, { dayStart: 9, dayEnd: 17, count: 4 })
    expect(slots).toEqual([at(0, 11), at(0, 12), at(1, 9), at(1, 10)])
  })
  it('skips the weekend and respects one a day', () => {
    const friday = new Date(2026, 11, 11, 16, 0).getTime()
    const slots = offerSlots([], friday, 60, { dayStart: 9, dayEnd: 17, count: 2, perDay: 1 })
    expect(slots).toEqual([at(0, 16) + 4 * 86_400_000, at(7, 9)])
  })
})

describe('offerText', () => {
  it('writes the times for anyone to read, with the time zone and a booking link', () => {
    expect(slotText(at(0, 11), 30)).toBe('Monday 7 December, 11:00–11:30')
    const text = offerText([at(1, 9), at(0, 11)], 30, { name: 'Intro', url: 'https://x.test/a' })
    const lines = text.split('\n')
    expect(lines[0]).toMatch(/^Would one of these times work for you \(30 minutes, .*UTC.*\)\?$/)
    expect(lines.slice(1, 3)).toEqual([
      '- Monday 7 December, 11:00–11:30',
      '- Tuesday 8 December, 09:00–09:30'
    ])
    expect(lines[4]).toBe('Or pick a time that suits you: https://x.test/a')
  })
})
