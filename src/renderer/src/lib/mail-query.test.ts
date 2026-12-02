import { describe, expect, it } from 'vitest'
import { nextcloudFilter, parseQuery } from './mail-query'

describe('parseQuery', () => {
  it('is nothing for an empty search', () => {
    expect(parseQuery('  ')).toBeNull()
  })

  it('reads words and operators', () => {
    expect(parseQuery('budget from:anna subject:"audit findings" is:unread has:attachment')).toEqual({
      text: ['budget'],
      from: 'anna',
      subject: 'audit findings',
      unread: true,
      hasAttachment: true
    })
  })

  it('turns is: around with a minus, and reads dates', () => {
    const q = parseQuery('-is:unread -is:starred after:2026-01-02 before:2026-02-01 label:work')
    expect(q?.unread).toBe(false)
    expect(q?.starred).toBe(false)
    expect(q?.label).toBe('work')
    expect(new Date(q?.after ?? 0).getDate()).toBe(2)
    expect(new Date(q?.before ?? 0).getMonth()).toBe(1)
  })

  it('keeps what it doesn’t know as words', () => {
    expect(parseQuery('is:whatever before:soon http://x')).toEqual({
      text: ['is:whatever', 'before:soon', 'http://x']
    })
  })
})

describe('nextcloudFilter', () => {
  it('looks for words in sender, recipients and subject', () => {
    expect(nextcloudFilter(parseQuery('team lunch'))).toBe(
      'subject:team%20lunch from:team%20lunch to:team%20lunch match:anyof'
    )
  })
  it('writes operators as Nextcloud Mail reads them', () => {
    expect(nextcloudFilter(parseQuery('from:a@b.c is:unread has:attachment after:2026-01-01'))).toBe(
      `from:a%40b.c is:unread flags:attachments start:${new Date(2026, 0, 1).getTime() / 1000}`
    )
  })
})
