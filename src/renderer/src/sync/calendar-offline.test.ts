import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CalendarEvent, CalendarInfo } from '@renderer/lib/caldav'
import { newEventIcs, type EventDraft } from '@renderer/lib/ical-edit'
import { FakeDav, fakeOffline, memoryStorage, type DavReq, type FakeOffline } from './offline-test-kit'

// Calendars offline: the list of calendars and the events around today are kept on this computer to read
// without a connection, and events made, changed, moved or deleted offline are sent when back, each
// checked against the version that was kept, so a change made elsewhere meanwhile isn't undone.

const h = vi.hoisted(() => ({ toasts: [] as string[], refreshed: 0 }))

vi.mock('@renderer/store/app', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@renderer/store/app')>()),
  showToast: (text: string) => void h.toasts.push(text)
}))
vi.mock('./calendar', () => ({
  myAddresses: () => ['alice@example.test'],
  refreshCalendars: async () => void h.refreshed++,
  showPendingEvents: () => undefined
}))
vi.mock('./calendar-access', () => ({
  allowed: () => true,
  calendarAccess: () => ({}),
  mayChange: () => true
}))
vi.mock('./ms-calendar', () => ({}))
vi.mock('./meeting-password', () => ({ createWithPassword: async () => ({}) }))

type Offline = typeof import('./offline')
type Kept = typeof import('./calendar-offline')
type Edit = typeof import('./calendar-edit')
type App = typeof import('@renderer/store/app')

const CAL = '/remote.php/dav/calendars/alice/personal/'
const WORK = '/remote.php/dav/calendars/alice/work/'

let store: FakeOffline
let dav: FakeDav
let calendars: () => Promise<string>
let calendarEvents: ReturnType<typeof vi.fn>
let off: Offline
let kept: Kept
let edit: Edit
let app: App

async function boot(status: 'online' | 'offline'): Promise<void> {
  vi.resetModules()
  vi.stubGlobal('window', {
    hubbub: {
      offline: store,
      calendars: () => calendars(),
      calendarEvents,
      calendarObject: (_acc: string, req: DavReq) => dav.handle(req)
    }
  })
  off = await import('./offline')
  kept = await import('./calendar-offline')
  edit = await import('./calendar-edit')
  app = await import('@renderer/store/app')
  app.useApp.setState((s) => {
    s.networkOnline = true
    s.accounts.acc = {
      status,
      info: { userId: 'alice', displayName: 'Alice' },
      user: { id: 'alice', email: 'alice@example.test', displayname: 'Alice' },
      rooms: {}
    } as never
  })
}

const goOnline = (): void => app.useApp.setState((s) => void (s.accounts.acc.status = 'online'))
const problems = (): { label: string; text: string }[] => off.useOffline.getState().problems.acc ?? []

const draft = (title: string, more: Partial<EventDraft> = {}): EventDraft => ({
  title,
  start: Date.UTC(2026, 11, 8, 9),
  end: Date.UTC(2026, 11, 8, 10),
  allDay: false,
  location: '',
  description: '',
  reminder: null,
  repeat: null,
  attendees: [],
  ...more
})

/** An event Nextcloud has, read (and kept on this computer) while online */
function serverEvent(uid: string, title: string): CalendarEvent {
  const href = `${CAL}${uid}.ics`
  const etag = dav.put(href, newEventIcs(draft(title), uid, null))
  // As kept by keepCalendarsAhead: the REPORT answer with each event's ETag
  store.disk.set(`acc|calendar|events/${CAL}`, {
    ctag: '1',
    start: 0,
    end: 0,
    xml: `<d:multistatus xmlns:d="DAV:"><d:response><d:href>${href}</d:href><d:propstat><d:prop><d:getetag>${etag}</d:getetag></d:prop></d:propstat></d:response></d:multistatus>`
  })
  return {
    id: href,
    href,
    calendarHref: CAL,
    uid,
    title,
    start: draft(title).start,
    end: draft(title).end,
    allDay: false,
    attendees: [],
    reminders: []
  }
}

const summary = (href: string): string | undefined =>
  /SUMMARY:(.*)/.exec(dav.objects.get(href)?.ics ?? '')?.[1]?.trim()

/** Someone changes the event elsewhere */
function changeElsewhere(e: CalendarEvent, title: string): void {
  const ics = dav.objects.get(e.href)!.ics.replace(/SUMMARY:.*/, `SUMMARY:${title}`)
  dav.put(e.href, ics)
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.stubGlobal('navigator', { onLine: true })
  vi.stubGlobal('localStorage', memoryStorage())
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  h.toasts = []
  h.refreshed = 0
  store = fakeOffline()
  dav = new FakeDav()
  calendars = async () => '<calendars/>'
  calendarEvents = vi.fn(async () => '<events/>')
  await boot('offline')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the calendars kept to read offline', () => {
  it('are read from the server and kept; without a connection, read from here', async () => {
    expect(await kept.calendarListXml('acc', 'calendar')).toBe('<calendars/>')
    await vi.advanceTimersByTimeAsync(0)
    expect(store.peek('acc', 'calendar', 'list')).toBe('<calendars/>')

    calendars = async () => {
      throw new Error('net::ERR_INTERNET_DISCONNECTED')
    }
    expect(await kept.calendarListXml('acc', 'tasks')).toBe('<calendars/>')
    expect(off.useOffline.getState().cached.acc).toEqual(['tasks'])
  })

  it('say there’s no connection when nothing is kept, and a refusal as it is', async () => {
    calendars = async () => {
      throw new Error('net::ERR_INTERNET_DISCONNECTED')
    }
    await expect(kept.calendarListXml('acc', 'calendar')).rejects.toThrow('ERR_INTERNET_DISCONNECTED')
    store.disk.set('acc|calendar|list', '<old/>')
    calendars = async () => {
      throw new Error('HTTP 403')
    }
    await expect(kept.calendarListXml('acc', 'calendar')).rejects.toThrow('HTTP 403')
  })

  it('keep each calendar’s events, read again only when the calendar changed', async () => {
    const list = (ctag: string): CalendarInfo[] => [
      { href: CAL, name: 'Personal', color: '', order: 0, writable: true, ctag },
      { href: WORK, name: 'Work', color: '', order: 1, writable: true, ctag }
    ]
    await kept.keepCalendarsAhead('acc', list('1'))
    expect(calendarEvents).toHaveBeenCalledTimes(2)
    expect(await kept.keptEvents('acc', CAL)).toMatchObject({ ctag: '1', xml: '<events/>' })
    await kept.keepCalendarsAhead('acc', list('1'))
    expect(calendarEvents).toHaveBeenCalledTimes(2)
    await kept.keepCalendarsAhead('acc', list('2'))
    expect(calendarEvents).toHaveBeenCalledTimes(4)
  })

  it('stop at the first calendar that can’t be reached, and run once at a time', async () => {
    const list: CalendarInfo[] = [
      { href: CAL, name: 'Personal', color: '', order: 0, writable: true, ctag: '1' },
      { href: WORK, name: 'Work', color: '', order: 1, writable: true, ctag: '1' }
    ]
    calendarEvents.mockRejectedValueOnce(new Error('net::ERR_INTERNET_DISCONNECTED'))
    await Promise.all([kept.keepCalendarsAhead('acc', list), kept.keepCalendarsAhead('acc', list)])
    expect(calendarEvents).toHaveBeenCalledTimes(1)
    expect(await kept.keptEvents('acc', WORK)).toBeNull()
  })

  it('know the version of an event as it was read', async () => {
    const e = serverEvent('a', 'Standup')
    expect(await kept.keptEtag('acc', CAL, e.href)).toBe('"e1"')
    expect(await kept.keptEtag('acc', CAL, `${CAL}other.ics`)).toBeNull()
    expect(await kept.keptEtag('acc', WORK, e.href)).toBeNull()
  })
})

describe('an event changed offline', () => {
  it('is changed when back, on the event as the server has it', async () => {
    const e = serverEvent('a', 'Standup')
    expect(
      await edit.saveEvent('acc', { calendarHref: CAL, draft: draft('Daily standup'), existing: e })
    ).toBe(true)
    expect(h.toasts).toEqual(['Saved. You’re offline: it’s sent when you’re back.'])
    expect(kept.pendingEvents('acc')).toMatchObject([{ kind: 'event.save', base: '"e1"' }])

    goOnline()
    await off.replayPending('acc')
    expect(summary(e.href)).toBe('Daily standup')
    expect(off.pendingChanges('acc')).toEqual([])
  })

  it('isn’t made when the event was changed elsewhere meanwhile, so that change isn’t undone', async () => {
    const e = serverEvent('a', 'Standup')
    await edit.saveEvent('acc', { calendarHref: CAL, draft: draft('Daily standup'), existing: e })
    changeElsewhere(e, 'Standup (moved room)')

    goOnline()
    await off.replayPending('acc')
    expect(summary(e.href)).toBe('Standup (moved room)')
    expect(problems()).toMatchObject([
      {
        label: 'Changed Daily standup',
        text: 'It was changed elsewhere while you were offline, so your change wasn’t made.'
      }
    ])
  })

  it('folds two changes into one, made once', async () => {
    const e = serverEvent('a', 'Standup')
    await edit.saveEvent('acc', { calendarHref: CAL, draft: draft('Daily standup'), existing: e })
    await edit.saveEvent('acc', { calendarHref: CAL, draft: draft('Daily standup!'), existing: e })
    expect(kept.pendingEvents('acc')).toHaveLength(1)
    goOnline()
    dav.calls = []
    await off.replayPending('acc')
    expect(dav.calls.filter((c) => c.startsWith('PUT'))).toHaveLength(1)
    expect(summary(e.href)).toBe('Daily standup!')
  })

  it('is kept while the server is busy', async () => {
    const e = serverEvent('a', 'Standup')
    await edit.saveEvent('acc', { calendarHref: CAL, draft: draft('Daily standup'), existing: e })
    goOnline()
    dav.fault = () => ({ status: 503, body: '', etag: null, retryAfter: 30 })
    await off.replayPending('acc')
    expect(kept.pendingEvents('acc')).toHaveLength(1)
    expect(problems()).toEqual([])
  })
})

describe('an event made offline', () => {
  it('is made once when back, also after a restart in between', async () => {
    await edit.saveEvent('acc', { calendarHref: CAL, draft: draft('Lunch') })
    const href = (kept.pendingEvents('acc')[0].data as { href: string }).href

    await boot('online')
    await off.replayPending('acc')
    expect(summary(href)).toBe('Lunch')
    expect(dav.calls).toEqual([`PUT ${href.split('/').pop()}`])

    await boot('online')
    await off.replayPending('acc')
    expect(dav.calls).toHaveLength(1)
  })

  /** The server takes the event, and the answer never comes back */
  const loseFirstAnswer = (): void => {
    let first = true
    dav.fault = (req) => {
      if (req.method !== 'PUT' || !first) return undefined
      first = false
      dav.put(req.href, req.body ?? '')
      return new Error('net::ERR_CONNECTION_RESET')
    }
  }

  it('is made once when an earlier try had reached the server, and nothing is said to be wrong', async () => {
    await edit.saveEvent('acc', { calendarHref: CAL, draft: draft('Lunch') })
    const href = (kept.pendingEvents('acc')[0].data as { href: string }).href
    goOnline()
    loseFirstAnswer()
    await off.replayPending('acc')
    expect(off.pendingChanges('acc')).toHaveLength(1)
    await off.replayPending('acc')
    expect(summary(href)).toBe('Lunch')
    expect(dav.objects.size).toBe(1)
    expect(problems()).toEqual([])
    expect(off.pendingChanges('acc')).toEqual([])
  })

  it('gets what was changed after an earlier try had reached the server', async () => {
    await edit.saveEvent('acc', { calendarHref: CAL, draft: draft('Lunch') })
    const href = (kept.pendingEvents('acc')[0].data as { href: string }).href
    goOnline()
    loseFirstAnswer()
    await off.replayPending('acc')
    app.useApp.setState((s) => void (s.accounts.acc.status = 'offline'))
    const made = { ...serverEventShape(href), title: 'Lunch' }
    await edit.saveEvent('acc', { calendarHref: CAL, draft: draft('Lunch with Ben'), existing: made })
    expect(off.pendingChanges('acc')).toHaveLength(1)
    goOnline()
    await off.replayPending('acc')
    expect(summary(href)).toBe('Lunch with Ben')
    expect(dav.objects.size).toBe(1)
    expect(problems()).toEqual([])
  })

  it('leaves no copy behind when moved to another calendar after an earlier try had reached the server', async () => {
    await edit.saveEvent('acc', { calendarHref: CAL, draft: draft('Lunch') })
    const href = (kept.pendingEvents('acc')[0].data as { href: string }).href
    goOnline()
    loseFirstAnswer()
    await off.replayPending('acc')
    expect(dav.objects.has(href)).toBe(true)
    app.useApp.setState((s) => void (s.accounts.acc.status = 'offline'))
    const made = { ...serverEventShape(href), title: 'Lunch' }
    await edit.saveEvent('acc', { calendarHref: WORK, draft: draft('Lunch with Ben'), existing: made })
    expect(off.pendingChanges('acc')).toHaveLength(1)
    goOnline()
    await off.replayPending('acc')
    const moved = `${WORK}${href.split('/').pop()}`
    expect([...dav.objects.keys()]).toEqual([moved])
    expect(summary(moved)).toBe('Lunch with Ben')
    expect(problems()).toEqual([])
    expect(off.pendingChanges('acc')).toEqual([])
  })

  it('is made in the calendar it was moved to, when no earlier try had reached the server', async () => {
    await edit.saveEvent('acc', { calendarHref: CAL, draft: draft('Lunch') })
    const href = (kept.pendingEvents('acc')[0].data as { href: string }).href
    const made = { ...serverEventShape(href), title: 'Lunch' }
    await edit.saveEvent('acc', { calendarHref: WORK, draft: draft('Lunch'), existing: made })
    goOnline()
    await off.replayPending('acc')
    expect([...dav.objects.keys()]).toEqual([`${WORK}${href.split('/').pop()}`])
    expect(problems()).toEqual([])
  })
})

/** An event as the calendar shows it, at a path */
function serverEventShape(href: string): CalendarEvent {
  const uid = href
    .split('/')
    .pop()!
    .replace(/\.ics$/, '')
  return {
    id: href,
    href,
    calendarHref: CAL,
    uid,
    title: '',
    start: draft('').start,
    end: draft('').end,
    allDay: false,
    attendees: [],
    reminders: []
  }
}

describe('an event deleted or moved offline', () => {
  it('is deleted when back; one deleted elsewhere already is fine', async () => {
    const a = serverEvent('a', 'Standup')
    await edit.deleteEvent('acc', a, false)
    dav.objects.delete(a.href)
    goOnline()
    await off.replayPending('acc')
    expect(off.pendingChanges('acc')).toEqual([])
    expect(problems()).toEqual([])
  })

  it('isn’t deleted when it was changed elsewhere meanwhile', async () => {
    const a = serverEvent('a', 'Standup')
    await edit.deleteEvent('acc', a, false)
    changeElsewhere(a, 'Standup (important)')
    goOnline()
    await off.replayPending('acc')
    expect(summary(a.href)).toBe('Standup (important)')
    expect(problems()).toHaveLength(1)
  })

  it('is moved to the other calendar when back', async () => {
    const a = serverEvent('a', 'Standup')
    await edit.moveEvent('acc', a, WORK)
    goOnline()
    await off.replayPending('acc')
    expect(dav.objects.has(`${WORK}a.ics`)).toBe(true)
    expect(dav.objects.has(a.href)).toBe(false)
  })
})
