import { describe, expect, it } from 'vitest'
import {
  CONSUMER_TENANT,
  cleanParts,
  consentRefused,
  isPersonal,
  lacksLater,
  msScopes,
  tenantOfIdToken
} from './microsoft'

const token = (claims: object): string =>
  `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify(claims)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')}.sig`

describe('msScopes', () => {
  const all = { mail: true, calendar: true, contacts: true }
  it('asks only for what the parts turned on need', () => {
    expect(msScopes({ mail: false, calendar: false, contacts: true })).toEqual([
      'offline_access',
      'openid',
      'profile',
      'User.Read',
      'Contacts.ReadWrite'
    ])
  })
  it('leaves the directory out for an account kept from before it (no directory part)', () => {
    expect(msScopes(all)).not.toContain('User.ReadBasic.All')
    expect(msScopes(all)).not.toContain('People.Read')
    expect(msScopes({ ...all, directory: false })).not.toContain('User.ReadBasic.All')
  })
  it('asks for the directory’s permissions when it is on', () => {
    expect(msScopes({ ...all, directory: true })).toEqual(
      expect.arrayContaining(['User.ReadBasic.All', 'People.Read'])
    )
  })
  it('asks to keep labels’ colours with mail', () => {
    expect(msScopes({ mail: true, calendar: false, contacts: false })).toContain('MailboxSettings.ReadWrite')
    expect(msScopes({ mail: false, calendar: true, contacts: false })).not.toContain(
      'MailboxSettings.ReadWrite'
    )
  })
  it('never asks for them for a personal account', () => {
    const s = msScopes({ ...all, directory: true }, true)
    expect(s).not.toContain('User.ReadBasic.All')
    expect(s).not.toContain('People.Read')
  })
})

describe('cleanParts', () => {
  it('makes booleans of what the window sent, and the directory off when missing', () => {
    expect(cleanParts({ mail: 1, calendar: '', contacts: 'yes' })).toEqual({
      mail: true,
      calendar: false,
      contacts: true,
      directory: false
    })
    expect(cleanParts(undefined)).toEqual({ mail: false, calendar: false, contacts: false, directory: false })
  })
  it('keeps the directory for a work account, never for a personal one', () => {
    expect(cleanParts({ directory: true }).directory).toBe(true)
    expect(cleanParts({ directory: true }, false).directory).toBe(true)
    expect(cleanParts({ directory: true }, true).directory).toBe(false)
  })
})

describe('tenantOfIdToken', () => {
  it('reads the tenant from an ID token’s claims (base64url, without padding)', () => {
    expect(tenantOfIdToken(token({ tid: 'abc-123', name: 'Ann Åberg ü?>' }))).toBe('abc-123')
  })
  it('gives undefined for no token, a broken one, or one without a tenant', () => {
    expect(tenantOfIdToken(undefined)).toBeUndefined()
    expect(tenantOfIdToken('nope')).toBeUndefined()
    expect(tenantOfIdToken('a.%%%.c')).toBeUndefined()
    expect(tenantOfIdToken(token({ sub: 'x' }))).toBeUndefined()
    expect(tenantOfIdToken(token({ tid: 42 }))).toBeUndefined()
  })
})

describe('isPersonal', () => {
  it('tells a personal account by the consumers tenant, signed in with or as Microsoft said', () => {
    expect(isPersonal('consumers')).toBe(true)
    expect(isPersonal('Consumers', 'x')).toBe(true)
    expect(isPersonal('common', CONSUMER_TENANT)).toBe(true)
    expect(isPersonal('common', CONSUMER_TENANT.toUpperCase())).toBe(true)
  })
  it('a work account by any other tenant, and unknown until Microsoft said', () => {
    expect(isPersonal('common', '11111111-2222-3333-4444-555555555555')).toBe(false)
    expect(isPersonal('organizations')).toBeUndefined()
    expect(isPersonal('common')).toBeUndefined()
  })
})

describe('consentRefused', () => {
  it('knows the answers of a sign-in missing an administrator’s consent', () => {
    expect(consentRefused('consent_required', undefined)).toBe(true)
    expect(consentRefused('invalid_grant', 'AADSTS65001: The user or administrator has not consented')).toBe(
      true
    )
    expect(consentRefused('access_denied', 'AADSTS90094: The grant requires admin permission.')).toBe(true)
    expect(consentRefused('access_denied', 'AADSTS65004: User declined to consent')).toBe(true)
    expect(consentRefused(undefined, 'AADSTS900941: Administrator consent is required')).toBe(true)
  })
  it('not other failures', () => {
    expect(consentRefused('invalid_grant', 'AADSTS70008: The refresh token has expired')).toBe(false)
    expect(consentRefused(undefined, 'cancelled')).toBe(false)
    expect(consentRefused(undefined, 'AADSTS650010')).toBe(false)
  })
})

describe('lacksLater', () => {
  const mail = { mail: true, calendar: true, contacts: false }
  it('is an account with mail signed in before the mailbox settings were asked for', () => {
    expect(lacksLater(mail, ['Mail.ReadWrite', 'Mail.Send', 'Calendars.ReadWrite'])).toBe(true)
    expect(lacksLater(mail, ['Mail.ReadWrite', 'mailboxsettings.readwrite'])).toBe(false)
    expect(lacksLater({ ...mail, mail: false }, ['Calendars.ReadWrite'])).toBe(false)
  })
})
