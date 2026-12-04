import { describe, expect, it } from 'vitest'
import {
  invitationOutOfDate,
  invitePasswordIn,
  localPassword,
  mentionsPassword,
  passwordProblem,
  PASSWORD_MAX,
  withInvitePassword,
  withoutPasswordLines
} from './meeting-password'
import { onlineMeetingIn, talkTokenIn } from './caldav'

describe('localPassword', () => {
  it('is 16 characters with lower and upper case letters, a digit and a symbol', () => {
    for (let i = 0; i < 50; i++) {
      const pw = localPassword()
      expect(pw).toHaveLength(16)
      expect(pw).toMatch(/[a-z]/)
      expect(pw).toMatch(/[A-Z]/)
      expect(pw).toMatch(/[2-9]/)
      expect(pw).toMatch(/[-.!?+=%]/)
      // Nor anything Markdown would take for formatting (the iPhone app shows descriptions as Markdown)
      expect(pw).not.toMatch(/[*_`#~[\]<>\\]/)
      // Nothing to mistake for something else when read out
      expect(pw).not.toMatch(/[0O1lI\s]/)
    }
  })

  it('differs each time', () => {
    const made = new Set(Array.from({ length: 200 }, () => localPassword()))
    expect(made.size).toBe(200)
  })
})

describe('passwordProblem', () => {
  it('takes any one-line password and leaves the policy to the server', () => {
    expect(passwordProblem('short')).toBeNull()
    expect(passwordProblem('with spaces in it')).toBeNull()
  })

  it('refuses blank, multi-line and very long ones', () => {
    expect(passwordProblem('   ')).toMatch(/spaces/)
    expect(passwordProblem('one\ntwo')).toMatch(/one line/)
    expect(passwordProblem('x'.repeat(PASSWORD_MAX + 1))).toMatch(/at most/)
  })
})

describe('the password in an invitation', () => {
  const link = 'https://cloud.example.com/index.php/call/abc123'

  it('goes right after the conversation’s link, or at the end', () => {
    expect(withInvitePassword(`Agenda\n\nTalk conversation: ${link}`, 'Xy-7pq', true)).toBe(
      `Agenda\n\nTalk conversation: ${link}\nPassword for guests: Xy-7pq`
    )
    expect(withInvitePassword('Agenda', 'Xy-7pq', true)).toBe('Agenda\n\nPassword for guests: Xy-7pq')
    expect(withInvitePassword('', 'Xy-7pq', true)).toBe('Password for guests: Xy-7pq')
  })

  it('says to ask the organizer when it’s left out, and nothing without a password', () => {
    expect(withInvitePassword('Agenda', 'Xy-7pq', false)).toBe(
      'Agenda\n\nGuests need the password from the organizer.'
    )
    expect(withInvitePassword('Agenda', null, true)).toBe('Agenda')
  })

  it('replaces what was said before, keeping the rest as it was', () => {
    const before = `Agenda\n\nTalk conversation: ${link}\nPassword for guests: old-one\n\nBring snacks`
    expect(withInvitePassword(before, 'new-one', true)).toBe(
      `Agenda\n\nTalk conversation: ${link}\nPassword for guests: new-one\n\nBring snacks`
    )
    expect(withInvitePassword(before, 'new-one', false)).toBe(
      `Agenda\n\nTalk conversation: ${link}\nGuests need the password from the organizer.\n\nBring snacks`
    )
    expect(withInvitePassword(before, null, false)).toBe(
      `Agenda\n\nTalk conversation: ${link}\n\nBring snacks`
    )
    expect(withoutPasswordLines('Agenda\n\nGuests need the password from the organizer.')).toBe('Agenda')
  })

  it('is read back, also with spaces in it', () => {
    expect(invitePasswordIn('Agenda\n\nPassword for guests: two words ')).toBe('two words')
    expect(invitePasswordIn('Guests need the password from the organizer.')).toBeUndefined()
    expect(invitePasswordIn(undefined)).toBeUndefined()
    expect(mentionsPassword('Guests need the password from the organizer.')).toBe(true)
    expect(mentionsPassword('Password for guests: x')).toBe(true)
    expect(mentionsPassword('Agenda')).toBe(false)
  })

  it('leaves the link to join found as before (the desktop and the iPhone app read it the same way)', () => {
    for (const pw of ['https://evil.example.com/index.php/call/zzz999', localPassword(), 'teams?']) {
      const text = withInvitePassword(`Talk conversation: ${link}`, pw, true)
      expect(talkTokenIn(text, 'https://cloud.example.com')).toBe('abc123')
      expect(onlineMeetingIn(text)).toBeUndefined()
    }
  })
})

describe('invitationOutOfDate', () => {
  const given = (pw: string): string => `Talk conversation: x\nPassword for guests: ${pw}`
  const ask = 'Talk conversation: x\nGuests need the password from the organizer.'

  it('fits when the invitation gives the password it should, or says to ask for it', () => {
    expect(invitationOutOfDate(given('new'), 'new', true)).toBeNull()
    expect(invitationOutOfDate(ask, 'new', false)).toBeNull()
    expect(invitationOutOfDate('Agenda', 'new', false)).toBeNull()
    expect(invitationOutOfDate('Agenda', null, false)).toBeNull()
  })

  it('says what no longer fits', () => {
    expect(invitationOutOfDate(given('old'), 'new', true)).toMatch(/old password/)
    expect(invitationOutOfDate(given('old'), 'new', false)).toMatch(/old password/)
    expect(invitationOutOfDate(ask, 'new', true)).toMatch(/doesn’t give/)
    expect(invitationOutOfDate(given('new'), 'new', false)).toMatch(/gives the password/)
    expect(invitationOutOfDate(given('old'), null, false)).toMatch(/needs? a password/)
    expect(invitationOutOfDate(ask, null, false)).toMatch(/needs? a password/)
  })
})
