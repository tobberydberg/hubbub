import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// A server without Talk (or without the User status app) is never asked for them: the request is
// answered here as the server would answer it, with a 404, and callers go their quiet way.

const ocs = vi.fn()

beforeEach(() => {
  ocs.mockReset()
  ocs.mockResolvedValue({ ok: true, status: 200, data: { capabilities: {} }, headers: {} })
  vi.stubGlobal('window', { hubbub: { ocs } })
})
afterEach(() => vi.unstubAllGlobals())

const api = async (): Promise<typeof import('./talk')> => import('./talk')

describe('the apps a server has', () => {
  it('Talk isn’t asked where it’s missing, and is again once it’s there', async () => {
    const { appMissing, setMissingApps, talk, TalkError } = await api()
    setMissingApps('a', { talk: false, userStatus: true })
    expect(appMissing('a', '/ocs/v2.php/apps/spreed/api/v4/room')).toBe(true)
    expect(appMissing('a', '/ocs/v2.php/apps/notifications/api/v2/notifications')).toBe(false)
    expect(appMissing('a', '/ocs/v2.php/apps/user_status/api/v1/user_status')).toBe(false)
    // Another server isn't affected
    expect(appMissing('b', '/ocs/v2.php/apps/spreed/api/v4/room')).toBe(false)

    const err = await talk('a')
      .rooms()
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(TalkError)
    expect((err as InstanceType<typeof TalkError>).status).toBe(404)
    expect(ocs).not.toHaveBeenCalled()

    setMissingApps('a', { talk: true, userStatus: true })
    ocs.mockResolvedValue({ ok: true, status: 200, data: [], headers: {} })
    await expect(talk('a').rooms()).resolves.toEqual([])
    expect(ocs).toHaveBeenCalledTimes(1)
  })

  it('the User status app likewise', async () => {
    const { appMissing, setMissingApps } = await api()
    setMissingApps('c', { talk: true, userStatus: false })
    expect(appMissing('c', '/ocs/v2.php/apps/user_status/api/v1/heartbeat')).toBe(true)
    expect(appMissing('c', '/ocs/v2.php/apps/spreed/api/v4/room')).toBe(false)
  })
})

describe('the server’s capabilities', () => {
  it('without Talk: empty features and config, and says so', async () => {
    const { talk } = await api()
    ocs.mockResolvedValue({
      ok: true,
      status: 200,
      data: { capabilities: { notes: { api_version: ['1.3'] }, user_status: { enabled: true } } },
      headers: {}
    })
    expect(await talk('x').capabilities()).toEqual({
      features: [],
      config: {},
      talk: false,
      userStatus: true,
      notes: { api_version: ['1.3'] },
      deck: undefined
    })
  })

  it('with Talk: Talk’s own, and the others’ beside them', async () => {
    const { talk } = await api()
    ocs.mockResolvedValue({
      ok: true,
      status: 200,
      data: { capabilities: { spreed: { features: ['threads'], config: { chat: {} }, version: '22.0.0' } } },
      headers: {}
    })
    expect(await talk('x').capabilities()).toMatchObject({
      features: ['threads'],
      version: '22.0.0',
      talk: true,
      userStatus: false
    })
  })
})
