import { beforeEach, describe, expect, it, vi } from 'vitest'

// Microsoft accounts in the main process: the company directory's part and scopes (kept off for accounts
// from before it, never for personal accounts), telling a personal account from its ID token, a sign-in
// refused for want of consent, and pictures of the people in the directory

const files = new Map<string, unknown>()
const graphFetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
vi.mock('electron', () => ({
  app: { isPackaged: false },
  session: { fromPartition: () => ({ fetch: (url: string, init?: RequestInit) => graphFetch(url, init) }) },
  shell: { openExternal: vi.fn() }
}))
vi.mock('./storage', () => ({
  readJson: (name: string, fallback: unknown) => structuredClone(files.get(name) ?? fallback),
  writeJson: (name: string, value: unknown) => void files.set(name, structuredClone(value)),
  encryptSecret: (v: string) => ({ value: v, encrypted: false }),
  decryptSecret: (v: string) => v
}))
vi.mock('./http', () => ({ userAgent: () => 'Hubbub-test' }))
vi.mock('./i18n', () => ({ mt: (key: string) => key }))

const WORK = '11111111-2222-3333-4444-555555555555'
const CONSUMER = '9188040d-6c67-4c5b-b112-36a304b66dad'
const CLIENT = '00000000-0000-0000-0000-00000000c1d0'
const b64url = (s: string): string => Buffer.from(s).toString('base64url')
const idToken = (tid: string): string => `${b64url('{"alg":"none"}')}.${b64url(JSON.stringify({ tid }))}.x`

const stored = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'acc1',
  email: 'ann@example.com',
  name: 'Ann',
  tenant: 'common',
  clientId: CLIENT,
  mode: 'hub',
  serverId: 'srv',
  parts: { mail: true, calendar: true, contacts: true },
  color: '#0f6cbd',
  refresh: { value: 'refresh-1', encrypted: false },
  scopes: ['User.Read', 'Mail.ReadWrite', 'Mail.Send', 'Calendars.ReadWrite', 'Contacts.ReadWrite'],
  ...over
})

const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })

const fresh = async (accounts: Record<string, unknown>[]): Promise<typeof import('./microsoft')> => {
  files.clear()
  files.set('microsoft.json', { accounts })
  vi.resetModules()
  return import('./microsoft')
}

beforeEach(() => {
  graphFetch.mockReset()
  delete process.env.HUBBUB_MS_LOGIN_URL
  delete process.env.HUBBUB_MS_GRAPH_URL
})

describe('the company directory part', () => {
  it('stays off, and asks for nothing new, for an account signed in before it', async () => {
    const ms = await fresh([stored()])
    const [a] = ms.listMicrosoft()
    expect(a.parts.directory).toBeFalsy()
    expect(a.missingScopes).toBeUndefined()
    // Not known yet whether it's personal: no switch offered until Microsoft says
    expect(a.personal).toBeUndefined()
  })

  it('can’t be turned on while it isn’t known to be a work account', async () => {
    const ms = await fresh([stored()])
    const [a] = ms.updateMicrosoft('acc1', {
      parts: { mail: true, calendar: true, contacts: true, directory: true }
    })
    expect(a.parts.directory).toBe(false)
  })

  it('is never turned on for a personal account', async () => {
    const ms = await fresh([stored({ tenantId: CONSUMER }), stored({ id: 'acc2', tenant: 'consumers' })])
    const parts = { mail: true, calendar: true, contacts: true, directory: true }
    expect(ms.updateMicrosoft('acc1', { parts })[0]).toMatchObject({
      personal: true,
      parts: { directory: false }
    })
    expect(ms.updateMicrosoft('acc2', { parts })[1]).toMatchObject({
      personal: true,
      parts: { directory: false }
    })
    expect(ms.listMicrosoft().some((a) => a.missingScopes)).toBe(false)
  })

  it('turned on for a work account, asks to sign in again for its permissions', async () => {
    const ms = await fresh([stored({ tenantId: WORK })])
    const [a] = ms.updateMicrosoft('acc1', {
      parts: { mail: true, calendar: true, contacts: true, directory: true }
    })
    expect(a).toMatchObject({ personal: false, parts: { directory: true }, missingScopes: true })
    // Agreed to at the new sign-in: nothing missing any more
    const s = files.get('microsoft.json') as { accounts: { scopes: string[] }[] }
    expect(s.accounts[0].scopes).not.toContain('User.ReadBasic.All')
    const again = await fresh([
      stored({
        tenantId: WORK,
        parts: a.parts,
        scopes: [...(stored().scopes as string[]), 'User.ReadBasic.All', 'People.Read']
      })
    ])
    expect(again.listMicrosoft()[0].missingScopes).toBeUndefined()
    // Off again: nothing to sign in for
    expect(
      ms.updateMicrosoft('acc1', { parts: { ...a.parts, directory: false } })[0].missingScopes
    ).toBeUndefined()
  })

  it('learns from the ID token of a refresh whether an account is personal (and turns the directory off)', async () => {
    process.env.HUBBUB_MS_LOGIN_URL = 'http://login.test'
    process.env.HUBBUB_MS_GRAPH_URL = 'http://graph.test/v1.0'
    const ms = await fresh([
      stored({ parts: { mail: true, calendar: true, contacts: true, directory: true } })
    ])
    graphFetch.mockImplementation(async (url, init) => {
      if (url.startsWith('http://login.test/common/oauth2/v2.0/token')) {
        const form = new URLSearchParams(String(init?.body))
        // openid is asked for, so the ID token comes
        expect(form.get('scope')?.split(' ')).toContain('openid')
        return json({
          access_token: 'at',
          refresh_token: 'refresh-2',
          id_token: idToken(CONSUMER),
          expires_in: 3600
        })
      }
      return json({ value: [] })
    })
    const res = await ms.graph('acc1', { method: 'GET', path: '/me/contacts' })
    expect(res.ok).toBe(true)
    expect(ms.listMicrosoft()[0]).toMatchObject({ personal: true, parts: { directory: false } })
  })
})

describe('busy time settings', () => {
  const busy = { calendarHref: '/remote.php/dav/calendars/ann/personal/', title: '  Upptagen ', allDay: true }

  it('are kept per calendar, cleaned, and turned off one at a time', async () => {
    const ms = await fresh([stored()])
    ms.updateMicrosoft('acc1', { busy: { cal1: busy, cal2: { ...busy, title: '' } } })
    expect(ms.listMicrosoft()[0].busy).toEqual({
      cal1: { ...busy, title: 'Upptagen' },
      cal2: { ...busy, title: 'Busy' }
    })
    ms.updateMicrosoft('acc1', { busy: { cal1: null, bad: { title: 'x' } as never } })
    expect(ms.listMicrosoft()[0].busy).toEqual({ cal2: { ...busy, title: 'Busy' } })
    ms.updateMicrosoft('acc1', { busy: { cal2: null } })
    expect(ms.listMicrosoft()[0].busy).toBeUndefined()
  })

  it('go when the account moves to another server (they name its calendars)', async () => {
    const ms = await fresh([stored()])
    ms.updateMicrosoft('acc1', { busy: { cal1: busy } })
    ms.updateMicrosoft('acc1', { serverId: 'srv' })
    expect(ms.listMicrosoft()[0].busy).toBeDefined()
    ms.updateMicrosoft('acc1', { serverId: 'srv2' })
    expect(ms.listMicrosoft()[0]).toMatchObject({ serverId: 'srv2' })
    expect(ms.listMicrosoft()[0].busy).toBeUndefined()
  })
})

describe('signing in', () => {
  const realFetch = globalThis.fetch
  beforeEach(() => {
    process.env.HUBBUB_MS_LOGIN_URL = 'http://login.test'
    process.env.HUBBUB_MS_GRAPH_URL = 'http://graph.test/v1.0'
  })

  /** The stand-in's authorize answer: back to Hubbub with `params` (its state added) */
  const authorizeAnswer = (params: Record<string, string>) =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(String(input))
      if (url.hostname === '127.0.0.1') return realFetch(url)
      const back = new URL(url.searchParams.get('redirect_uri')!)
      for (const [k, v] of Object.entries({ ...params, state: url.searchParams.get('state')! }))
        back.searchParams.set(k, v)
      authorizeAnswer.scope = url.searchParams.get('scope') ?? ''
      return new Response(null, { status: 302, headers: { location: back.toString() } })
    })
  authorizeAnswer.scope = ''

  it('says plainly when the organization refused the directory’s permissions', async () => {
    const ms = await fresh([
      stored({ tenantId: WORK, parts: { mail: true, calendar: true, contacts: true, directory: true } })
    ])
    const spy = authorizeAnswer({
      error: 'consent_required',
      error_description: 'AADSTS65001: The user or administrator has not consented to use the application.'
    })
    try {
      const r = await ms.signInMicrosoft({
        clientId: CLIENT,
        tenant: 'common',
        mode: 'hub',
        serverId: 'srv',
        parts: { mail: true, calendar: true, contacts: true, directory: true },
        replaces: 'acc1'
      })
      expect(r).toMatchObject({ ok: false, consent: true })
      expect(authorizeAnswer.scope.split(' ')).toEqual(
        expect.arrayContaining(['User.ReadBasic.All', 'People.Read'])
      )
      // The account stays as it was: its sign-in and scopes kept, the directory still waiting
      expect(ms.listMicrosoft()[0]).toMatchObject({ missingScopes: true })
    } finally {
      spy.mockRestore()
    }
  })

  it('a refusal without the directory asked for is an ordinary error', async () => {
    const ms = await fresh([])
    const spy = authorizeAnswer({
      error: 'access_denied',
      error_description: 'AADSTS65004: User declined to consent'
    })
    try {
      const r = await ms.signInMicrosoft({
        clientId: CLIENT,
        tenant: 'common',
        mode: 'hub',
        serverId: 'srv',
        parts: { mail: true, calendar: false, contacts: false }
      })
      expect(r).toEqual({ ok: false, error: 'AADSTS65004: User declined to consent' })
      expect(authorizeAnswer.scope).not.toContain('User.ReadBasic.All')
    } finally {
      spy.mockRestore()
    }
  })

  it('a new sign-in keeps the tenant Microsoft named, never asking a personal account for the directory', async () => {
    const ms = await fresh([])
    const spy = authorizeAnswer({ code: 'the-code' })
    graphFetch.mockImplementation(async (url) =>
      url.includes('/oauth2/v2.0/token')
        ? json({
            access_token: 'at',
            refresh_token: 'rt',
            id_token: idToken(CONSUMER),
            scope: 'User.Read Contacts.ReadWrite'
          })
        : json({ displayName: 'Pat', mail: 'pat@outlook.test' })
    )
    try {
      const r = await ms.signInMicrosoft({
        clientId: CLIENT,
        tenant: 'common',
        mode: 'hub',
        serverId: 'srv',
        parts: { mail: false, calendar: false, contacts: true, directory: true }
      })
      expect(r).toMatchObject({ ok: true, account: { personal: true, parts: { directory: false } } })
      expect(r.ok && r.account.missingScopes).toBeFalsy()
    } finally {
      spy.mockRestore()
    }
  })
})

describe('a Graph request', () => {
  it('that fails gives Graph’s error code along with its message', async () => {
    process.env.HUBBUB_MS_LOGIN_URL = 'http://login.test'
    process.env.HUBBUB_MS_GRAPH_URL = 'http://graph.test/v1.0'
    const ms = await fresh([stored({ tenantId: WORK })])
    graphFetch.mockImplementation(async (url) => {
      if (url.includes('/token')) return json({ access_token: 'at', expires_in: 3600 })
      if (url.includes('/accept'))
        return json(
          {
            error: { code: 'ErrorItemNotFound', message: 'The specified object was not found in the store.' }
          },
          404
        )
      return json({ error: { message: 'Bad request' } }, 400)
    })
    expect(await ms.graph('acc1', { method: 'POST', path: '/me/events/x/accept', body: {} })).toMatchObject({
      ok: false,
      status: 404,
      error: 'The specified object was not found in the store.',
      code: 'ErrorItemNotFound'
    })
    const plain = await ms.graph('acc1', { method: 'GET', path: '/me/events' })
    expect(plain).toMatchObject({ ok: false, status: 400, error: 'Bad request' })
    expect(plain).not.toHaveProperty('code')
  })
})

describe('pictures from the directory', () => {
  it('reads a small one (the original when there is none), once, as a data URL', async () => {
    process.env.HUBBUB_MS_LOGIN_URL = 'http://login.test'
    process.env.HUBBUB_MS_GRAPH_URL = 'http://graph.test/v1.0'
    const ms = await fresh([stored({ tenantId: WORK })])
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
    graphFetch.mockImplementation(async (url) => {
      if (url.includes('/token')) return json({ access_token: 'at', expires_in: 3600 })
      if (url.endsWith('/users/u1/photos/96x96/$value'))
        return json({ error: { code: 'ResourceNotFound', message: 'none' } }, 404)
      if (url.endsWith('/users/u2/photos/96x96/$value'))
        return json({ error: { code: 'ImageNotFound', message: 'none' } }, 404)
      if (url.endsWith('/users/u1/photo/$value'))
        return new Response(jpeg, { headers: { 'Content-Type': 'application/octet-stream' } })
      return json({ error: { message: 'none' } }, 404)
    })
    const url = await ms.graphPhoto('acc1', 'u1')
    expect(url).toBe(`data:image/jpeg;base64,${jpeg.toString('base64')}`)
    const calls = graphFetch.mock.calls.length
    expect(await ms.graphPhoto('acc1', 'u1')).toBe(url)
    expect(graphFetch.mock.calls.length).toBe(calls)
    // Someone without one: null, also kept, and the original isn't asked for
    const before = graphFetch.mock.calls.length
    expect(await ms.graphPhoto('acc1', 'u2')).toBeNull()
    expect(graphFetch.mock.calls.slice(before).map(([u]) => u)).toEqual([
      'http://graph.test/v1.0/users/u2/photos/96x96/$value'
    ])
    expect(await ms.graphPhoto('acc1', 'u2')).toBeNull()
    expect(graphFetch.mock.calls.length).toBe(before + 1)
  })
})
