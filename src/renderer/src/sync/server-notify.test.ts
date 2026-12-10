import { beforeEach, describe, expect, it, vi } from 'vitest'

// Nextcloud's own notifications (Deck, shares, mentions, the rest) as desktop notifications, by kind

const h = vi.hoisted(() => {
  const kept = new Map<string, string>()
  globalThis.localStorage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
    clear: () => kept.clear()
  } as Storage
  return {
    kept,
    notify: vi.fn<(opts: Record<string, unknown>, onClick?: () => void) => void>(),
    open: vi.fn<(accountId: string, n: unknown) => void>(),
    focus: null as string | null
  }
})

vi.mock('./desktop-notify', () => ({
  desktopNotify: (o: Record<string, unknown>, onClick?: () => void) => h.notify(o, onClick),
  kindLabel: (k: string) => `kind:${k}`
}))
vi.mock('./focus', () => ({ useFocus: { getState: () => ({ reason: h.focus }) } }))
vi.mock('./notifications', () => ({ openNotification: (a: string, n: unknown) => h.open(a, n) }))

let mod: typeof import('./server-notify')
let prefs: typeof import('@renderer/store/prefs').usePrefs

const deck = {
  notification_id: 12,
  app: 'deck',
  object_type: 'card',
  object_id: '5',
  subject: 'Anna assigned you “Release notes”',
  message: 'On the board Product\nmore'
}

beforeEach(async () => {
  h.kept.clear()
  h.notify.mockReset()
  h.open.mockReset()
  h.focus = null
  vi.stubGlobal('window', {
    localStorage: globalThis.localStorage,
    hubbub: { app: { focusWindow: async () => undefined } }
  })
  vi.resetModules()
  mod = await import('./server-notify')
  prefs = (await import('@renderer/store/prefs')).usePrefs
})

describe('Nextcloud’s own notifications', () => {
  it('are off at first', () => {
    mod.notifyFromServer('s1', deck)
    expect(h.notify).not.toHaveBeenCalled()
  })

  it('show when their kind is on, saying which kind, and open what they are about', () => {
    prefs.getState().set({ notifyDeck: true })
    mod.notifyFromServer('s1', deck)
    expect(h.notify.mock.calls[0][0]).toMatchObject({
      title: 'Anna assigned you “Release notes”',
      kind: 'kind:deck',
      body: 'On the board Product',
      tag: 'server/s1/12'
    })
    h.notify.mock.calls[0][1]?.()
    expect(h.open).toHaveBeenCalledWith('s1', deck)
  })

  it('go by kind: a share is not a Deck card', () => {
    prefs.getState().set({ notifyDeck: true })
    mod.notifyFromServer('s1', { ...deck, app: 'files_sharing' })
    expect(h.notify).not.toHaveBeenCalled()
    prefs.getState().set({ notifyShares: true })
    mod.notifyFromServer('s1', { ...deck, app: 'files_sharing' })
    expect(h.notify.mock.calls[0][0].kind).toBe('kind:share')
  })

  it('never show Talk’s or the calendar’s, and wait out focus time and notifications turned off', () => {
    prefs.getState().set({ notifyNextcloud: true, notifyDeck: true })
    mod.notifyFromServer('s1', { ...deck, app: 'spreed' })
    mod.notifyFromServer('s1', { ...deck, app: 'dav' })
    h.focus = 'In a meeting'
    mod.notifyFromServer('s1', deck)
    h.focus = null
    prefs.getState().set({ notificationsEnabled: false })
    mod.notifyFromServer('s1', deck)
    expect(h.notify).not.toHaveBeenCalled()
  })
})
