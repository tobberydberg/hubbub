// Choices like "In 1 hour" or "Tomorrow at 9:00" for reminders and scheduled messages.
import { dateLocale } from '@renderer/lib/locale'
import { t } from '@renderer/i18n'

export interface TimeChoice {
  /** Which choice: the relative ones ("In 1 hour") start with "in" */
  id: 'in20m' | 'in1h' | 'in3h' | 'tomorrow' | 'monday'
  label: string
  /** Unix seconds */
  at: number
}

const MORNING = 9

function atHour(day: Date, hour: number): Date {
  const d = new Date(day)
  d.setHours(hour, 0, 0, 0)
  return d
}

const seconds = (d: Date): number => Math.floor(d.getTime() / 1000)

export function laterChoices(now = new Date()): TimeChoice[] {
  const tomorrow = atHour(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1), MORNING)
  // Next Monday, a week ahead when today is Monday
  const daysToMonday = (8 - now.getDay()) % 7 || 7
  const monday = atHour(new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysToMonday), MORNING)
  const base = seconds(now)
  const morning = `${MORNING}:00`
  return [
    { id: 'in20m', label: t('time.later.inMinutes', { count: 20 }), at: base + 20 * 60 },
    { id: 'in1h', label: t('time.later.inHours', { count: 1 }), at: base + 60 * 60 },
    { id: 'in3h', label: t('time.later.inHours', { count: 3 }), at: base + 3 * 60 * 60 },
    { id: 'tomorrow', label: t('time.later.tomorrowAt', { time: morning }), at: seconds(tomorrow) },
    { id: 'monday', label: t('time.later.mondayAt', { time: morning }), at: seconds(monday) }
  ]
}

/** What a choice adds to its label: the time for "In 20 minutes", the date for "Monday at 9:00" */
export function choiceHint(c: TimeChoice, now = new Date()): string | undefined {
  const at = atParts(c.at, now)
  if (c.id.startsWith('in')) return at.day === null ? formatAt(c.at, now) : at.time
  return at.day === null ? at.date : undefined
}

/** A moment's day (0 today, 1 tomorrow, else null), time and date */
function atParts(unix: number, now: Date): { day: 0 | 1 | null; time: string; date: string } {
  const d = new Date(unix * 1000)
  const time = d.toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit' })
  const day = (x: Date): number => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((day(d) - day(now)) / 86_400_000)
  const date = d.toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' })
  return { day: diff === 0 || diff === 1 ? diff : null, time, date }
}

/**
 * "Today 14:35", "Tomorrow 9:00", "Mon 24 Nov, 9:00"; `inSentence` for the middle of a sentence ("today
 * 14:35")
 */
export function formatAt(unix: number, now = new Date(), inSentence = false): string {
  const { day, time, date } = atParts(unix, now)
  if (day === 0) return inSentence ? t('time.todayAtInSentence', { time }) : t('time.todayAt', { time })
  if (day === 1) return inSentence ? t('time.tomorrowAtInSentence', { time }) : t('time.tomorrowAt', { time })
  return t('time.dateAt', { date, time })
}

/** Value for <input type="datetime-local"> */
export function toLocalInput(unix: number): string {
  const d = new Date(unix * 1000)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function fromLocalInput(value: string): number | null {
  const t = new Date(value).getTime()
  return Number.isNaN(t) ? null : Math.floor(t / 1000)
}
