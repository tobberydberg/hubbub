import { describe, expect, it } from 'vitest'
import { distinctAddresses, rawHeaders, replyToShown, shortList } from './mail-headers'

describe('the short line of recipients', () => {
  it('shows a few names and says how many more', () => {
    const list = Array.from({ length: 67 }, (_, i) => i)
    expect(shortList(list)).toEqual({ shown: [0, 1, 2], more: 64 })
  })

  it('shows them all rather than "+1 more"', () => {
    expect(shortList([1, 2, 3, 4])).toEqual({ shown: [1, 2, 3, 4], more: 0 })
    expect(shortList([1, 2, 3, 4, 5])).toEqual({ shown: [1, 2, 3], more: 2 })
    expect(shortList([])).toEqual({ shown: [], more: 0 })
  })
})

describe('the header lines as they came', () => {
  it('ends at the first empty line, with folded lines kept', () => {
    const source =
      'From: a@example.test\r\nTo: b@example.test,\r\n c@example.test\r\nSubject: Hi\r\n\r\nBody\r\n\r\nMore'
    expect(rawHeaders(source)).toBe('From: a@example.test\nTo: b@example.test,\n c@example.test\nSubject: Hi')
  })

  it('is the whole text when there is no body', () => {
    expect(rawHeaders('From: a@example.test\nSubject: Hi\n')).toBe('From: a@example.test\nSubject: Hi')
  })
})

describe('addresses', () => {
  it('are shown once each', () => {
    expect(
      distinctAddresses([
        { email: 'Anna@example.test', name: 'Anna' },
        { email: 'anna@example.test' },
        { email: '' },
        { email: 'ben@example.test' }
      ])
    ).toEqual([{ email: 'Anna@example.test', name: 'Anna' }, { email: 'ben@example.test' }])
  })

  it('show a Reply-To only when it isn’t the sender', () => {
    const from = [{ email: 'erik@example.test' }]
    expect(replyToShown([{ email: 'ERIK@example.test' }], from)).toEqual([])
    expect(replyToShown([{ email: 'list@example.test' }], from)).toEqual([{ email: 'list@example.test' }])
    expect(replyToShown([], from)).toEqual([])
  })
})
