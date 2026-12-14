import { describe, expect, it } from 'vitest'
import { ACCOUNT_NAME_MAX, cleanAccountName, mailAccountLabel, withAccountName } from './mail-accounts'

const a = { id: 'a1', email: 'alex@example.com' }

describe('mailAccountLabel', () => {
  it('is the name given, else the address', () => {
    expect(mailAccountLabel({ a1: 'Collab work' }, a)).toBe('Collab work')
    expect(mailAccountLabel({ other: 'Home' }, a)).toBe('alex@example.com')
    expect(mailAccountLabel(undefined, a)).toBe('alex@example.com')
  })

  it('takes a blank name for none', () => {
    expect(mailAccountLabel({ a1: '   ' }, a)).toBe('alex@example.com')
  })

  it('falls back when the account isn’t known', () => {
    expect(mailAccountLabel({}, undefined, 'a1')).toBe('a1')
    expect(mailAccountLabel({}, { id: 'x', email: '' }, 'x')).toBe('x')
  })
})

describe('cleanAccountName', () => {
  it('tidies spaces and cuts long names', () => {
    expect(cleanAccountName('  Collab   work ')).toBe('Collab work')
    expect(cleanAccountName('x'.repeat(100))).toHaveLength(ACCOUNT_NAME_MAX)
  })
})

describe('withAccountName', () => {
  it('sets a name and takes an empty one away', () => {
    const named = withAccountName({ b: 'Home' }, 'a1', ' Work ')
    expect(named).toEqual({ b: 'Home', a1: 'Work' })
    expect(withAccountName(named, 'a1', '  ')).toEqual({ b: 'Home' })
    expect(withAccountName(undefined, 'a1', '')).toEqual({})
  })
})
