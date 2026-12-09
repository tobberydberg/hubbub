import { describe, expect, it, vi } from 'vitest'

vi.mock('@renderer/i18n', () => ({ t: (k: string) => k }))
const { calendarItems, sameEvent } = await import('./mail-calendar')

const event = (uid: string, extra = '', summary = uid) =>
  `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTAMP:20261209T080000Z\r\nDTSTART:20261215T100000Z\r\nDTEND:20261215T110000Z\r\nSUMMARY:${summary}\r\n${extra}END:VEVENT\r\n`
const cal = (body: string, method = 'REQUEST') =>
  `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//test//EN\r\nMETHOD:${method}\r\n${body}END:VCALENDAR\r\n`

describe('calendarItems', () => {
  it('one item per event, in order, the part’s method kept and METHOD left out of what is stored', () => {
    const items = calendarItems([
      { method: 'REQUEST', ics: cal(event('a')) },
      { method: 'PUBLISH', ics: cal(event('b') + event('c'), 'PUBLISH') }
    ])
    expect(items.map((i) => [i.method, i.uid])).toEqual([
      ['REQUEST', 'a'],
      ['PUBLISH', 'b'],
      ['PUBLISH', 'c']
    ])
    expect(items[0].ics).not.toContain('METHOD')
    expect(items[0].ics).toContain('UID:a')
  })
  it('the same event twice once, as its newest version', () => {
    const items = calendarItems([
      { method: 'REQUEST', ics: cal(event('a', 'SEQUENCE:1\r\n', 'Old')) },
      { method: 'REQUEST', ics: cal(event('a', 'SEQUENCE:2\r\n', 'New')) },
      { method: 'REQUEST', ics: cal(event('a', 'SEQUENCE:2\r\n', 'Same again')) }
    ])
    expect(items).toHaveLength(1)
    expect(items[0].ics).toContain('SUMMARY:New')
  })
  it('a part that is not a calendar stays, as it is, to be shown', () => {
    expect(calendarItems([{ method: '', ics: 'nonsense' }])).toEqual([
      { method: '', ics: 'nonsense', uid: '' }
    ])
  })
})

describe('sameEvent', () => {
  it('the same event, however it was written down', () => {
    const stored = cal(
      'BEGIN:VEVENT\r\nUID:a\r\nDTSTAMP:20270101T000000Z\r\nSUMMARY:a\r\nDTEND:20261215T110000Z\r\nDTSTART:20261215T100000Z\r\nEND:VEVENT\r\n'
    )
    expect(sameEvent(stored, cal(event('a')))).toBe(true)
    expect(sameEvent(cal(event('a', 'SEQUENCE:0\r\n')), cal(event('a')))).toBe(true)
  })
  it('not when its time, title or version changed', () => {
    expect(sameEvent(cal(event('a')), cal(event('a', '', 'Other')))).toBe(false)
    expect(sameEvent(cal(event('a')), cal(event('a', 'SEQUENCE:3\r\n')))).toBe(false)
    expect(sameEvent(cal(event('a')), cal(event('a', 'LOCATION:Room 2\r\n')))).toBe(false)
    expect(sameEvent('broken', cal(event('a')))).toBe(false)
  })
})
