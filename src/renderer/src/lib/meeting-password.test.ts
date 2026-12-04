import { describe, expect, it } from 'vitest'
import { localPassword, passwordProblem, PASSWORD_MAX } from './meeting-password'

describe('localPassword', () => {
  it('is 16 characters with lower and upper case letters, a digit and a symbol', () => {
    for (let i = 0; i < 50; i++) {
      const pw = localPassword()
      expect(pw).toHaveLength(16)
      expect(pw).toMatch(/[a-z]/)
      expect(pw).toMatch(/[A-Z]/)
      expect(pw).toMatch(/[2-9]/)
      expect(pw).toMatch(/[-_.!?+*#]/)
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
