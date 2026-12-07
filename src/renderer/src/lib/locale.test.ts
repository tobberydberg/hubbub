import { describe, expect, it } from 'vitest'
import { localeFor, resolveLanguage, systemLanguage, weekStart } from './locale'

describe('language', () => {
  it('follows the system when it is Swedish, else English', () => {
    expect(systemLanguage(['sv-SE', 'en-US'])).toBe('sv')
    expect(systemLanguage(['sv'])).toBe('sv')
    expect(systemLanguage(['en-US', 'sv-SE'])).toBe('en')
    expect(systemLanguage(['de-DE'])).toBe('en')
    expect(systemLanguage([])).toBe('en')
  })

  it('takes a chosen language over the system', () => {
    expect(resolveLanguage('en', ['sv-SE'])).toBe('en')
    expect(resolveLanguage('sv', ['en-US'])).toBe('sv')
    expect(resolveLanguage('system', ['sv-SE'])).toBe('sv')
    expect(resolveLanguage(undefined, ['de-DE'])).toBe('en')
  })
})

describe('formats', () => {
  it('uses the system’s formats when it speaks the language', () => {
    expect(localeFor('en', ['en-US'])).toBe('en-US')
    expect(localeFor('sv', ['sv-FI', 'en-US'])).toBe('sv-FI')
    expect(localeFor('en', ['sv-SE', 'en-GB'])).toBe('en-GB')
  })

  it('else the language with the system’s region, or its usual formats', () => {
    expect(localeFor('en', ['sv-SE'])).toBe('en-SE')
    expect(localeFor('sv', ['en-US'])).toMatch(/^sv-(US|SE)$/)
    expect(localeFor('en', ['sv'])).toBe('en-GB')
    expect(localeFor('sv', [])).toBe('sv-SE')
  })

  it('starts the week as the locale does', () => {
    expect(weekStart('sv-SE')).toBe(1)
    expect(weekStart('en-GB')).toBe(1)
    expect(weekStart('en-US')).toBe(0)
  })
})
