import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  GraphRequest,
  GraphResponse,
  MsAccountInfo,
  MsAccountPatch,
  MsBusyInto
} from '@shared/microsoft'
import type { CalendarEvent } from '@renderer/lib/caldav'
import type { GraphEvent } from '@renderer/lib/graph-map'

// Busy time from Nextcloud and a calendar from elsewhere copied into a Microsoft calendar, against a Graph
// that keeps its events as Microsoft's does (with Hubbub's mark, read back with $expand) and a Nextcloud
// kept in memory: only the times and the title go across, nobody is invited, Graph is asked only when the
// copies wanted changed, the copies go when it's turned off, and with both directions on nothing grows.

const access = vi.hoisted(() => ({ value: 'full' }))
const elsewhere = vi.hoisted(() => ({ events: [] as CalendarEvent[] }))
vi.mock('@renderer/i18n', () => ({ t: (k: string) => k }))
vi.mock('./calendar-access', () => ({
  calendarAccess: () => access.value,
  mayChange: (a: string) => a === 'full'
}))
vi.mock('./calendar', () => ({ myAddresses: () => ['alice@example.test'] }))
vi.mock('./external', () => ({
  sourceEvents: () => [],
  isExternal: (h: string) => h.startsWith('ext:'),
  sourceCalendars: () => [{ href: 'ext:src1:feed' }],
  externalEventsIn: () => ({ 'ext:src1:feed': elsewhere.events })
}))

const H = 3_600_000
const NC = '/remote.php/dav/calendars/alice/personal/'
const MS_CAL = 'cal1'
const day = (n: number, hour: number): number => {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.getTime() + n * 24 * H + hour * H
}
const stamp = (ms: number): string =>
  new Date(ms)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '')
const ics = (uid: string, start: number, end: number, extra: string[] = []): string =>
  [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//t//EN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    'DTSTAMP:20261201T000000Z',
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:Secret ${uid}`,
    'LOCATION:Sveavägen 1',
    ...extra,
    'END:VEVENT',
    'END:VCALENDAR',
    ''
  ].join('\r\n')

/** Nextcloud: object path → iCalendar */
const nextcloud = new Map<string, string>()
/** The Microsoft calendar: Graph id → event as Graph keeps it */
const graphStore = new Map<string, GraphEvent>()
const asked: GraphRequest[] = []
let graphAnswer: ((req: GraphRequest) => GraphResponse | null) | null
let accounts: MsAccountInfo[]
let nextId = 0

const account = (over: Partial<MsAccountInfo> = {}): MsAccountInfo => ({
  id: 'ms1',
  email: 'alice@example.test',
  name: 'Alice',
  tenant: 'common',
  clientId: 'client',
  mode: 'integrated',
  serverId: 'srv',
  parts: { mail: false, calendar: true, contacts: false },
  color: '#0f6cbd',
  ...over
})

const ok = (data: unknown, status = 200): GraphResponse => ({ ok: true, status, data })
const toMs = (t: { dateTime: string }): number => Date.parse(`${t.dateTime.replace(/\.\d+$/, '')}Z`)

/** Graph's answers, as Microsoft gives them (the mark only when asked for with $expand) */
function answer(req: GraphRequest): GraphResponse {
  const view = /^\/me\/calendars\/([^/]+)\/calendarView$/.exec(req.path)
  if (req.method === 'GET' && view) {
    const from = Date.parse(String(req.query?.startDateTime))
    const to = Date.parse(String(req.query?.endDateTime))
    const expand = String(req.query?.$expand ?? '').includes('singleValueExtendedProperties')
    return ok({
      value: [...graphStore.values()]
        .filter((e) => toMs(e.end) > from && toMs(e.start) < to)
        .map((e) => {
          const { singleValueExtendedProperties, ...rest } = e
          return expand && singleValueExtendedProperties ? e : rest
        })
    })
  }
  if (req.method === 'POST' && req.path === `/me/calendars/${MS_CAL}/events`) {
    const id = `g${++nextId}`
    const body = req.body as GraphEvent
    graphStore.set(id, { ...body, id, iCalUId: `exchange-${id}` })
    return ok(graphStore.get(id), 201)
  }
  const one = /^\/me\/events\/([^/]+)$/.exec(req.path)
  if (one) {
    const had = graphStore.get(one[1])
    if (!had) return { ok: false, status: 404, data: null, error: 'Not found' }
    if (req.method === 'PATCH') graphStore.set(one[1], { ...had, ...(req.body as object) })
    if (req.method === 'DELETE') graphStore.delete(one[1])
    return ok(null, 204)
  }
  return { ok: false, status: 400, data: null, error: `unexpected ${req.method} ${req.path}` }
}

const multistatus = (calendarHref: string): string =>
  `<d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav">${[...nextcloud]
    .filter(([href]) => href.startsWith(calendarHref))
    .map(
      ([href, body]) =>
        `<d:response><d:href>${href}</d:href><d:propstat><d:prop><cal:calendar-data>${body}</cal:calendar-data></d:prop></d:propstat></d:response>`
    )
    .join('')}</d:multistatus>`

let into: typeof import('./ms-busy-into')
let store: typeof import('@renderer/store/microsoft')
let reports = 0

beforeEach(async () => {
  vi.resetModules()
  vi.useFakeTimers({ toFake: ['Date'] })
  access.value = 'full'
  elsewhere.events = []
  graphAnswer = null
  asked.length = 0
  reports = 0
  nextcloud.clear()
  graphStore.clear()
  nextId = 0
  accounts = [account()]
  vi.stubGlobal('window', {
    hubbub: {
      microsoft: {
        graph: async (_ms: string, req: GraphRequest): Promise<GraphResponse> => {
          asked.push(req)
          return graphAnswer?.(req) ?? answer(req)
        },
        update: async (id: string, patch: MsAccountPatch) => {
          accounts = accounts.map((a) => {
            if (a.id !== id) return a
            const next = { ...a, busy: { ...a.busy }, busyInto: { ...a.busyInto } } as MsAccountInfo
            if (patch.serverId && patch.serverId !== a.serverId) {
              next.serverId = patch.serverId
              delete next.busy
              delete next.busyInto
            }
            if (patch.parts) next.parts = patch.parts
            for (const [k, v] of Object.entries(patch.busy ?? {}))
              if (v) next.busy![k] = v
              else delete next.busy![k]
            for (const [k, v] of Object.entries(patch.busyInto ?? {}))
              if (v) next.busyInto![k] = v
              else delete next.busyInto![k]
            return next
          })
          return accounts
        },
        remove: async (id: string) => (accounts = accounts.filter((a) => a.id !== id))
      },
      calendarEvents: async (_server: string, calendarHref: string) => {
        reports++
        return multistatus(calendarHref)
      },
      calendarObject: async (
        _server: string,
        req: { method: string; href: string; body?: string; etag?: string | null }
      ) => {
        if (req.method === 'PUT') {
          if (req.etag === null && nextcloud.has(req.href)) return { status: 412 }
          nextcloud.set(req.href, req.body!)
          return { status: 201 }
        }
        if (req.method === 'GET')
          return nextcloud.has(req.href)
            ? { status: 200, body: nextcloud.get(req.href), etag: '"1"' }
            : { status: 404 }
        if (req.method === 'DELETE') return { status: nextcloud.delete(req.href) ? 204 : 404 }
        return { status: 400 }
      }
    }
  })
  const { useCalendar } = await import('@renderer/store/calendar')
  useCalendar.setState((s) => {
    s.accounts.srv = {
      calendars: [{ href: NC, name: 'Personal', color: '#000', order: 0, writable: true, ctag: 'c1' }],
      microsoft: [
        { href: `ms:ms1|${MS_CAL}`, name: 'Work 365', color: '#000', order: 0, writable: true, ctag: '' }
      ]
    } as never
  })
  const { useExternal } = await import('@renderer/store/external')
  useExternal.setState({
    sources: [{ id: 'src1' } as never],
    status: { src1: { checkedAt: Date.now() } }
  })
  store = await import('@renderer/store/microsoft')
  store.useMicrosoft.setState({ accounts, busy: {} })
  into = await import('./ms-busy-into')
})

afterEach(() => {
  vi.useRealTimers()
})

const SETTING: MsBusyInto = { from: [NC, 'ext:src1:feed'], title: 'Busy', allDay: false }
const copiesInMs = (): GraphEvent[] =>
  [...graphStore.values()].filter((e) => e.singleValueExtendedProperties?.length)
const writes = (): GraphRequest[] => asked.filter((r) => r.method !== 'GET')
/** Nextcloud's own changes look new to Hubbub: a new change tag */
const bumpCtag = async (): Promise<void> => {
  const { useCalendar } = await import('@renderer/store/calendar')
  useCalendar.setState((s) => {
    const c = s.accounts.srv!.calendars![0]
    c.ctag = `${c.ctag}x`
  })
}

describe('busy time into a Microsoft calendar', () => {
  it('copies Nextcloud’s and elsewhere’s busy events with only their times and the title', async () => {
    nextcloud.set(`${NC}dentist.ics`, ics('dentist', day(1, 9), day(1, 10)))
    nextcloud.set(`${NC}free.ics`, ics('free', day(1, 11), day(1, 12), ['TRANSP:TRANSPARENT']))
    nextcloud.set(`${NC}cancelled.ics`, ics('cancelled', day(1, 13), day(1, 14), ['STATUS:CANCELLED']))
    nextcloud.set(
      `${NC}declined.ics`,
      ics('declined', day(2, 9), day(2, 10), [
        'ORGANIZER:mailto:carol@example.test',
        'ATTENDEE;PARTSTAT=DECLINED:mailto:alice@example.test'
      ])
    )
    nextcloud.set(
      `${NC}holiday.ics`,
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'BEGIN:VEVENT',
        'UID:holiday',
        'DTSTAMP:20261201T000000Z',
        `DTSTART;VALUE=DATE:${stamp(day(3, 0)).slice(0, 8)}`,
        `DTEND;VALUE=DATE:${stamp(day(4, 0)).slice(0, 8)}`,
        'SUMMARY:Holiday',
        'END:VEVENT',
        'END:VCALENDAR'
      ].join('\r\n')
    )
    // A busy copy Hubbub made in Nextcloud (from any calendar) is never copied on
    nextcloud.set(
      `${NC}hubbub-busy-ms_ms1_0123456789-0011223344556677.ics`,
      ics('hubbub-busy-ms_ms1_0123456789-0011223344556677', day(2, 13), day(2, 14))
    )
    elsewhere.events = [
      {
        id: 'run',
        href: 'feed',
        calendarHref: 'ext:src1:feed',
        uid: 'run',
        title: 'Run',
        start: day(2, 7),
        end: day(2, 8),
        allDay: false,
        attendees: [],
        reminders: []
      }
    ]
    await into.setMsBusyInto('ms1', MS_CAL, SETTING)
    const copies = copiesInMs()
    expect(copies.map((c) => toMs(c.start)).sort()).toEqual([day(1, 9), day(2, 7)])
    for (const c of copies) {
      expect(c).toMatchObject({
        subject: 'Busy',
        showAs: 'busy',
        isReminderOn: false,
        sensitivity: 'private',
        attendees: []
      })
      expect(JSON.stringify(c)).not.toMatch(/Secret|Sveav|Run|dentist/)
    }
    expect(
      store.useMicrosoft.getState().busy[
        (await import('@renderer/lib/ms-busy-into')).msBusyIntoId('ms1', MS_CAL)
      ]
    ).toMatchObject({
      count: 2
    })
    // All-day events when asked
    await into.setMsBusyInto('ms1', MS_CAL, { ...SETTING, allDay: true })
    expect(copiesInMs().filter((c) => c.isAllDay)).toHaveLength(1)
  })

  it('leaves out a meeting that’s in the Microsoft calendar already', async () => {
    nextcloud.set(`${NC}meeting.ics`, ics('meeting-1', day(1, 9), day(1, 10)))
    graphStore.set('own', {
      id: 'own',
      iCalUId: 'meeting-1',
      subject: 'Planning',
      start: { dateTime: new Date(day(1, 9)).toISOString().slice(0, 19), timeZone: 'UTC' },
      end: { dateTime: new Date(day(1, 10)).toISOString().slice(0, 19), timeZone: 'UTC' }
    })
    await into.setMsBusyInto('ms1', MS_CAL, SETTING)
    expect(copiesInMs()).toEqual([])
  })

  it('asks Graph only when the copies wanted changed, or after an hour, and keeps them in step', async () => {
    nextcloud.set(`${NC}dentist.ics`, ics('dentist', day(1, 9), day(1, 10)))
    await into.setMsBusyInto('ms1', MS_CAL, SETTING)
    const before = asked.length
    vi.setSystemTime(Date.now() + 6 * 60_000)
    await into.syncMsBusyInto('srv')
    // Nextcloud unchanged (same change tag): neither read again, nor Graph asked
    expect(asked).toHaveLength(before)
    expect(reports).toBe(1)
    // Moved in Nextcloud: the copy moves along
    nextcloud.set(`${NC}dentist.ics`, ics('dentist', day(2, 15), day(2, 16)))
    await bumpCtag()
    await into.syncMsBusyInto('srv', true)
    expect(copiesInMs().map((c) => toMs(c.start))).toEqual([day(2, 15)])
    expect(writes().map((r) => r.method)).toEqual(['POST', 'PATCH'])
    // A new title changes the copies' subject only
    await into.setMsBusyInto('ms1', MS_CAL, { ...SETTING, title: 'Upptagen' })
    expect(copiesInMs().map((c) => c.subject)).toEqual(['Upptagen'])
    // Deleted in Nextcloud: deleted in Microsoft
    nextcloud.delete(`${NC}dentist.ics`)
    await bumpCtag()
    await into.syncMsBusyInto('srv', true)
    expect(copiesInMs()).toEqual([])
  })

  it('is paused while Hubbub may not change calendars, or the Microsoft calendar is read-only', async () => {
    nextcloud.set(`${NC}dentist.ics`, ics('dentist', day(1, 9), day(1, 10)))
    access.value = 'view'
    await into.setMsBusyInto('ms1', MS_CAL, SETTING)
    expect(writes()).toEqual([])
    access.value = 'full'
    const { useCalendar } = await import('@renderer/store/calendar')
    useCalendar.setState((s) => void (s.accounts.srv!.microsoft![0].writable = false))
    await into.syncMsBusyInto('srv', true)
    expect(writes()).toEqual([])
    expect(Object.values(store.useMicrosoft.getState().busy)[0]?.error).toBe('calendar:source.msNotWritable')
  })

  it('changes nothing while a calendar can’t be read, and waits when Graph throttles', async () => {
    nextcloud.set(`${NC}dentist.ics`, ics('dentist', day(1, 9), day(1, 10)))
    await into.setMsBusyInto('ms1', MS_CAL, SETTING)
    expect(copiesInMs()).toHaveLength(1)
    // Nextcloud can't be reached: the copies stay
    const events = window.hubbub.calendarEvents
    window.hubbub.calendarEvents = async () => {
      throw new Error('offline')
    }
    await bumpCtag()
    await into.syncMsBusyInto('srv', true)
    expect(copiesInMs()).toHaveLength(1)
    window.hubbub.calendarEvents = events
    // Throttled: nothing more is asked of Graph until it said
    graphAnswer = () => ({ ok: false, status: 429, data: null, error: 'Too many', retryAfter: 30 })
    nextcloud.set(`${NC}lunch.ics`, ics('lunch', day(1, 12), day(1, 13)))
    await bumpCtag()
    await into.syncMsBusyInto('srv', true)
    graphAnswer = null
    const count = asked.length
    await bumpCtag()
    await into.syncMsBusyInto('srv', true)
    expect(asked).toHaveLength(count)
    vi.setSystemTime(Date.now() + 31_000)
    await into.syncMsBusyInto('srv', true)
    expect(copiesInMs()).toHaveLength(2)
  })

  it('removes exactly its copies when turned off, or when the account goes', async () => {
    nextcloud.set(`${NC}dentist.ics`, ics('dentist', day(1, 9), day(1, 10)))
    const { hubbubCopyMarks } = await import('@renderer/lib/graph-map')
    const keep = (id: string, extra: Partial<GraphEvent>): void =>
      void graphStore.set(id, {
        id,
        subject: 'Mine',
        start: { dateTime: new Date(day(1, 9)).toISOString().slice(0, 19), timeZone: 'UTC' },
        end: { dateTime: new Date(day(1, 10)).toISOString().slice(0, 19), timeZone: 'UTC' },
        ...extra
      })
    keep('mine', { iCalUId: 'mine' })
    keep('other-copy', hubbubCopyMarks('hubbub-busy-msin_other_0000000000-1'))
    await into.setMsBusyInto('ms1', MS_CAL, SETTING)
    expect(graphStore.size).toBe(3)
    await into.setMsBusyInto('ms1', MS_CAL, null)
    expect([...graphStore.keys()].sort()).toEqual(['mine', 'other-copy'])
    expect(store.useMicrosoft.getState().accounts[0].busyInto).toEqual({})

    await into.setMsBusyInto('ms1', MS_CAL, SETTING)
    expect(graphStore.size).toBe(3)
    const { removeMsAccount } = await import('./ms-busy')
    expect(await removeMsAccount('ms1')).toEqual({ busyLeft: false })
    expect([...graphStore.keys()].sort()).toEqual(['mine', 'other-copy'])
  })

  it('drops the setting of a Microsoft calendar that’s gone', async () => {
    await into.setMsBusyInto('ms1', MS_CAL, SETTING)
    await into.forgetGoneInto('ms1', [MS_CAL])
    expect(store.useMicrosoft.getState().accounts[0].busyInto).toEqual({ [MS_CAL]: SETTING })
    await into.forgetGoneInto('ms1', ['other'])
    expect(store.useMicrosoft.getState().accounts[0].busyInto).toEqual({})
  })

  it('with both directions on, between the same calendars, copies each event once and nothing grows', async () => {
    nextcloud.set(`${NC}dentist.ics`, ics('dentist', day(1, 9), day(1, 10)))
    nextcloud.set(`${NC}school.ics`, ics('school', day(2, 15), day(2, 16)))
    graphStore.set('board', {
      id: 'board',
      iCalUId: 'board',
      subject: 'Board meeting',
      showAs: 'busy',
      start: { dateTime: new Date(day(1, 13)).toISOString().slice(0, 19), timeZone: 'UTC' },
      end: { dateTime: new Date(day(1, 14)).toISOString().slice(0, 19), timeZone: 'UTC' }
    })
    const busy = await import('./ms-busy')
    await busy.setMsBusy('ms1', MS_CAL, { calendarHref: NC, title: 'Busy', allDay: false })
    await into.setMsBusyInto('ms1', MS_CAL, SETTING)
    const sizes = (): [number, number] => [nextcloud.size, graphStore.size]
    // Nextcloud: 2 own + 1 copy of the board meeting; Microsoft: 1 own + 2 copies
    expect(sizes()).toEqual([3, 3])
    for (let i = 0; i < 4; i++) {
      // Each round as if everything changed and an hour went by: both directions run in full
      vi.setSystemTime(Date.now() + 61 * 60_000)
      await bumpCtag()
      await busy.syncMsBusy('srv', true)
      await into.syncMsBusyInto('srv', true)
      expect(sizes()).toEqual([3, 3])
    }
    expect([...nextcloud.keys()].filter((h) => h.includes('hubbub-busy-'))).toHaveLength(1)
    expect(copiesInMs()).toHaveLength(2)
  })
})
