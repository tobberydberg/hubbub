import { describe, expect, it } from 'vitest'
import { profileOverride } from './dev-env'

describe('profileOverride', () => {
  it('uses the folder given while developing', () => {
    expect(profileOverride({ HUBBUB_USER_DATA: '/tmp/hubbub-dev' }, false)).toBe('/tmp/hubbub-dev')
  })
  it('ignores it in an installed Hubbub', () => {
    expect(profileOverride({ HUBBUB_USER_DATA: '/tmp/planted' }, true)).toBeUndefined()
    expect(profileOverride({ HUBBUB_USER_DATA: '/tmp/planted', HUBBUB_DEV: '0' }, true)).toBeUndefined()
    expect(profileOverride({ HUBBUB_USER_DATA: '/tmp/planted', HUBBUB_DEV: 'true' }, true)).toBeUndefined()
  })
  it('…unless testing an installed build is said on purpose', () => {
    expect(profileOverride({ HUBBUB_USER_DATA: '/tmp/hubbub-test', HUBBUB_DEV: '1' }, true)).toBe(
      '/tmp/hubbub-test'
    )
  })
  it('is nothing when no folder is given', () => {
    expect(profileOverride({}, false)).toBeUndefined()
    expect(profileOverride({ HUBBUB_USER_DATA: '', HUBBUB_DEV: '1' }, true)).toBeUndefined()
  })
})
