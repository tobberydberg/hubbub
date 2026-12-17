import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CalendarEvent, EventAttachment } from '@renderer/lib/caldav'
import type { EventForm } from '@renderer/lib/event-jobs'
import type { SaveRequest } from './calendar-edit'

// Saving and deleting events in the background: the pending state from the moment the form closes until
// the calendar has it, failures kept with everything typed (and tried again from where they stopped), and
// deletes that can be undone for a few seconds.

const mocks = vi.hoisted(() => ({
  toast: vi.fn(),
  setApp: vi.fn(),
  writeEvent: vi.fn(),
  withConversation: vi.fn(),
  removeEvent: vi.fn(),
  refresh: vi.fn(),
  share: vi.fn()
}))
vi.mock('@renderer/i18n', () => ({
  t: (k: string, o?: Record<string, unknown>) => (o ? `${k} ${JSON.stringify(o)}` : k)
}))
vi.mock('@renderer/store/app', () => ({
  showToast: mocks.toast,
  setApp: mocks.setApp,
  useApp: { getState: () => ({ accounts: {} }) }
}))
vi.mock('./calendar-access', () => ({ allowed: () => true }))
vi.mock('./calendar', () => ({
  refreshCalendars: mocks.refresh,
  loadView: vi.fn(),
  openEvent: vi.fn(),
  setCalendarDate: vi.fn(),
  showCalendar: vi.fn()
}))
vi.mock('./calendar-edit', () => ({
  organizerFor: () => ({ name: 'Alice Test', email: 'alice@example.test' }),
  writeEvent: mocks.writeEvent,
  withConversation: mocks.withConversation,
  removeEvent: mocks.removeEvent
}))
vi.mock('@renderer/api/nextcloud', () => ({
  ShareType: { Link: 3 },
  nextcloud: () => ({ share: mocks.share })
}))

const jobs = await import('./event-jobs')
const {
  useEventJobs,
  saveInBackground,
  retrySave,
  editSave,
  formOf,
  deleteInBackground,
  undoDelete,
  UNDO_MS
} = jobs

const CAL = '/remote.php/dav/calendars/alice/personal/'
const at = (d: number, h: number): number => new Date(2026, 11, d, h).getTime()
const form = { title: 'Design review' } as EventForm
const request = (over: Partial<SaveRequest> = {}): SaveRequest => ({
  calendarHref: CAL,
  draft: {
    title: 'Design review',
    start: at(16, 14),
    end: at(16, 15),
    allDay: false,
    location: '',
    description: '',
    reminder: 10,
    repeat: null,
    attendees: [{ name: 'Bob Test', email: 'bob@example.test' }]
  },
  withTalk: true,
  talkParticipants: ['bob'],
  ...over
})
const event = (over: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: `${CAL}a.ics#`,
  href: `${CAL}a.ics`,
  calendarHref: CAL,
  uid: 'a',
  title: 'Standup',
  start: at(15, 9),
  end: at(15, 10),
  allDay: false,
  attendees: [],
  reminders: [],
  ...over
})
const state = () => useEventJobs.getState().jobs
const flush = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

/** A promise to settle by hand */
function later<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((a, b) => {
    resolve = a
    reject = b
  })
  return { promise, resolve, reject }
}

beforeEach(() => {
  useEventJobs.setState({ jobs: [] })
  for (const m of Object.values(mocks)) m.mockReset()
  mocks.refresh.mockResolvedValue(undefined)
  mocks.withConversation.mockImplementation(async (_: string, req: SaveRequest) => ({
    ...req,
    withTalk: false,
    draft: { ...req.draft, location: 'https://cloud.example.test/call/abc' }
  }))
})
afterEach(() => vi.useRealTimers())

describe('saving in the background', () => {
  it('shows the event at once, pending, step by step, then as saved with a toast to open it', async () => {
    const saving = later<{ queued: boolean; href: string }>()
    mocks.writeEvent.mockReturnValue(saving.promise)
    expect(saveInBackground('acc', request(), { share: null, form })).toBe(true)
    expect(state()).toHaveLength(1)
    expect(state()[0]).toMatchObject({ kind: 'save', state: 'running' })
    expect(state()[0].event.title).toBe('Design review')
    await flush()
    // The conversation is made first, then it's saved with it
    expect(mocks.withConversation).toHaveBeenCalledTimes(1)
    expect(state()[0].step).toBe('save')
    expect(mocks.writeEvent.mock.calls[0][1].draft.location).toBe('https://cloud.example.test/call/abc')
    saving.resolve({ queued: false, href: `${CAL}new.ics` })
    await flush()
    // Shown as saved once the calendar has it
    expect(mocks.refresh).toHaveBeenCalledWith('acc', true)
    expect(state()).toEqual([])
    const [text, kind, action] = mocks.toast.mock.calls.at(-1)!
    expect(text).toBe('notices:events.jobSavedInvited {"title":"Design review","count":1}')
    expect(kind).toBe('info')
    expect(action.label).toBe('common:actions.open')
  })

  it('shares the files with the people invited first, as links', async () => {
    const file = { name: '/Docs/plan.pdf', url: 'u', fileId: '7' } as EventAttachment
    mocks.share.mockResolvedValue({ url: 'https://cloud.example.test/s/x' })
    mocks.writeEvent.mockResolvedValue({ queued: false })
    saveInBackground('acc', request({ withTalk: false }), { share: [file], form })
    await flush()
    expect(mocks.writeEvent.mock.calls[0][1].draft.attachments).toEqual([
      { ...file, url: 'https://cloud.example.test/s/x', sharedTypes: '3' }
    ])
  })

  it('keeps one that failed with its error, and tries again from where it stopped', async () => {
    mocks.writeEvent.mockRejectedValueOnce(new Error('HTTP 500'))
    saveInBackground('acc', request(), { share: null, form })
    await flush()
    expect(state()[0]).toMatchObject({ state: 'failed', error: 'HTTP 500' })
    const [text, kind, action] = mocks.toast.mock.calls.at(-1)!
    expect(text).toContain('notices:events.jobNotSaved')
    expect(kind).toBe('error')
    expect(action.label).toBe('common:actions.retry')
    // Nothing typed is lost
    expect(formOf(state()[0].id)).toBe(form)
    mocks.writeEvent.mockResolvedValueOnce({ queued: false })
    action.run()
    await flush()
    // The conversation made the first time is the one saved: not a second one
    expect(mocks.withConversation).toHaveBeenCalledTimes(1)
    expect(mocks.writeEvent).toHaveBeenCalledTimes(2)
    expect(mocks.writeEvent.mock.calls[1][1].draft.location).toBe('https://cloud.example.test/call/abc')
    expect(state()).toEqual([])
  })

  it('opens one that failed in its form again, and a save from there takes its place', async () => {
    mocks.writeEvent.mockRejectedValue(new Error('offline'))
    saveInBackground('acc', request({ existing: event() }), { share: null, form })
    await flush()
    const failed = state()[0]
    editSave(failed.id)
    expect(mocks.setApp).toHaveBeenCalledWith({
      modal: { type: 'event-edit', accountId: 'acc', eventId: event().id, restore: failed.id }
    })
    // Saved again from the form: it takes the failed one's place (and fails here too)
    saveInBackground('acc', request({ existing: event() }), { share: null, form, replaces: failed.id })
    expect(state().map((j) => j.id)).not.toContain(failed.id)
    expect(state()).toHaveLength(1)
    retrySave(state()[0].id)
    await flush()
    expect(state()[0].state).toBe('failed')
  })

  it('isn’t read again when it was kept to send when back online', async () => {
    mocks.writeEvent.mockResolvedValue({ queued: true, href: `${CAL}new.ics` })
    saveInBackground('acc', request({ withTalk: false }), { share: null, form })
    await flush()
    expect(mocks.refresh).not.toHaveBeenCalled()
    expect(mocks.toast.mock.calls.at(-1)![0]).toContain('notices:events.offlineNote')
  })
})

describe('deleting in the background', () => {
  it('takes it away at once, and sends the delete only when it can’t be undone any more', async () => {
    vi.useFakeTimers()
    mocks.removeEvent.mockResolvedValue({ queued: false })
    deleteInBackground('acc', event(), false)
    expect(state()[0]).toMatchObject({ kind: 'delete', state: 'waiting' })
    const [text, , action, stays] = mocks.toast.mock.calls.at(-1)!
    expect(text).toBe('notices:events.jobDeleted {"title":"Standup"}')
    expect(action.label).toBe('common:actions.undo')
    expect(stays).toBe(UNDO_MS)
    // Not twice
    deleteInBackground('acc', event(), false)
    expect(state()).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(UNDO_MS - 1)
    expect(mocks.removeEvent).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(mocks.removeEvent).toHaveBeenCalledWith('acc', event(), false, true)
    await vi.runAllTimersAsync()
    expect(state()).toEqual([])
  })

  it('removes someone else’s meeting without telling its organizer when asked to', async () => {
    vi.useFakeTimers()
    mocks.removeEvent.mockResolvedValue({ queued: false })
    deleteInBackground('acc', event(), false, false)
    expect(state()[0]).toMatchObject({ kind: 'delete', tell: false })
    await vi.advanceTimersByTimeAsync(UNDO_MS)
    expect(mocks.removeEvent).toHaveBeenCalledWith('acc', event(), false, false)
    await vi.runAllTimersAsync()
  })

  it('brings it back with Undo, and nothing is deleted', async () => {
    vi.useFakeTimers()
    deleteInBackground('acc', event(), true)
    mocks.toast.mock.calls.at(-1)![2].run()
    expect(state()).toEqual([])
    await vi.advanceTimersByTimeAsync(UNDO_MS * 2)
    expect(mocks.removeEvent).not.toHaveBeenCalled()
    undoDelete('gone')
  })

  it('brings it back when the delete fails, and says why', async () => {
    vi.useFakeTimers()
    mocks.removeEvent.mockRejectedValue(new Error('HTTP 403'))
    deleteInBackground('acc', event(), false)
    await vi.advanceTimersByTimeAsync(UNDO_MS)
    await vi.runAllTimersAsync()
    expect(state()).toEqual([])
    expect(mocks.toast.mock.calls.at(-1)!.slice(0, 2)).toEqual([
      'notices:events.deleteFailed {"error":"HTTP 403"}',
      'error'
    ])
  })
})
