import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CalendarEvent, CalendarInfo } from '@renderer/lib/caldav'

vi.hoisted(() => {
  const kept = new Map<string, string>()
  globalThis.localStorage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
    clear: () => kept.clear()
  } as Storage
})
const putQuietly = vi.fn(async () => ({ status: 204, body: '' }))
vi.mock('./quiet-save', () => ({ putQuietly }))
const calendarObject = vi.fn()
vi.stubGlobal('window', { hubbub: { calendarObject }, localStorage: globalThis.localStorage })

const { useSeenMeetings, withMovedUnanswered } = await import('./moved-meetings')

const H = 3_600_000
const now = Date.now()
const own: CalendarInfo = { href: '/c/work/', name: 'Work', writable: true } as CalendarInfo
const shared = { ...own, href: '/c/bobs/', sharedBy: 'Bob' } as CalendarInfo
const ics = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//t//EN\r\nBEGIN:VEVENT\r\nUID:a\r\nDTSTAMP:20261209T080000Z\r\nDTSTART:20261215T140000Z\r\nDTEND:20261215T150000Z\r\nSUMMARY:Weekly sync\r\nORGANIZER:mailto:carol@example.test\r\nATTENDEE;PARTSTAT=ACCEPTED:mailto:alice@example.test\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`
const meeting = (start: number, calendarHref = own.href): CalendarEvent =>
  ({
    id: `${calendarHref}a.ics#`,
    href: `${calendarHref}a.ics`,
    calendarHref,
    uid: 'a',
    title: 'Weekly sync',
    start,
    end: start + H,
    allDay: false,
    attendees: [],
    reminders: [],
    myAnswer: 'ACCEPTED'
  }) as CalendarEvent
const read = (calendar: CalendarInfo, events: CalendarEvent[]) =>
  withMovedUnanswered('s', calendar, events, now, now + 90 * 24 * H, ['alice@example.test'])

beforeEach(() => {
  useSeenMeetings.setState({ meetings: {} })
  putQuietly.mockClear()
  calendarObject.mockReset()
  calendarObject.mockResolvedValue({ status: 200, body: ics, etag: '"e1"' })
})

describe('meetings moved by their organizer', () => {
  it('wait for an answer again, in Hubbub and quietly in the calendar', async () => {
    read(own, [meeting(now + 24 * H)])
    const [after] = read(own, [meeting(now + 28 * H)])
    expect(after.myAnswer).toBe('NEEDS-ACTION')
    await vi.waitFor(() => expect(putQuietly).toHaveBeenCalled())
    const [, href, body, etag, mine] = putQuietly.mock.calls[0] as unknown as [
      string,
      string,
      string,
      string,
      boolean
    ]
    expect([href, etag, mine]).toEqual(['/c/work/a.ics', '"e1"', false])
    expect(body).toContain('PARTSTAT=NEEDS-ACTION')
    // Read again as saved: nothing more happens
    expect(read(own, [{ ...meeting(now + 28 * H), myAnswer: 'NEEDS-ACTION' }])[0].myAnswer).toBe(
      'NEEDS-ACTION'
    )
    expect(putQuietly).toHaveBeenCalledTimes(1)
  })

  it('are left alone in a calendar someone shares with the user', () => {
    read(shared, [meeting(now + 24 * H, shared.href)])
    expect(read(shared, [meeting(now + 28 * H, shared.href)])[0].myAnswer).toBe('ACCEPTED')
    expect(calendarObject).not.toHaveBeenCalled()
  })
})
