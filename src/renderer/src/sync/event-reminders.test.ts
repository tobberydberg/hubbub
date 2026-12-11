import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CalendarEvent } from '@renderer/lib/caldav'

// Event reminders that stay until handled: from the events' own reminders and from Nextcloud's reminder
// notifications, one reminder however many tell of it; snoozed ones come back, dismissed ones never do
// (also after a restart), and dismissing one dismisses Nextcloud's notification about it.

const h = vi.hoisted(() => {
  const kept = new Map<string, string>()
  globalThis.localStorage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
    clear: () => kept.clear()
  } as Storage
  return {
    kept,
    events: [] as CalendarEvent[],
    shared: new Set<string>(),
    notify:
      vi.fn<(opts: Record<string, unknown>, onClick?: () => void, onAction?: (i: number) => void) => void>(),
    dismissNotification: vi.fn<(accountId: string, id: number) => Promise<void>>(),
    close: vi.fn<(tag: string) => Promise<void>>(),
    openExternal: vi.fn<(url: string) => Promise<void>>(),
    openEvent: vi.fn(),
    joinEventCall: vi.fn(),
    showCalendar: vi.fn()
  }
})

vi.mock('./calendar', () => ({
  upcomingEvents: (_a: string, all = false) =>
    all ? h.events : h.events.filter((e) => !h.shared.has(e.calendarHref)),
  remindsOf: (_a: string, href: string) => !h.shared.has(href),
  findEvent: (_a: string, id: string) => h.events.find((e) => e.id === id),
  joinEventCall: (...a: unknown[]) => h.joinEventCall(...a),
  nextcloudCalendarUrl: () => 'https://cloud.example.com/apps/calendar',
  openEvent: (...a: unknown[]) => h.openEvent(...a),
  showCalendar: (...a: unknown[]) => h.showCalendar(...a)
}))
vi.mock('./calendar-access', () => ({ calendarOn: () => true }))
vi.mock('./actions', () => ({ selectAccount: () => undefined, openRoom: () => undefined }))
vi.mock('./notifications', () => ({
  dismissNotification: (a: string, id: number) => h.dismissNotification(a, id)
}))
vi.mock('./desktop-notify', () => ({
  desktopNotify: (o: Record<string, unknown>, onClick?: () => void, onAction?: (i: number) => void) =>
    h.notify(o, onClick, onAction),
  kindLabel: (k: string) => `kind:${k}`
}))

const MIN = 60_000
const NOW = Date.UTC(2026, 11, 10, 9, 0)

const event = (over: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: '/cal/a.ics#',
  href: '/cal/a.ics',
  calendarHref: '/cal/',
  uid: 'uid-a',
  title: 'Sprint review',
  start: NOW + 10 * MIN,
  end: NOW + 40 * MIN,
  allDay: false,
  attendees: [],
  reminders: [10],
  ...over
})

async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Nextcloud's reminder notification for event uid-a, sent at `sent` */
const serverNotice = async (id: number, sent: number) => ({
  notification_id: id,
  app: 'dav',
  object_type: 'dav',
  object_id: await sha256('uid-a'),
  subject: 'Sprint review (in 10 minutes)',
  message: 'Calendar: Personal',
  datetime: new Date(sent).toISOString()
})

let mod: typeof import('./event-reminders')
let reminders: typeof import('@renderer/store/reminders').useReminders
let prefs: typeof import('@renderer/store/prefs').usePrefs

async function load(): Promise<void> {
  vi.resetModules()
  mod = await import('./event-reminders')
  reminders = (await import('@renderer/store/reminders')).useReminders
  prefs = (await import('@renderer/store/prefs')).usePrefs
  const app = (await import('@renderer/store/app')).useApp
  app.setState({ accountOrder: ['s1'] })
}

/** Starts looking (the first look is 3 seconds in) */
async function start(): Promise<void> {
  mod.startEventReminders()
  await vi.advanceTimersByTimeAsync(3_000)
}

beforeEach(async () => {
  vi.useFakeTimers({ now: NOW - 3_000, toFake: ['setTimeout', 'setInterval', 'Date'] })
  h.kept.clear()
  h.events = [event()]
  h.notify.mockReset()
  h.dismissNotification.mockReset().mockResolvedValue(undefined)
  h.close.mockReset().mockResolvedValue(undefined)
  h.openExternal.mockReset()
  h.openEvent.mockReset()
  ;(globalThis as { window?: unknown }).window = {
    hubbub: {
      notify: { close: h.close },
      app: { focusWindow: async () => undefined, openExternal: h.openExternal }
    },
    addEventListener: () => undefined,
    localStorage: globalThis.localStorage
  }
  await load()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('event reminders', () => {
  it('puts a due reminder in the window and tells once, saying it is an event reminder', async () => {
    await start()
    expect(reminders.getState().items.map((x) => x.title)).toEqual(['Sprint review'])
    expect(h.notify).toHaveBeenCalledTimes(1)
    expect(h.notify.mock.calls[0][0]).toMatchObject({
      title: 'Sprint review',
      kind: 'kind:event',
      actions: ['Snooze 5 minutes', 'Dismiss']
    })
    expect(String(h.notify.mock.calls[0][0].body)).toMatch(/^In 10 minutes · /)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(h.notify).toHaveBeenCalledTimes(1)
    expect(reminders.getState().items).toHaveLength(1)
  })

  it('brings a snoozed reminder back when its time comes', async () => {
    await start()
    const item = reminders.getState().items[0]
    mod.snoozeReminder(item, 5)
    expect(reminders.getState().items).toEqual([])
    expect(h.close).toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(4 * MIN)
    expect(reminders.getState().items).toEqual([])
    await vi.advanceTimersByTimeAsync(MIN)
    expect(reminders.getState().items.map((x) => x.key)).toEqual([item.key])
    expect(h.notify).toHaveBeenCalledTimes(2)
  })

  it('snoozes and dismisses from the notification’s buttons', async () => {
    await start()
    const onAction = h.notify.mock.calls[0][2]!
    onAction(0)
    expect(reminders.getState().snoozed).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(5 * MIN)
    h.notify.mock.calls[1][2]!(1)
    expect(reminders.getState().items).toEqual([])
    expect(reminders.getState().snoozed).toEqual([])
  })

  it('never shows a dismissed reminder again, also after a restart', async () => {
    await start()
    mod.dismissReminder(reminders.getState().items[0])
    await vi.advanceTimersByTimeAsync(MIN)
    expect(reminders.getState().items).toEqual([])
    await load()
    await start()
    expect(reminders.getState().items).toEqual([])
    expect(h.notify).toHaveBeenCalledTimes(1)
  })

  it('keeps a reminder in the window across a restart', async () => {
    await start()
    await load()
    expect(reminders.getState().items.map((x) => x.title)).toEqual(['Sprint review'])
  })

  it('shows a later reminder of the same event in place of the earlier one', async () => {
    h.events = [event({ reminders: [5, 10] })]
    await start()
    await vi.advanceTimersByTimeAsync(5 * MIN)
    const items = reminders.getState().items
    expect(items).toHaveLength(1)
    expect(items[0].alarmAt).toBe(NOW + 5 * MIN)
    expect(h.notify).toHaveBeenCalledTimes(2)
  })

  it("joins Nextcloud's notification to the reminder shown, and dismisses it with it", async () => {
    await start()
    await mod.serverReminder('s1', await serverNotice(7, NOW + 2 * MIN), true)
    expect(h.notify).toHaveBeenCalledTimes(1)
    const [item] = reminders.getState().items
    expect(item.serverIds).toEqual([7])
    mod.dismissReminder(item)
    expect(h.dismissNotification).toHaveBeenCalledWith('s1', 7)
  })

  it("dismisses Nextcloud's notification for a reminder dismissed before it came", async () => {
    await start()
    mod.dismissReminder(reminders.getState().items[0])
    await mod.serverReminder('s1', await serverNotice(8, NOW + 4 * MIN), true)
    expect(h.dismissNotification).toHaveBeenCalledWith('s1', 8)
    expect(reminders.getState().items).toEqual([])
    expect(h.notify).toHaveBeenCalledTimes(1)
  })

  it("shows Nextcloud's reminder first when it comes before Hubbub's look, and only once", async () => {
    vi.setSystemTime(NOW)
    await mod.serverReminder('s1', await serverNotice(9, NOW), true)
    expect(reminders.getState().items.map((x) => x.serverIds)).toEqual([[9]])
    await start()
    expect(reminders.getState().items).toHaveLength(1)
    expect(h.notify).toHaveBeenCalledTimes(1)
  })

  it("leaves Nextcloud's reminder of an event in someone else's shared calendar alone", async () => {
    h.events = [event()]
    h.shared = new Set([h.events[0].calendarHref])
    vi.setSystemTime(NOW)
    await mod.serverReminder('s1', await serverNotice(12, NOW), true)
    await start()
    expect(reminders.getState().items).toEqual([])
    expect(h.notify).not.toHaveBeenCalled()
    expect(h.dismissNotification).not.toHaveBeenCalled()
    h.shared = new Set()
  })

  it('shows a reminder only Nextcloud knows of, by what its notification says', async () => {
    h.events = []
    vi.setSystemTime(NOW)
    await mod.serverReminder('s1', { ...(await serverNotice(10, NOW)), subject: 'Dentist (in 1 hour)' }, true)
    const [item] = reminders.getState().items
    expect(item).toMatchObject({ title: 'Dentist', detail: 'Calendar: Personal', serverIds: [10] })
    // An old one (there before Hubbub started) isn't shown
    await mod.serverReminder('s1', await serverNotice(11, NOW - 60 * MIN), false)
    expect(reminders.getState().items).toHaveLength(1)
  })

  it('dismisses a reminder whose Nextcloud notification was dismissed elsewhere', async () => {
    await start()
    await mod.serverReminder('s1', await serverNotice(7, NOW + MIN), true)
    mod.serverRemindersLeft('s1', new Set([7]))
    expect(reminders.getState().items).toHaveLength(1)
    mod.serverRemindersLeft('s1', new Set([3]))
    expect(reminders.getState().items).toEqual([])
    expect(h.dismissNotification).not.toHaveBeenCalled()
  })

  it('as a notification only, tells once and keeps nothing in the window', async () => {
    prefs.getState().set({ eventReminderStyle: 'notification' })
    await start()
    expect(reminders.getState().items).toEqual([])
    expect(h.notify).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(MIN)
    expect(h.notify).toHaveBeenCalledTimes(1)
    // Clicking it opens the event
    h.notify.mock.calls[0][1]!()
    expect(h.openEvent).toHaveBeenCalled()
  })

  it('empties the window when turned to notifications only, and shows nothing when off', async () => {
    await start()
    prefs.getState().set({ eventReminderStyle: 'notification' })
    expect(reminders.getState().items).toEqual([])
    prefs.getState().set({ eventReminders: false })
    h.events = [event({ uid: 'b', id: 'b' })]
    await vi.advanceTimersByTimeAsync(MIN)
    expect(h.notify).toHaveBeenCalledTimes(1)
  })

  it('is silent with desktop notifications off, but still in the window', async () => {
    prefs.getState().set({ notificationsEnabled: false })
    await start()
    expect(reminders.getState().items).toHaveLength(1)
    expect(h.notify).not.toHaveBeenCalled()
  })

  it('opens and joins the event', async () => {
    h.events = [event({ talkToken: 'abc' })]
    await start()
    const [item] = reminders.getState().items
    mod.openReminder(item)
    expect(h.showCalendar).toHaveBeenCalledWith('s1', true)
    expect(h.openEvent).toHaveBeenCalledWith('s1', h.events[0])
    mod.joinReminder(item)
    expect(h.joinEventCall).toHaveBeenCalledWith('s1', h.events[0])
    mod.joinReminder({ ...item, talkToken: undefined, meetingUrl: 'https://zoom.us/j/1' })
    expect(h.openExternal).toHaveBeenCalledWith('https://zoom.us/j/1')
  })

  it('dismisses all at once', async () => {
    h.events = [event(), event({ uid: 'b', id: 'b' })]
    await start()
    expect(reminders.getState().items).toHaveLength(2)
    mod.dismissAllReminders()
    expect(reminders.getState().items).toEqual([])
  })
})
