import ICAL from 'ical.js'
import { decode, element, text } from './calendars'

// Free/busy from the server's scheduling (when people on the server, and calendars it knows, are busy),
// and the next time everyone is free, for "Find a time" when planning a meeting.

export type Period = [start: number, end: number]

/** Busy periods per address (lower case); null for addresses the server knows nothing about */
export function parseFreeBusy(xml: string): Record<string, Period[] | null> {
  const out: Record<string, Period[] | null> = {}
  for (const response of element('response', xml)) {
    const email = decode(text('href', text('recipient', response)))
      .replace(/^mailto:/i, '')
      .toLowerCase()
    if (!email) continue
    const status = text('request-status', response)
    const data = decode(text('calendar-data', response).replace(/^<!\[CDATA\[|\]\]>$/g, ''))
    if (!status.startsWith('2.') || !data.includes('BEGIN:VFREEBUSY')) {
      out[email] = null
      continue
    }
    const busy: Period[] = []
    try {
      const fb = new ICAL.Component(ICAL.parse(data)).getFirstSubcomponent('vfreebusy')
      for (const prop of fb?.getAllProperties('freebusy') ?? []) {
        if (String(prop.getParameter('fbtype') ?? 'BUSY').toUpperCase() === 'FREE') continue
        for (const v of prop.getValues() as ICAL.Period[]) {
          busy.push([v.start.toJSDate().getTime(), v.getEnd().toJSDate().getTime()])
        }
      }
    } catch {
      out[email] = null
      continue
    }
    out[email] = busy.sort((a, b) => a[0] - b[0])
  }
  return out
}

export interface SlotOptions {
  /** Working hours, local: 8 to 17 by default */
  dayStart?: number
  dayEnd?: number
  /** Look only on Monday to Friday */
  weekdays?: boolean
  /** Starts on whole quarters */
  stepMinutes?: number
  /** How far to look */
  days?: number
}

/** The first time from `from` on, within working hours, when nobody is busy for `length` ms */
export function nextFreeSlot(
  busy: Period[],
  from: number,
  length: number,
  opts: SlotOptions = {}
): number | null {
  const { dayStart = 8, dayEnd = 17, weekdays = true, stepMinutes = 15, days = 14 } = opts
  const step = stepMinutes * 60_000
  const sorted = [...busy].sort((a, b) => a[0] - b[0])
  let t = Math.ceil(from / step) * step
  const limit = from + days * 86_400_000
  while (t < limit) {
    const d = new Date(t)
    const open = new Date(d).setHours(dayStart, 0, 0, 0)
    const close = new Date(d).setHours(dayEnd, 0, 0, 0)
    const weekend = d.getDay() === 0 || d.getDay() === 6
    if ((weekdays && weekend) || t + length > close) {
      // The next day's opening
      t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, dayStart).getTime()
      continue
    }
    if (t < open) {
      t = open
      continue
    }
    const clash = sorted.find(([s, e]) => s < t + length && e > t)
    if (!clash) return t
    t = Math.ceil(clash[1] / step) * step
  }
  return null
}
