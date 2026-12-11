import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  loaded: [] as { uid: string; href?: string }[],
  findStored: vi.fn(),
  openCalendar: vi.fn(),
  setCalendarDate: vi.fn(),
  showCalendar: vi.fn()
}))

vi.mock('@renderer/store/app', () => ({
  useApp: { getState: () => ({ accounts: { acc: { info: { serverUrl: 'https://cloud.example.com/' } } } }) }
}))
vi.mock('@renderer/store/calendar', () => ({
  useCalendar: { getState: () => ({ accounts: { acc: { view: 'view' } } }) },
  eventsOf: (set: unknown) => (set === 'view' ? h.loaded : [])
}))
vi.mock('./calendar', () => ({ setCalendarDate: h.setCalendarDate, showCalendar: h.showCalendar }))
vi.mock('./deep-link', () => ({ openCalendar: h.openCalendar }))
vi.mock('./mail-invitations', () => ({ findStored: h.findStored }))

import { openMailEvent } from './mail-event-open'

beforeEach(() => {
  h.loaded = []
  for (const f of [h.findStored, h.openCalendar, h.setCalendarDate, h.showCalendar]) f.mockReset()
})

describe('openMailEvent', () => {
  it('opens the event the calendar has loaded, at the occurrence the card shows', async () => {
    h.loaded = [{ uid: 'u1', href: '/cal/personal/u1.ics' }]
    await openMailEvent('acc', 'u1', 1_800_000_000_000)
    expect(h.findStored).not.toHaveBeenCalled()
    expect(h.setCalendarDate).toHaveBeenCalledWith('acc', 1_800_000_000_000)
    expect(h.openCalendar).toHaveBeenCalledWith(
      'acc',
      { kind: 'calendar', href: '/cal/personal/u1.ics', occurrence: 1_800_000_000_000 },
      'https://cloud.example.com/apps/calendar'
    )
  })

  it('asks the server for an event the calendar hasn’t loaded', async () => {
    h.findStored.mockResolvedValue({ href: '/cal/work/x.ics', etag: null })
    await openMailEvent('acc', 'u2', null)
    expect(h.findStored).toHaveBeenCalledWith('acc', 'u2')
    expect(h.setCalendarDate).not.toHaveBeenCalled()
    expect(h.openCalendar.mock.calls[0][1]).toEqual({ kind: 'calendar', href: '/cal/work/x.ics' })
  })

  it('opens the calendar on the day when the event isn’t in the calendars', async () => {
    h.findStored.mockResolvedValue(null)
    await openMailEvent('acc', 'u3', 1_800_000_000_000)
    expect(h.openCalendar).not.toHaveBeenCalled()
    expect(h.setCalendarDate).toHaveBeenCalledWith('acc', 1_800_000_000_000)
    expect(h.showCalendar).toHaveBeenCalledWith('acc', true)
    h.findStored.mockRejectedValue(new Error('offline'))
    await openMailEvent('acc', undefined, null)
    expect(h.showCalendar).toHaveBeenCalledTimes(2)
  })
})
