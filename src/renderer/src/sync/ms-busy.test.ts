import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BusyBlocking } from '@shared/ipc'
import type { GraphRequest, GraphResponse, MsAccountInfo, MsAccountPatch } from '@shared/microsoft'
import type { GraphEvent } from '@renderer/lib/graph-map'

// Busy time from a Microsoft calendar copied into a Nextcloud calendar, against a Graph that answers as
// Microsoft's does and a Nextcloud calendar kept in memory: only the times and the title go across, Graph
// is read a while apart and Nextcloud only asked when something changed, Hubbub's own copies in Microsoft
// are left out, and the copies go again when the setting is turned off or the account goes.

const access = vi.hoisted(() => ({ value: 'full' }))
vi.mock('@renderer/i18n', () => ({ t: (k: string) => k }))
vi.mock('./calendar-access', () => ({
  calendarAccess: () => access.value,
  mayChange: (a: string) => a === 'full'
}))
vi.mock('./external', () => ({ sourceEvents: () => [] }))

const H = 3_600_000
const TARGET = '/remote.php/dav/calendars/alice/personal/'
const OTHER = '/remote.php/dav/calendars/alice/other/'
const day = (n: number, hour: number): string => {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return new Date(d.getTime() + n * 24 * H + hour * H).toISOString().replace('Z', '')
}
const ev = (id: string, over: Partial<GraphEvent> = {}): GraphEvent => ({
  id,
  iCalUId: `uid-${id}`,
  subject: 'Board meeting',
  start: { dateTime: day(1, 9), timeZone: 'UTC' },
  end: { dateTime: day(1, 10), timeZone: 'UTC' },
  showAs: 'busy',
  ...over
})

let graphEvents: GraphEvent[]
let graphAnswer: ((req: GraphRequest) => GraphResponse) | null
const asked: GraphRequest[] = []
/** The Nextcloud calendars: object path → iCalendar */
const nextcloud = new Map<string, string>()
const reports: string[] = []
let accounts: MsAccountInfo[]

const account = (over: Partial<MsAccountInfo> = {}): MsAccountInfo => ({
  id: 'ms1',
  email: 'ann@example.test',
  name: 'Ann',
  tenant: 'common',
  clientId: 'client',
  mode: 'integrated',
  serverId: 'srv',
  parts: { mail: false, calendar: true, contacts: false },
  color: '#0f6cbd',
  ...over
})

const multistatus = (calendarHref: string): string =>
  `<d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav">${[...nextcloud]
    .filter(([href]) => href.startsWith(calendarHref))
    .map(
      ([href, ics]) =>
        `<d:response><d:href>${href}</d:href><d:propstat><d:prop><cal:calendar-data>${ics}</cal:calendar-data></d:prop></d:propstat></d:response>`
    )
    .join('')}</d:multistatus>`

let ms: typeof import('./ms-busy')
let store: typeof import('@renderer/store/microsoft')

beforeEach(async () => {
  vi.resetModules()
  vi.useFakeTimers({ toFake: ['Date'] })
  access.value = 'full'
  graphEvents = [
    ev('busy'),
    ev('tentative', {
      showAs: 'tentative',
      start: { dateTime: day(2, 13), timeZone: 'UTC' },
      end: { dateTime: day(2, 14), timeZone: 'UTC' }
    }),
    ev('free', { showAs: 'free' }),
    ev('elsewhere', { showAs: 'workingElsewhere' }),
    ev('copy', { transactionId: 'hubbub-busy-ms_ms2_abc-1' })
  ]
  graphAnswer = null
  asked.length = 0
  reports.length = 0
  nextcloud.clear()
  accounts = [account()]
  vi.stubGlobal('window', {
    hubbub: {
      microsoft: {
        graph: async (_ms: string, req: GraphRequest): Promise<GraphResponse> => {
          asked.push(req)
          return graphAnswer?.(req) ?? { ok: true, status: 200, data: { value: graphEvents } }
        },
        // As the main process keeps them
        update: async (id: string, patch: MsAccountPatch) => {
          accounts = accounts.map((a) => {
            if (a.id !== id) return a
            const next = { ...a, ...patch, busy: { ...a.busy } } as MsAccountInfo
            if (patch.serverId && patch.serverId !== a.serverId) delete next.busy
            for (const [k, v] of Object.entries(patch.busy ?? {}))
              if (v) next.busy![k] = v
              else delete next.busy![k]
            return next
          })
          return accounts
        },
        remove: async (id: string) => (accounts = accounts.filter((a) => a.id !== id))
      },
      calendarEvents: async (_server: string, calendarHref: string) => {
        reports.push(calendarHref)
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
      calendars: [
        { href: TARGET, name: 'Personal', color: '#000', order: 0, writable: true, ctag: '' },
        { href: OTHER, name: 'Other', color: '#000', order: 1, writable: true, ctag: '' }
      ]
    } as never
  })
  store = await import('@renderer/store/microsoft')
  store.useMicrosoft.setState({ accounts, busy: {} })
  ms = await import('./ms-busy')
})

afterEach(() => {
  vi.useRealTimers()
})

const BUSY: BusyBlocking = { calendarHref: TARGET, title: 'Busy', allDay: false }
const copies = (calendarHref = TARGET): string[] =>
  [...nextcloud.keys()].filter((h) => h.startsWith(calendarHref) && h.includes('hubbub-busy-ms_'))
const sourceId = async (): Promise<string> =>
  (await import('@renderer/lib/busy')).msBusySourceId('ms1', 'cal1')

describe('busy time from a Microsoft calendar', () => {
  it('copies busy and tentative events as only their time and the title', async () => {
    await ms.setMsBusy('ms1', 'cal1', BUSY)
    expect(copies()).toHaveLength(2)
    for (const ics of nextcloud.values()) {
      expect(ics).toContain('SUMMARY:Busy')
      expect(ics).not.toContain('Board meeting')
      expect(ics).not.toContain('ATTENDEE')
    }
    // Read on its own, from today, with only what busy time needs and Hubbub's mark
    const [req] = asked
    expect(req.path).toBe('/me/calendars/cal1/calendarView')
    expect(Date.parse(String(req.query?.startDateTime))).toBe(new Date().setHours(0, 0, 0, 0))
    expect(String(req.query?.$select)).not.toMatch(/subject|body|location|attendees/)
    expect(String(req.query?.$expand)).toContain('HubbubBusyCopy')
    expect(store.useMicrosoft.getState().busy[await sourceId()]).toMatchObject({ count: 2 })
    expect(store.useMicrosoft.getState().accounts[0].busy).toEqual({ cal1: BUSY })
  })

  it('reads Graph again only after a while, and asks Nextcloud only when something changed', async () => {
    await ms.setMsBusy('ms1', 'cal1', BUSY)
    const graphReads = asked.length
    await ms.syncMsBusy('srv')
    expect(asked).toHaveLength(graphReads)
    vi.setSystemTime(Date.now() + 6 * 60_000)
    reports.length = 0
    await ms.syncMsBusy('srv')
    expect(asked).toHaveLength(graphReads + 1)
    expect(reports).toEqual([])
    // Moved in Outlook: the copy moves along
    graphEvents[0] = ev('busy', {
      start: { dateTime: day(3, 8), timeZone: 'UTC' },
      end: { dateTime: day(3, 9), timeZone: 'UTC' }
    })
    await ms.syncMsBusy('srv', true)
    expect(copies()).toHaveLength(2)
    expect(
      [...nextcloud.values()].some((ics) => ics.includes(day(3, 8).slice(0, 10).replace(/-/g, '')))
    ).toBe(true)
  })

  it('is paused while Hubbub may not change the calendar', async () => {
    access.value = 'view'
    await ms.setMsBusy('ms1', 'cal1', BUSY)
    expect(asked).toEqual([])
    expect(nextcloud.size).toBe(0)
  })

  it('leaves Nextcloud alone when Graph can’t be read, and says why', async () => {
    graphAnswer = () => ({ ok: false, status: 401, data: null, error: 'The sign-in ran out' })
    await ms.setMsBusy('ms1', 'cal1', BUSY)
    expect(nextcloud.size).toBe(0)
    expect(reports).toEqual([])
    expect(store.useMicrosoft.getState().busy[await sourceId()]).toMatchObject({
      error: 'The sign-in ran out'
    })
  })

  it('asks Graph nothing more until it said, when it throttles', async () => {
    graphAnswer = () => ({ ok: false, status: 429, data: null, error: 'Too many', retryAfter: 30 })
    await ms.setMsBusy('ms1', 'cal1', BUSY)
    expect(store.useMicrosoft.getState().busy[await sourceId()]?.error).toBe('notices:busyTime.throttled')
    graphAnswer = null
    await ms.syncMsBusy('srv', true)
    expect(asked).toHaveLength(1)
    vi.setSystemTime(Date.now() + 31_000)
    await ms.syncMsBusy('srv', true)
    expect(asked).toHaveLength(2)
    expect(copies()).toHaveLength(2)
  })

  it('removes exactly its copies when turned off, and moves them to another calendar', async () => {
    const others = [`${TARGET}hubbub-busy-0a1b2c3d4e5f-0011223344556677.ics`, `${TARGET}dentist.ics`]
    for (const href of others) nextcloud.set(href, 'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n')
    await ms.setMsBusy('ms1', 'cal1', BUSY)
    await ms.setMsBusy('ms1', 'cal1', { ...BUSY, calendarHref: OTHER })
    expect(copies(TARGET)).toEqual([])
    expect(copies(OTHER)).toHaveLength(2)
    await ms.setMsBusy('ms1', 'cal1', null)
    expect([...nextcloud.keys()]).toEqual(others)
    expect(store.useMicrosoft.getState().accounts[0].busy).toEqual({})
    expect(store.useMicrosoft.getState().busy).toEqual({})
  })

  it('removes the copies when the account goes, moves to another server or stops showing calendars', async () => {
    await ms.setMsBusy('ms1', 'cal1', BUSY)
    await ms.updateMsAccount('ms1', { parts: { mail: false, calendar: false, contacts: false } })
    expect(copies()).toEqual([])
    // Kept for when it's back on
    expect(store.useMicrosoft.getState().accounts[0].busy).toEqual({ cal1: BUSY })
    await ms.updateMsAccount('ms1', { parts: { mail: false, calendar: true, contacts: false } })
    await ms.syncMsBusy('srv', true)
    expect(copies()).toHaveLength(2)
    await ms.updateMsAccount('ms1', { serverId: 'srv2' })
    expect(copies()).toEqual([])
    expect(store.useMicrosoft.getState().accounts[0].busy).toBeUndefined()

    accounts = [account()]
    store.useMicrosoft.setState({ accounts })
    await ms.setMsBusy('ms1', 'cal1', BUSY)
    expect(copies()).toHaveLength(2)
    expect(await ms.removeMsAccount('ms1')).toEqual({ busyLeft: false })
    expect(copies()).toEqual([])
    expect(store.useMicrosoft.getState().accounts).toEqual([])
  })

  it('hides its copies in the server’s calendar only while the calendar itself shows there', async () => {
    await ms.setMsBusy('ms1', 'cal1', BUSY)
    const id = await sourceId()
    expect(ms.knownMsBusy('srv', id)).toBe(true)
    expect(ms.knownMsBusy('srv2', id)).toBe(false)
    expect(ms.knownMsBusy('srv', 'ms_ms1_0000000000')).toBe(false)
    // Its own hub keeps its calendars out of the server's
    store.useMicrosoft.setState((s) => void (s.accounts[0].mode = 'hub'))
    expect(ms.knownMsBusy('srv', id)).toBe(false)
  })

  it('goes with a calendar that’s gone from the account, once its copies are removed', async () => {
    await ms.setMsBusy('ms1', 'cal1', BUSY)
    // Still there: nothing changes
    await ms.forgetGoneCalendars('ms1', ['cal1', 'cal2'])
    expect(copies()).toHaveLength(2)
    // Nextcloud can't be reached: the setting stays, to try again
    const calendarObject = window.hubbub.calendarObject
    window.hubbub.calendarObject = async () => ({ status: 503 }) as never
    await ms.forgetGoneCalendars('ms1', ['cal2'])
    expect(store.useMicrosoft.getState().accounts[0].busy).toEqual({ cal1: BUSY })
    window.hubbub.calendarObject = calendarObject
    await ms.forgetGoneCalendars('ms1', ['cal2'])
    expect(copies()).toEqual([])
    expect(store.useMicrosoft.getState().accounts[0].busy).toEqual({})
  })
})
