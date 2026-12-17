import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { GraphRequest, GraphResponse } from '@shared/microsoft'
import type { CalendarEvent, CalendarInfo } from '@renderer/lib/caldav'
import { graphEvent, msCalendarHref, type GraphEvent } from '@renderer/lib/graph-map'

// Answering and removing meetings in a Microsoft calendar through Graph: which event the request goes to
// (the occurrence or its series, in the calendar it's in), what the organizer is told, and a failure's
// notice with Graph's own code and message.

const h = vi.hoisted(() => ({ toasts: [] as [string, string | undefined][] }))
vi.mock('@renderer/i18n', () => ({
  t: (k: string, o?: Record<string, unknown>) => (o ? `${k} ${JSON.stringify(o)}` : k)
}))
vi.mock('@renderer/store/app', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@renderer/store/app')>()),
  showToast: (text: string, kind?: string) => void h.toasts.push([text, kind])
}))
vi.mock('./ms-busy', () => ({
  syncMsBusy: async () => undefined,
  forgetGoneCalendars: async () => undefined
}))
vi.mock('./ms-busy-into', () => ({
  syncMsBusyInto: async () => undefined,
  forgetGoneInto: async () => undefined
}))
vi.mock('./focus-calendars', () => ({ forgetFocusChoices: () => undefined }))

const CAL = msCalendarHref('ms1', 'cal1')
const sent: GraphRequest[] = []
let answer: (req: GraphRequest) => GraphResponse = () => ({ ok: true, status: 202, data: null })

const fail = (status: number, code: string, error: string): GraphResponse => ({
  ok: false,
  status,
  data: { error: { code, message: error } },
  error,
  code
})

const meeting: GraphEvent = {
  id: 'occ1',
  iCalUId: 'uid1',
  subject: 'Weekly sync',
  start: { dateTime: '2026-12-18T09:00:00.0000000', timeZone: 'UTC' },
  end: { dateTime: '2026-12-18T10:00:00.0000000', timeZone: 'UTC' },
  isOrganizer: false,
  organizer: { emailAddress: { name: 'Bob Test', address: 'bob@example.test' } },
  attendees: [{ emailAddress: { address: 'alice@example.test' }, status: { response: 'none' } }],
  responseStatus: { response: 'notResponded' },
  type: 'occurrence',
  seriesMasterId: 'master1',
  originalStart: '2026-12-18T09:00:00Z'
}
const asShown = (g: Partial<GraphEvent> = {}): CalendarEvent =>
  graphEvent({ ...meeting, ...g }, CAL, ['alice@example.test'])

let ms: typeof import('./ms-calendar')

beforeEach(async () => {
  vi.resetModules()
  sent.length = 0
  h.toasts.length = 0
  answer = () => ({ ok: true, status: 202, data: null })
  vi.stubGlobal('window', {
    hubbub: {
      microsoft: {
        graph: async (_ms: string, req: GraphRequest) => {
          sent.push(req)
          return answer(req)
        }
      }
    }
  })
  ms = await import('./ms-calendar')
})

const posts = (): string[] =>
  sent
    .filter((r) => r.method !== 'GET' || r.query?.$select === 'id,type,seriesMasterId')
    .map((r) => `${r.method} ${r.path}`)

describe('answering a Microsoft invitation', () => {
  it('a single meeting: in its calendar, and the organizer is told', async () => {
    const single = asShown({ id: 'one', type: 'singleInstance', seriesMasterId: null })
    expect(await ms.answerMsEvent('srv', single, 'ACCEPTED', false)).toBe(true)
    expect(sent[0]).toMatchObject({
      method: 'POST',
      path: '/me/calendars/cal1/events/one/accept',
      body: { sendResponse: true }
    })
  })

  it('one occurrence, or one changed on its own, by its own id', async () => {
    await ms.answerMsEvent('srv', asShown(), 'TENTATIVE', true)
    await ms.answerMsEvent('srv', asShown({ id: 'exc1', type: 'exception' }), 'DECLINED', true)
    expect(posts()).toEqual([
      'POST /me/calendars/cal1/events/occ1/tentativelyAccept',
      'POST /me/calendars/cal1/events/exc1/decline'
    ])
  })

  it('every occurrence: the series, from an occurrence or an exception', async () => {
    await ms.answerMsEvent('srv', asShown(), 'ACCEPTED', false)
    await ms.answerMsEvent('srv', asShown({ id: 'exc1', type: 'exception' }), 'ACCEPTED', false)
    expect(posts()).toEqual([
      'POST /me/calendars/cal1/events/master1/accept',
      'POST /me/calendars/cal1/events/master1/accept'
    ])
  })

  it('sends the organizer nothing when they asked for no answers', async () => {
    await ms.answerMsEvent('srv', asShown({ responseRequested: false }), 'ACCEPTED', false)
    expect(sent[0].body).toEqual({ sendResponse: false })
  })

  it('asks the occurrence for its series again when Graph doesn’t find the series', async () => {
    answer = (req) => {
      if (req.path.endsWith('/master1/accept'))
        return fail(404, 'ErrorItemNotFound', 'The specified object was not found in the store.')
      if (req.method === 'GET' && req.path.endsWith('/occ1'))
        return { ok: true, status: 200, data: { id: 'occ1', type: 'occurrence', seriesMasterId: 'master2' } }
      return { ok: true, status: 202, data: null }
    }
    expect(await ms.answerMsEvent('srv', asShown(), 'ACCEPTED', false)).toBe(true)
    expect(posts()).toEqual([
      'POST /me/calendars/cal1/events/master1/accept',
      'GET /me/calendars/cal1/events/occ1',
      'POST /me/calendars/cal1/events/master2/accept'
    ])
  })

  it('says Graph’s code and message when the answer can’t be sent', async () => {
    answer = (req) =>
      req.method === 'POST'
        ? fail(400, 'ErrorInvalidRequest', 'Your request can’t be completed.')
        : { ok: true, status: 200, data: { seriesMasterId: 'master1' } }
    expect(await ms.answerMsEvent('srv', asShown(), 'ACCEPTED', false)).toBe(false)
    // Only a series that isn't found is looked up again
    expect(posts()).toEqual(['POST /me/calendars/cal1/events/master1/accept'])
    expect(h.toasts.at(-1)).toEqual([
      'notices:microsoft.answerNotSent {"error":"ErrorInvalidRequest: Your request can’t be completed. (HTTP 400)"}',
      'error'
    ])
  })
})

describe('removing a meeting from a Microsoft calendar', () => {
  const own: CalendarInfo = { href: CAL, name: 'Calendar', color: '#000', order: 0, writable: true, ctag: '' }

  it('declines someone else’s meeting first, so the organizer is told, then deletes it', async () => {
    await ms.removeMsEvent('srv', asShown(), false)
    expect(posts()).toEqual([
      'POST /me/calendars/cal1/events/master1/decline',
      'DELETE /me/calendars/cal1/events/master1'
    ])
    expect(sent[0].body).toEqual({ sendResponse: true })
  })

  it('only deletes it, without declining, when you say not to tell the organizer', async () => {
    await ms.removeMsEvent('srv', asShown(), false, false)
    await ms.removeMsEvent('srv', asShown(), true, false)
    expect(posts()).toEqual([
      'DELETE /me/calendars/cal1/events/master1',
      'DELETE /me/calendars/cal1/events/occ1'
    ])
  })

  it('deletes only one occurrence when asked to', async () => {
    await ms.removeMsEvent('srv', asShown(), true)
    expect(posts()).toEqual([
      'POST /me/calendars/cal1/events/occ1/decline',
      'DELETE /me/calendars/cal1/events/occ1'
    ])
  })

  it('just deletes your own event, a declined or cancelled one, or one that wants no answers', async () => {
    await ms.removeMsEvent(
      'srv',
      asShown({ isOrganizer: true, type: 'singleInstance', seriesMasterId: null }),
      false
    )
    await ms.removeMsEvent('srv', asShown({ responseStatus: { response: 'declined' } }), false)
    await ms.removeMsEvent('srv', asShown({ isCancelled: true }), false)
    await ms.removeMsEvent('srv', asShown({ responseRequested: false }), false)
    expect(posts().every((p) => p.startsWith('DELETE'))).toBe(true)
    expect(ms.msRemovalDeclines(asShown(), [{ ...own, sharedBy: 'Carol' }])).toBe(false)
    expect(ms.msRemovalDeclines(asShown(), [own])).toBe(true)
  })

  it('still deletes it when the decline fails, and says the organizer wasn’t told', async () => {
    answer = (req) =>
      req.method === 'POST' ? fail(400, 'ErrorInvalidRequest', 'Nope') : { ok: true, status: 204, data: null }
    await ms.removeMsEvent('srv', asShown(), false)
    expect(posts().at(-1)).toBe('DELETE /me/calendars/cal1/events/master1')
    expect(h.toasts.at(-1)?.[0]).toContain('notices:microsoft.declineNotSent')
    expect(h.toasts.at(-1)?.[0]).toContain('ErrorInvalidRequest: Nope (HTTP 400)')
  })

  it('fails with Graph’s reason when it can’t be deleted', async () => {
    answer = (req) =>
      req.method === 'DELETE'
        ? fail(403, 'ErrorAccessDenied', 'Access is denied.')
        : { ok: true, status: 202, data: null }
    await expect(ms.removeMsEvent('srv', asShown(), false)).rejects.toThrow(
      'ErrorAccessDenied: Access is denied. (HTTP 403)'
    )
  })
})
