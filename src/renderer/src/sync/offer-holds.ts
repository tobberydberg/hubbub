import { t } from '@renderer/i18n'
import { usePrefs, type OfferHold } from '@renderer/store/prefs'
import { useApp } from '@renderer/store/app'
import { useCalendar } from '@renderer/store/calendar'
import { calendarOn } from './calendar-access'
import { fetchEvents, refreshCalendars } from './calendar'

// Times offered to someone can be held in your calendar as tentative events, so nothing else is booked
// over them meanwhile. They go away by themselves: all of them once a meeting is made at one of the times
// (any event of yours there that isn't a hold), and after a few days in any case.

const PREFIX = 'hubbub-hold-'
const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

const stamp = (ms: number): string => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')

/** The calendar holds go into: the default for new events, else your first own one */
async function target(accountId: string): Promise<string> {
  if (!useCalendar.getState().accounts[accountId]?.calendars) await refreshCalendars(accountId)
  const calendars = useCalendar.getState().accounts[accountId]?.calendars ?? []
  const chosen = usePrefs.getState().defaultCalendars[accountId]
  const writable = calendars.filter((c) => c.writable && !c.subscription)
  const c = writable.find((x) => x.href === chosen) ?? writable.find((x) => !x.sharedBy) ?? writable[0]
  if (!c) throw new Error(t('notices:offerHolds.noCalendar'))
  return c.href
}

/** Holds the times (tentative events) for `days` days at most */
export async function holdTimes(
  accountId: string,
  slots: number[],
  minutes: number,
  title: string,
  days: number
): Promise<void> {
  if (!calendarOn(accountId)) throw new Error(t('notices:offerHolds.calendarOff'))
  const href = await target(accountId)
  const group = crypto.randomUUID().slice(0, 8)
  const hrefs: string[] = []
  for (const [i, start] of slots.entries()) {
    const uid = `${PREFIX}${group}-${i}`
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Hubbub//Offered times//EN',
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTAMP:${stamp(Date.now())}`,
      `DTSTART:${stamp(start)}`,
      `DTEND:${stamp(start + minutes * 60_000)}`,
      `SUMMARY:${title.replace(/[\r\n,;\\]/g, ' ')}`,
      'DESCRIPTION:Offered to someone; Hubbub takes it away once a meeting is made at one of the offered times.',
      'STATUS:TENTATIVE',
      'TRANSP:OPAQUE',
      'END:VEVENT',
      'END:VCALENDAR',
      ''
    ].join('\r\n')
    const at = `${href.replace(/\/?$/, '/')}${uid}.ics`
    const res = await window.hubbub.calendarObject(accountId, {
      method: 'PUT',
      href: at,
      body: ics,
      etag: null
    })
    if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`)
    hrefs.push(at)
  }
  const prefs = usePrefs.getState()
  prefs.set({
    offerHolds: [
      ...prefs.offerHolds,
      {
        accountId,
        hrefs,
        slots,
        minutes,
        until: Math.min(Date.now() + days * 86_400_000, Math.max(...slots))
      }
    ]
  })
  void refreshCalendars(accountId, true)
}

async function release(hold: OfferHold): Promise<void> {
  for (const href of hold.hrefs)
    await window.hubbub
      .calendarObject(hold.accountId, { method: 'DELETE', href, body: '', etag: null })
      .catch(() => undefined)
  const prefs = usePrefs.getState()
  prefs.set({ offerHolds: prefs.offerHolds.filter((h) => h !== hold && h.hrefs[0] !== hold.hrefs[0]) })
  void refreshCalendars(hold.accountId, true)
}

/** Whether a meeting was made at one of the held times: an event of yours there that isn't a hold */
async function taken(hold: OfferHold): Promise<boolean> {
  const calendars = (useCalendar.getState().accounts[hold.accountId]?.calendars ?? []).filter(
    (c) => !c.subscription
  )
  const from = Math.min(...hold.slots)
  const to = Math.max(...hold.slots) + hold.minutes * 60_000
  for (const c of calendars) {
    const events = await fetchEvents(hold.accountId, c, from, to).catch(() => [])
    if (
      events.some(
        (e) =>
          !e.uid.startsWith(PREFIX) &&
          !e.allDay &&
          hold.slots.some((s) => e.start < s + hold.minutes * 60_000 && e.end > s)
      )
    )
      return true
  }
  return false
}

export function startOfferHoldWatch(): void {
  const check = async (): Promise<void> => {
    for (const hold of usePrefs.getState().offerHolds) {
      if (useApp.getState().accounts[hold.accountId]?.status !== 'online') continue
      try {
        if (Date.now() > hold.until || (await taken(hold))) await release(hold)
      } catch (err) {
        console.warn('[holds]', errorText(err))
      }
    }
  }
  setTimeout(() => void check(), 30_000)
  setInterval(() => void check(), 15 * 60_000)
}
