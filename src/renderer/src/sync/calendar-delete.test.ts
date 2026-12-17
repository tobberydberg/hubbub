import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CalendarEvent } from '@renderer/lib/caldav'
import { newEventIcs } from '@renderer/lib/ical-edit'
import { FakeDav, fakeOffline, memoryStorage, type DavReq } from './offline-test-kit'

// Deleting an event in Nextcloud: a refusal says the server's reason, and the known refusal of Nextcloud's
// calendar trash bin (a deleted event of the same name is in it already) is sorted out by deleting that
// older copy for good, only when it's certainly the same event from the same calendar.

const h = vi.hoisted(() => ({ toasts: [] as string[] }))
vi.mock('@renderer/store/app', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@renderer/store/app')>()),
  showToast: (text: string) => void h.toasts.push(text)
}))
vi.mock('./calendar', () => ({
  myAddresses: () => ['alice@example.test'],
  refreshCalendars: async () => undefined,
  showPendingEvents: () => undefined
}))
vi.mock('./calendar-access', () => ({
  allowed: () => true,
  calendarAccess: () => ({}),
  mayChange: () => true
}))
vi.mock('./ms-calendar', () => ({}))
vi.mock('./meeting-password', () => ({ createWithPassword: async () => ({}) }))

const CAL = '/remote.php/dav/calendars/alice/personal/'
const TRASH = '/remote.php/dav/calendars/alice/trashbin/objects/'
const UID = '040000008200E00074C5B7101A82E008'
const HREF = `${CAL}${UID}.ics`

const CONFLICT =
  '<?xml version="1.0" encoding="utf-8"?><d:error xmlns:d="DAV:" xmlns:s="http://sabredav.org/ns">' +
  '<s:exception>Sabre\\DAV\\Exception\\Forbidden</s:exception><s:message>A calendar object with URI ' +
  `${UID}-deleted.ics already exists in calendar 3, therefore this object can't be moved into the trashbin` +
  '</s:message></d:error>'

/** The trash bin's answer: deleted events, each with its UID and the calendar it was deleted from */
const trashAnswer = (items: { id: number; uid: string; from: string; ics?: string }[]): string =>
  `<d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav" xmlns:nc="http://nextcloud.com/ns">${items
    .map(
      (i) =>
        `<d:response><d:href>${TRASH}${i.id}.ics</d:href><d:propstat><d:prop>` +
        `<cal:calendar-data>${
          i.ics
            ? i.ics.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\r/g, '&#13;')
            : `BEGIN:VCALENDAR&#13;\nBEGIN:VEVENT&#13;\nUID:${i.uid}&#13;\nEND:VEVENT&#13;\nEND:VCALENDAR`
        }</cal:calendar-data>` +
        `<nc:calendar-uri>${i.from}</nc:calendar-uri></d:prop></d:propstat></d:response>`
    )
    .join('')}</d:multistatus>`

let dav: FakeDav
let trash: { id: number; uid: string; from: string; ics?: string; renamed?: boolean }[]
let edit: typeof import('./calendar-edit')

const event = (over: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: `${HREF}#`,
  href: HREF,
  calendarHref: CAL,
  uid: UID,
  title: 'Design review',
  start: Date.UTC(2026, 11, 8, 9),
  end: Date.UTC(2026, 11, 8, 10),
  allDay: false,
  organizer: { name: 'Bob Test', email: 'bob@example.test', isMe: false },
  attendees: [{ name: 'Alice Test', email: 'alice@example.test', isMe: true, answer: 'ACCEPTED' }],
  reminders: [],
  ...over
})

beforeEach(async () => {
  vi.resetModules()
  dav = new FakeDav()
  trash = []
  dav.put(
    HREF,
    newEventIcs(
      {
        title: 'Design review',
        start: Date.UTC(2026, 11, 8, 9),
        end: Date.UTC(2026, 11, 8, 10),
        allDay: false,
        location: '',
        description: '',
        reminder: null,
        repeat: null,
        attendees: []
      },
      UID,
      null
    )
  )
  // Nextcloud refuses to delete the event while a deleted one of its name is in the trash bin
  dav.fault = (req: DavReq) => {
    if (req.method === 'DELETE' && req.href.startsWith(TRASH)) {
      const id = Number(/(\d+)\.ics$/.exec(req.href)?.[1])
      const before = trash.length
      trash = trash.filter((i) => i.id !== id)
      return { status: trash.length < before ? 204 : 404, body: '', etag: null }
    }
    if (
      req.method === 'DELETE' &&
      req.href === HREF &&
      trash.some((i) => i.uid === UID && i.from === 'personal' && !i.renamed)
    )
      return { status: 403, body: CONFLICT, etag: null }
    // Deleted, it goes to the trash bin as it was
    if (req.method === 'DELETE' && req.href === HREF && dav.objects.has(HREF))
      trash.push({ id: 99, uid: UID, from: 'personal', ics: dav.objects.get(HREF)!.ics })
    return undefined
  }
  h.toasts.length = 0
  const storage = memoryStorage()
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('window', {
    localStorage: storage,
    hubbub: {
      offline: fakeOffline(),
      calendarObject: (_acc: string, req: DavReq) => dav.handle(req),
      calendarTrashed: async (_acc: string, uid: string) => (uid ? trashAnswer(trash) : '')
    }
  })
  edit = await import('./calendar-edit')
  const { useApp } = await import('@renderer/store/app')
  useApp.setState((s) => {
    s.networkOnline = true
    s.accounts.acc = {
      status: 'online',
      info: { userId: 'alice', displayName: 'Alice' },
      user: { id: 'alice', email: 'alice@example.test', displayname: 'Alice' },
      rooms: {}
    } as never
  })
  const { useCalendar } = await import('@renderer/store/calendar')
  useCalendar.setState((s) => {
    s.accounts.acc = {
      calendars: [{ href: CAL, name: 'Personal', color: '#0082c9', order: 0, writable: true, ctag: '1' }]
    } as never
  })
})

describe('deleting an event in Nextcloud', () => {
  it('deletes the older copy in the trash bin that blocks it, then the event', async () => {
    trash = [
      { id: 7, uid: UID, from: 'personal' },
      { id: 8, uid: 'other', from: 'personal' },
      { id: 9, uid: UID, from: 'work' }
    ]
    await edit.removeEvent('acc', event(), false)
    expect(dav.objects.has(HREF)).toBe(false)
    // Only the same event's copy from the same calendar went
    expect(trash.map((i) => i.id)).toEqual([8, 9, 99])
    expect(dav.calls.filter((c) => c.startsWith('DELETE'))).toEqual([
      `DELETE ${UID}.ics "e1"`,
      'DELETE 7.ics',
      `DELETE ${UID}.ics "e1"`
    ])
  })

  it('leaves the trash bin alone and says why when it can’t tell which copy it is', async () => {
    trash = [
      { id: 7, uid: UID, from: 'personal' },
      { id: 8, uid: UID, from: 'personal' }
    ]
    await expect(edit.removeEvent('acc', event(), false)).rejects.toThrow(
      `HTTP 403: A calendar object with URI ${UID}-deleted.ics already exists in calendar 3, therefore this object can't be moved into the trashbin`
    )
    expect(trash).toHaveLength(2)
    expect(dav.objects.has(HREF)).toBe(true)
  })

  it('leaves the trash bin alone for a calendar shared with you', async () => {
    trash = [{ id: 7, uid: UID, from: 'personal' }]
    const { useCalendar } = await import('@renderer/store/calendar')
    useCalendar.setState((s) => void (s.accounts.acc!.calendars![0].sharedBy = 'Bob Test'))
    await expect(edit.removeEvent('acc', event(), false)).rejects.toThrow(/^HTTP 403: A calendar object/)
    expect(trash).toHaveLength(1)
  })

  it('says the server’s reason for any other refusal', async () => {
    dav.fault = (req) =>
      req.method === 'DELETE'
        ? {
            status: 403,
            body: '<d:error xmlns:d="DAV:" xmlns:s="http://sabredav.org/ns"><s:message>Access denied</s:message></d:error>',
            etag: null
          }
        : undefined
    await expect(edit.removeEvent('acc', event(), false)).rejects.toThrow('HTTP 403: Access denied')
    dav.fault = (req) => (req.method === 'DELETE' ? { status: 500, body: '', etag: null } : undefined)
    await expect(edit.removeEvent('acc', event(), false)).rejects.toThrow(/^HTTP 500$/)
  })

  it('tells the organizer nothing when you say so (Schedule-Reply: F), for one occurrence too', async () => {
    const seen: DavReq[] = []
    const fault = dav.fault
    dav.fault = (req) => (seen.push(req), fault(req))
    await edit.removeEvent('acc', event(), false, false)
    expect(seen.find((r) => r.method === 'DELETE')).toMatchObject({ noReply: true })
    // And by default Nextcloud is let to tell them
    dav.put(HREF, 'BEGIN:VCALENDAR\r\nEND:VCALENDAR')
    seen.length = 0
    await edit.removeEvent('acc', event(), false)
    expect(seen.find((r) => r.method === 'DELETE')).not.toHaveProperty('noReply')
  })

  it('deletes for good when Settings say so: what was deleted leaves the trash bin too', async () => {
    const { usePrefs } = await import('@renderer/store/prefs')
    usePrefs.setState({ deletedEvents: 'forGood' })
    // An older deleted copy of the same event, under another name, stays
    trash = [
      {
        id: 5,
        uid: UID,
        from: 'personal',
        ics: 'BEGIN:VCALENDAR\r\nUID:' + UID + '\r\nEND:VCALENDAR',
        renamed: true
      }
    ]
    await edit.removeEvent('acc', event(), false)
    expect(dav.objects.has(HREF)).toBe(false)
    expect(trash.map((i) => i.id)).toEqual([5])
    usePrefs.setState({ deletedEvents: 'trash' })
  })

  it('says so when a deleted event can’t be taken out of the trash bin', async () => {
    const { usePrefs } = await import('@renderer/store/prefs')
    usePrefs.setState({ deletedEvents: 'forGood' })
    const fault = dav.fault
    dav.fault = (req) =>
      req.method === 'DELETE' && req.href.startsWith(TRASH)
        ? { status: 500, body: '', etag: null }
        : fault(req)
    await edit.removeEvent('acc', event(), false)
    expect(dav.objects.has(HREF)).toBe(false)
    expect(trash.map((i) => i.id)).toEqual([99])
    usePrefs.setState({ deletedEvents: 'trash' })
    expect(h.toasts).toHaveLength(1)
    expect(h.toasts[0]).toMatch(/Design review.*trash bin/)
  })
})
