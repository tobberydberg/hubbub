import { describe, expect, it } from 'vitest'
import { profileOverride, testUpdateFeed } from './dev-env'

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

describe('testUpdateFeed', () => {
  it('uses a local feed while developing', () => {
    expect(testUpdateFeed({ HUBBUB_TEST_UPDATE_FEED: 'http://127.0.0.1:8765/' }, false)).toEqual({
      url: 'http://127.0.0.1:8765/',
      download: false
    })
    expect(
      testUpdateFeed(
        { HUBBUB_TEST_UPDATE_FEED: 'http://localhost:8765/feed/', HUBBUB_TEST_UPDATE_DOWNLOAD: '1' },
        false
      )
    ).toEqual({ url: 'http://localhost:8765/feed/', download: true })
  })
  it('never in an installed Hubbub, even with HUBBUB_DEV', () => {
    expect(testUpdateFeed({ HUBBUB_TEST_UPDATE_FEED: 'http://127.0.0.1:8765/' }, true)).toBeUndefined()
    expect(
      testUpdateFeed({ HUBBUB_TEST_UPDATE_FEED: 'http://127.0.0.1:8765/', HUBBUB_DEV: '1' }, true)
    ).toBeUndefined()
  })
  it('only from this computer', () => {
    expect(testUpdateFeed({ HUBBUB_TEST_UPDATE_FEED: 'https://example.com/' }, false)).toBeUndefined()
    expect(
      testUpdateFeed({ HUBBUB_TEST_UPDATE_FEED: 'http://127.0.0.1.example.com/' }, false)
    ).toBeUndefined()
    expect(testUpdateFeed({}, false)).toBeUndefined()
  })
})
