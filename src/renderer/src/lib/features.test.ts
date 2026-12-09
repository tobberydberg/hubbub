import { describe, expect, it } from 'vitest'
import { shownFromAnswer } from './features'

describe('shownFromAnswer', () => {
  it('follows the answer to what is asked', () => {
    expect(shownFromAnswer({ key: 'a/mail/imap', has: true }, 'a/mail/imap')).toBe(true)
    expect(shownFromAnswer({ key: 'a/mail/imap', has: false }, 'a/mail/imap')).toBe(false)
  })
  it("keeps Mail shown while a changed mail account is asked about (it doesn't blink away)", () => {
    expect(shownFromAnswer({ key: 'a/mail/nextcloud', has: true }, 'a/mail/imap')).toBe(true)
    expect(shownFromAnswer({ key: 'a/mail/nextcloud', has: false }, 'a/mail/imap')).toBe(false)
  })
  it("never takes another server's or part's answer, and nothing before the first", () => {
    expect(shownFromAnswer({ key: 'b/mail/imap', has: true }, 'a/mail/imap')).toBe(false)
    expect(shownFromAnswer({ key: 'a/whiteboard/', has: true }, 'a/mail/imap')).toBe(false)
    expect(shownFromAnswer(null, 'a/mail/imap')).toBe(false)
  })
})
