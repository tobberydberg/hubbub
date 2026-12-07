import { describe, expect, it } from 'vitest'
import {
  defaultRule,
  describeRule,
  fromRRule,
  presetOf,
  presetRule,
  setPosOf,
  toRRule,
  type RepeatRule
} from './repeat'

// Tuesday 24 November 2026, 14:00
const start = new Date(2026, 10, 24, 14).getTime()

describe('writing rules', () => {
  it('writes weekly rules with days and an interval', () => {
    const rule = { ...defaultRule('WEEKLY', start), interval: 2, byDay: ['WE', 'MO'] as const }
    expect(toRRule({ ...rule, byDay: [...rule.byDay] }, false)).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE')
  })

  it('writes monthly rules on days of the month or a weekday position', () => {
    expect(toRRule({ ...defaultRule('MONTHLY', start), byMonthDay: [15, 1] }, false)).toBe(
      'FREQ=MONTHLY;BYMONTHDAY=1,15'
    )
    // The 24th is the last Tuesday of November 2026
    expect(toRRule({ ...defaultRule('MONTHLY', start), monthMode: 'weekday' }, false)).toBe(
      'FREQ=MONTHLY;BYDAY=TU;BYSETPOS=-1'
    )
  })

  it('writes yearly rules in chosen months', () => {
    expect(toRRule({ ...defaultRule('YEARLY', start), byMonth: [11, 3] }, false)).toBe(
      'FREQ=YEARLY;BYMONTH=3,11'
    )
  })

  it('ends after a count, or on a day (as UTC for timed events, as a date for all-day ones)', () => {
    expect(toRRule({ ...defaultRule('DAILY', start), end: 'count', count: 5 }, false)).toBe(
      'FREQ=DAILY;COUNT=5'
    )
    const until = new Date(2026, 11, 31).getTime()
    expect(toRRule({ ...defaultRule('DAILY', start), end: 'until', until }, true)).toBe(
      'FREQ=DAILY;UNTIL=20261231'
    )
    const timed = toRRule({ ...defaultRule('DAILY', start), end: 'until', until }, false)
    expect(timed).toMatch(/^FREQ=DAILY;UNTIL=\d{8}T\d{6}Z$/)
    // Read back, it ends on the same local day
    expect(fromRRule(timed, start)?.until).toBe(until)
  })
})

describe('reading rules', () => {
  it('reads what it writes', () => {
    for (const text of [
      'FREQ=WEEKLY;INTERVAL=3;BYDAY=MO,TH',
      'FREQ=MONTHLY;BYMONTHDAY=1,15',
      'FREQ=MONTHLY;BYDAY=TU;BYSETPOS=2',
      'FREQ=YEARLY;BYMONTH=3,11;BYDAY=FR;BYSETPOS=-1',
      'FREQ=DAILY;COUNT=7'
    ]) {
      expect(toRRule(fromRRule(text, start)!, false)).toBe(text)
    }
  })

  it('reads the "2TU" form of weekday positions', () => {
    expect(fromRRule('FREQ=MONTHLY;BYDAY=2TU', start)).toMatchObject({
      monthMode: 'weekday',
      setPos: 2,
      weekday: 'TU'
    })
  })

  it('leaves rules it can’t edit alone', () => {
    expect(fromRRule('FREQ=HOURLY', start)).toBeNull()
    expect(fromRRule('FREQ=YEARLY;BYWEEKNO=20', start)).toBeNull()
    expect(fromRRule('FREQ=MONTHLY;BYDAY=1MO,3MO', start)).toBeNull()
  })
})

describe('presets and words', () => {
  it('recognises the quick choices', () => {
    expect(presetOf(presetRule('weekdays', start), start)).toBe('weekdays')
    expect(presetOf(presetRule('monthly', start), start)).toBe('monthly')
    expect(presetOf({ ...presetRule('weekly', start), interval: 2 }, start)).toBe('custom')
    expect(presetOf(null, start)).toBe('none')
  })

  it('knows the weekday’s position in the month', () => {
    expect(setPosOf(new Date(2026, 10, 10).getTime())).toBe(2)
    expect(setPosOf(new Date(2026, 10, 24).getTime())).toBe(-1)
  })

  it('describes rules in words', () => {
    expect(describeRule({ ...defaultRule('WEEKLY', start), interval: 2, byDay: ['MO', 'WE'] }, start)).toBe(
      'Every 2 weeks on Monday and Wednesday'
    )
    expect(describeRule(presetRule('weekdays', start), start)).toBe('Every weekday')
    expect(
      describeRule({ ...defaultRule('MONTHLY', start), byMonthDay: [1, 15], end: 'count', count: 6 }, start)
    ).toBe('Every month on the 1st and 15th, 6 times')
    expect(describeRule({ ...defaultRule('MONTHLY', start), monthMode: 'weekday', setPos: 2 }, start)).toBe(
      'Every month on the second Tuesday'
    )
  })
})

describe('an end read from a stored rule', () => {
  const start = new Date(2026, 0, 10, 13).getTime()

  it('is written back as it was, not as the end of its day', () => {
    for (const text of [
      'FREQ=DAILY;UNTIL=20260115T175959Z',
      'FREQ=WEEKLY;BYDAY=MO;UNTIL=20260601T080000Z',
      'FREQ=DAILY;UNTIL=20260115T100000'
    ]) {
      const rule = fromRRule(text, start)
      expect(rule?.end).toBe('until')
      expect(toRRule(rule as RepeatRule, false)).toBe(text)
      // Another part of the rule changed: the end still stays
      expect(toRRule({ ...(rule as RepeatRule), interval: 2 }, false)).toContain(text.split(';').pop())
    }
    const days = fromRRule('FREQ=DAILY;UNTIL=20260115', start) as RepeatRule
    expect(toRRule(days, true)).toBe('FREQ=DAILY;UNTIL=20260115')
  })

  it('is made again when the day is changed, or the event becomes all-day or timed', () => {
    const rule = fromRRule('FREQ=DAILY;UNTIL=20260115T175959Z', start) as RepeatRule
    const later = new Date(2026, 0, 20).getTime()
    const moved = toRRule({ ...rule, until: later }, false)
    expect(moved).not.toContain('20260115')
    expect(fromRRule(moved, start)?.until).toBe(later)
    expect(toRRule(rule, true)).toMatch(/UNTIL=\d{8}$/)
    const days = fromRRule('FREQ=DAILY;UNTIL=20260115', start) as RepeatRule
    expect(toRRule(days, false)).toMatch(/UNTIL=\d{8}T\d{6}Z$/)
  })
})

describe('in Swedish', () => {
  it('describes rules in Swedish words, with Swedish weekdays and ordinals', async () => {
    const { i18next } = await import('@renderer/i18n')
    const { setLocale } = await import('./locale')
    await i18next.changeLanguage('sv')
    setLocale('sv', 'sv-SE')
    try {
      expect(describeRule({ ...defaultRule('WEEKLY', start), interval: 2, byDay: ['MO', 'WE'] }, start)).toBe(
        'Var 2:a vecka på måndag och onsdag'
      )
      expect(describeRule(presetRule('weekdays', start), start)).toBe('Varje vardag')
      expect(
        describeRule({ ...defaultRule('MONTHLY', start), byMonthDay: [1, 15], end: 'count', count: 6 }, start)
      ).toBe('Varje månad den 1:a och 15:e, 6 gånger')
      expect(describeRule({ ...defaultRule('MONTHLY', start), monthMode: 'weekday', setPos: 2 }, start)).toBe(
        'Varje månad den andra tisdagen'
      )
      expect(describeRule({ ...defaultRule('DAILY', start), interval: 3 }, start)).toBe('Var 3:e dag')
    } finally {
      await i18next.changeLanguage('en')
      setLocale('en', 'en-GB')
    }
  })
})
