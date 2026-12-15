import { beforeEach, describe, expect, it, vi } from 'vitest'

// What focus time keeps for the Focus chip's list: chat and mail that don't get through, invitations and
// Nextcloud's notifications; opening one takes it off the list, Clear empties it.

const h = vi.hoisted(() => ({ vip: false }))
vi.mock('./calendar', () => ({ upcomingByCalendar: () => ({}) }))
vi.mock('./desktop-notify', () => ({ desktopNotify: async () => undefined, kindLabel: (k: string) => k }))
vi.mock('./vip', () => ({ isVip: () => h.vip }))

const { clearHeld, focusAllows, holdBack, openHeld, useFocus } = await import('./focus')
const { usePrefs } = await import('@renderer/store/prefs')

const message = (text: string, open = (): void => undefined) => ({
  accountId: 'acc',
  kind: 'chat' as const,
  userId: 'bob',
  held: { key: 'acc/room1', title: 'Design review', author: 'Bob Test', text, at: 1000, open }
})

beforeEach(() => {
  h.vip = false
  usePrefs.setState({ focusMentions: false })
  useFocus.setState({ reason: 'In a call', since: 0, held: [] })
})

describe('focus time keeps what it holds back', () => {
  it('lets everything through outside focus time, and keeps nothing', () => {
    useFocus.setState({ reason: null })
    expect(focusAllows(message('Hi'))).toBe(true)
    expect(
      holdBack('nextcloud', 'acc', { key: 'n1', title: 'Shared with you', text: '', open: vi.fn() })
    ).toBe(false)
    expect(useFocus.getState().held).toEqual([])
  })

  it('keeps a conversation’s messages in one row', () => {
    expect(focusAllows(message('First'))).toBe(false)
    expect(focusAllows(message('Second'))).toBe(false)
    const held = useFocus.getState().held
    expect(held).toHaveLength(1)
    expect(held[0]).toMatchObject({ kind: 'chat', count: 2, text: 'Second', title: 'Design review' })
  })

  it('lets VIPs and (when allowed) mentions through without keeping them', () => {
    h.vip = true
    expect(focusAllows(message('From a VIP'))).toBe(true)
    h.vip = false
    usePrefs.setState({ focusMentions: true })
    expect(focusAllows({ ...message('@alice'), mention: true })).toBe(true)
    expect(useFocus.getState().held).toEqual([])
  })

  it('keeps invitations and Nextcloud notifications, which were dropped before', () => {
    expect(
      holdBack('invitation', 'acc', { key: 'i1', title: 'Design review', text: 'Added', open: vi.fn() })
    ).toBe(true)
    expect(
      holdBack('nextcloud', 'acc', { key: 'n1', title: 'Shared with you', text: '', open: vi.fn() })
    ).toBe(true)
    expect(useFocus.getState().held.map((x) => x.kind)).toEqual(['nextcloud', 'invitation'])
  })

  it('opens one as its notification would, and takes it off the list', () => {
    const open = vi.fn()
    focusAllows(message('Hi', open))
    holdBack('nextcloud', 'acc', { key: 'n1', title: 'Shared with you', text: '', open: vi.fn() })
    const row = useFocus.getState().held.find((x) => x.kind === 'chat')!
    openHeld(row)
    expect(open).toHaveBeenCalledOnce()
    expect(useFocus.getState().held.map((x) => x.kind)).toEqual(['nextcloud'])
  })

  it('empties the list with Clear', () => {
    focusAllows(message('Hi'))
    clearHeld()
    expect(useFocus.getState().held).toEqual([])
  })
})
