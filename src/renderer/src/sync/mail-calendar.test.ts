import { beforeEach, describe, expect, it, vi } from 'vitest'

const CALENDARS = [
  { href: '/dav/calendars/alice/personal/', name: 'Personal', writable: true },
  { href: '/dav/calendars/alice/work/', name: 'Work', writable: true },
  { href: '/dav/calendars/alice/shared_by_bob/', name: 'Bob', writable: true, sharedBy: 'Bob' },
  { href: '/dav/calendars/alice/holidays/', name: 'Holidays', writable: false }
]
const prefs = { defaultCalendars: {} as Record<string, string> }
vi.mock('@renderer/i18n', () => ({ t: (k: string) => k }))
vi.mock('@renderer/store/calendar', () => ({
  useCalendar: { getState: () => ({ accounts: { s: { calendars: CALENDARS } } }) }
}))
vi.mock('@renderer/store/prefs', () => ({ usePrefs: { getState: () => prefs } }))
const refreshCalendars = vi.fn(async () => {})
vi.mock('./calendar', () => ({ myAddresses: () => ['alice@example.test'], refreshCalendars }))
const findStored = vi.fn()
const saveQuietly = vi.fn()
vi.mock('./mail-invitations', () => ({ findStored, saveQuietly }))
const calendarObject = vi.fn()
vi.stubGlobal('window', { hubbub: { calendarObject } })

const { addMailEvent, addTargets } = await import('./mail-calendar')

const event = (summary: string, seq = 0) =>
  `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//t//EN\r\nBEGIN:VEVENT\r\nUID:ev-1\r\nDTSTAMP:20261209T080000Z\r\nDTSTART:20261215T100000Z\r\nDTEND:20261215T110000Z\r\nSUMMARY:${summary}\r\nSEQUENCE:${seq}\r\nORGANIZER:mailto:carol@partner.example\r\nATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:dave@partner.example\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`
const item = (summary: string, seq = 0) => ({ method: 'REQUEST', uid: 'ev-1', ics: event(summary, seq) })

beforeEach(() => {
  findStored.mockReset()
  saveQuietly.mockReset()
  calendarObject.mockReset()
  prefs.defaultCalendars = {}
})

describe('addTargets', () => {
  it('the writable calendars, the default for new events first chosen, else your own first', () => {
    expect(addTargets('s').calendars.map((c) => c.name)).toEqual(['Personal', 'Work', 'Bob'])
    expect(addTargets('s').preferred).toBe('/dav/calendars/alice/personal/')
    prefs.defaultCalendars = { s: '/dav/calendars/alice/work/' }
    expect(addTargets('s').preferred).toBe('/dav/calendars/alice/work/')
  })
})

describe('addMailEvent', () => {
  it('adds a new event to the chosen calendar, quietly (nobody is told)', async () => {
    findStored.mockResolvedValue(null)
    saveQuietly.mockResolvedValue(201)
    const r = await addMailEvent('s', '/dav/calendars/alice/work/', item('Workshop'))
    expect(r).toEqual({ result: 'added', calendar: 'Work' })
    expect(saveQuietly).toHaveBeenCalledWith(
      's',
      expect.stringMatching(/^\/dav\/calendars\/alice\/work\/.+\.ics$/),
      item('Workshop').ics,
      null
    )
  })
  it('updates an event the calendars have already, where it is, instead of adding it twice', async () => {
    findStored.mockResolvedValue({ href: '/dav/calendars/alice/personal/ev-1.ics', etag: '"1"' })
    calendarObject.mockResolvedValue({ status: 200, body: event('Workshop'), etag: '"1"' })
    saveQuietly.mockResolvedValue(204)
    const r = await addMailEvent('s', '/dav/calendars/alice/work/', item('Workshop, room 2', 1))
    expect(r).toEqual({ result: 'updated', calendar: 'Personal' })
    expect(saveQuietly).toHaveBeenCalledWith(
      's',
      '/dav/calendars/alice/personal/ev-1.ics',
      expect.stringContaining('SUMMARY:Workshop\\, room 2'),
      '"1"'
    )
  })
  it('leaves one that is the same, or newer in the calendar', async () => {
    findStored.mockResolvedValue({ href: '/dav/calendars/alice/personal/ev-1.ics', etag: '"1"' })
    calendarObject.mockResolvedValue({ status: 200, body: event('Workshop', 2), etag: '"1"' })
    expect(await addMailEvent('s', '/x/', item('Workshop', 2))).toEqual({
      result: 'same',
      calendar: 'Personal'
    })
    expect(await addMailEvent('s', '/x/', item('Old', 1))).toEqual({ result: 'newer', calendar: 'Personal' })
    expect(saveQuietly).not.toHaveBeenCalled()
  })
  it('a name taken by the same event (not found by its UID): updated there', async () => {
    findStored.mockResolvedValue(null)
    saveQuietly.mockResolvedValueOnce(412).mockResolvedValueOnce(204)
    calendarObject.mockResolvedValue({ status: 200, body: event('Old'), etag: '"2"' })
    const r = await addMailEvent('s', '/dav/calendars/alice/personal', item('New'))
    expect(r).toEqual({ result: 'updated', calendar: 'Personal' })
  })
  it('a name taken by another event: under a name of its own', async () => {
    findStored.mockResolvedValue(null)
    saveQuietly.mockResolvedValueOnce(412).mockResolvedValueOnce(201)
    calendarObject.mockResolvedValue({ status: 200, body: 'UID:other', etag: '"2"' })
    expect((await addMailEvent('s', '/dav/calendars/alice/personal/', item('New'))).result).toBe('added')
    expect(saveQuietly.mock.calls[1][1]).toMatch(/\/personal\/hubbub-.+\.ics$/)
  })
  it('says when the calendar refuses', async () => {
    findStored.mockResolvedValue(null)
    saveQuietly.mockResolvedValue(403)
    await expect(addMailEvent('s', '/dav/calendars/alice/personal/', item('New'))).rejects.toThrow('HTTP 403')
  })
})
