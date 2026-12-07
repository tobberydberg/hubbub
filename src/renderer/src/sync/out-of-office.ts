import { t } from '@renderer/i18n'
import { talk, type OutOfOffice } from '@renderer/api/talk'
import { newRuleId, type MailRule } from '@renderer/lib/sieve-rules'
import { showToast, useApp } from '@renderer/store/app'
import { useCalendar } from '@renderer/store/calendar'
import { usePrefs, type OooPlan } from '@renderer/store/prefs'
import { absentToday, clearOwnAbsence, loadOwnAbsence, saveOwnAbsence } from './absence'
import { refreshCalendars } from './calendar'
import { featureOn, hasMail } from './features'
import { sourceOf } from './mail-invitations'
import { mailRules, saveMailRules } from './mail-rules'
import { refreshOwnStatus } from './status'

// Out of office in one step: your absence in Nextcloud (shown to people who write to you), a mail
// auto-reply for the days you're away, Do not disturb with your short message, and the days blocked in
// your calendar. Where Nextcloud does a part itself it is left to Nextcloud, so nothing is done twice or
// fought over:
//
// - Nextcloud 28+ adds an all-day event to your default calendar and (with its background jobs) sets you
//   to Do not disturb with the short message for the days, and undoes both when the absence is cleared.
//   Hubbub only sets the status at once when the absence has already started.
// - Nextcloud Mail can follow the absence with its own auto-reply ("follows system"): Hubbub switches
//   that on, and back off at the end when it was off before. For a mail server set up in Hubbub, a mail
//   rule replies, limited to the days (Sieve's currentdate).
//
// What Hubbub did is remembered (Settings → prefs), so "End now" undoes exactly that.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

const pad = (n: number): string => String(n).padStart(2, '0')
export const isoDay = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** The end of a day (yyyy-mm-dd), local time, in unix seconds */
const endOf = (day: string): number => Math.floor(new Date(`${day}T23:59:59`).getTime() / 1000)

export const oooPlanOf = (accountId: string): OooPlan | undefined => usePrefs.getState().oooPlans[accountId]

function setPlan(accountId: string, plan: OooPlan | null): void {
  const prefs = usePrefs.getState()
  const next = { ...prefs.oooPlans }
  if (plan) next[accountId] = plan
  else delete next[accountId]
  prefs.set({ oooPlans: next })
}

export interface OooParts {
  /** Reply to mail automatically */
  mail: boolean
  /** Do not disturb with the short message */
  status: boolean
  /** The days blocked in the calendar */
  calendar: boolean
}

/** Where a mail auto-reply would go: Nextcloud Mail (follows the absence), a mail server rule, or none */
export async function mailReplyWay(accountId: string): Promise<'nextcloud' | 'sieve' | null> {
  if (!featureOn('mail') || !(await hasMail(accountId).catch(() => false))) return null
  return sourceOf(accountId) === 'nextcloud' ? 'nextcloud' : 'sieve'
}

// Nextcloud Mail's own auto-reply

interface NcAccount {
  id: number
  emailAddress: string
  sieveEnabled?: boolean
  outOfOfficeFollowsSystem?: boolean
}

const MAIL = '/index.php/apps/mail/api'

async function nc<T>(
  accountId: string,
  method: 'GET' | 'POST',
  path: string,
  body?: Record<string, unknown>
): Promise<T> {
  const res = await window.hubbub.ocs<T>({
    accountId,
    method,
    path: `${MAIL}${path}`,
    ...(body ? { body } : {})
  })
  if (!res.ok) {
    const data = res.data as { message?: string } | null
    throw new Error(data?.message || res.error || `HTTP ${res.status}`)
  }
  return res.data as T
}

/** Lets Nextcloud Mail reply from the absence, for each account with a filter server; what it did */
async function followSystem(
  accountId: string,
  absence: OutOfOffice | null,
  message: { subject: string; text: string; firstDay: string; lastDay: string }
): Promise<{ id: number; followedBefore: boolean }[]> {
  const accounts = (await nc<NcAccount[]>(accountId, 'GET', '/accounts')).filter((a) => a.sieveEnabled)
  if (!accounts.length) throw new Error(t('notices:outOfOffice.noSieve'))
  const done: { id: number; followedBefore: boolean }[] = []
  for (const a of accounts) {
    if (absence) await nc(accountId, 'POST', `/out-of-office/${a.id}/follow-system`)
    else
      // A server without out-of-office: the reply is set with its own days
      await nc(accountId, 'POST', `/out-of-office/${a.id}`, {
        enabled: true,
        start: new Date(`${message.firstDay}T00:00:00`).toISOString(),
        end: new Date(`${message.lastDay}T23:59:59`).toISOString(),
        subject: message.subject,
        message: message.text
      })
    done.push({ id: a.id, followedBefore: !!a.outOfOfficeFollowsSystem })
  }
  return done
}

/** Undoes followSystem: the reply off, and following the absence as it was before */
async function unfollowSystem(
  accountId: string,
  accounts: { id: number; followedBefore: boolean }[]
): Promise<void> {
  for (const a of accounts) {
    // One that followed before keeps following: clearing the absence turns its reply off
    if (a.followedBefore) continue
    await nc(accountId, 'POST', `/out-of-office/${a.id}`, {
      enabled: false,
      start: null,
      end: null,
      subject: 'Re: ${subject}',
      message: ''
    })
  }
}

// A mail server's rule

const RULE_NAME = 'Out of office (Hubbub)'

async function setSieveRule(
  accountId: string,
  previous: string | undefined,
  m: { subject: string; text: string; firstDay: string; lastDay: string }
): Promise<string> {
  const rules = (await mailRules(accountId)).filter((r) => r.id !== previous)
  const rule: MailRule = {
    id: newRuleId(),
    name: RULE_NAME,
    enabled: true,
    match: 'all',
    conditions: [
      { field: 'date', op: 'over', values: [m.firstDay] },
      { field: 'date', op: 'under', values: [m.lastDay] }
    ],
    actions: [{ type: 'reply', subject: m.subject, text: m.text, days: 1 }],
    stop: false
  }
  // Runs first, so other rules (moving mail away) don't keep it from replying
  if (!(await saveMailRules(accountId, [rule, ...rules])))
    throw new Error(t('notices:outOfOffice.ruleNotSaved'))
  return rule.id
}

async function removeSieveRule(accountId: string, id: string): Promise<void> {
  const rules = await mailRules(accountId)
  if (!rules.some((r) => r.id === id)) return
  if (
    !(await saveMailRules(
      accountId,
      rules.filter((r) => r.id !== id)
    ))
  )
    throw new Error(t('notices:outOfOffice.ruleNotRemoved'))
}

// The status, when the absence has started

async function setAwayStatus(accountId: string, message: string, lastDay: string): Promise<void> {
  const api = talk(accountId)
  await api.setUserStatus('dnd')
  await api.setCustomMessage(message, '🌴', endOf(lastDay))
  await refreshOwnStatus(accountId)
}

/** Takes the status back, unless it was changed since */
async function clearAwayStatus(accountId: string, message: string): Promise<void> {
  await refreshOwnStatus(accountId)
  const now = useApp.getState().accounts[accountId]?.ownStatus
  const api = talk(accountId)
  if (now?.message === message) await api.clearStatusMessage()
  if (now?.status === 'dnd') await api.setUserStatus('online')
  await refreshOwnStatus(accountId)
}

// The calendar, for servers without out-of-office (newer ones add the event themselves)

async function blockCalendar(
  accountId: string,
  title: string,
  firstDay: string,
  lastDay: string
): Promise<string> {
  await refreshCalendars(accountId)
  const calendars = useCalendar.getState().accounts[accountId]?.calendars ?? []
  const chosen = usePrefs.getState().defaultCalendars[accountId]
  const writable = calendars.filter((c) => c.writable && !c.subscription)
  const target = writable.find((c) => c.href === chosen) ?? writable.find((c) => !c.sharedBy) ?? writable[0]
  if (!target) throw new Error(t('notices:outOfOffice.noCalendar'))
  const uid = `hubbub-ooo-${crypto.randomUUID()}`
  const day = (d: string): string => d.replace(/-/g, '')
  const after = new Date(`${lastDay}T12:00:00`)
  after.setDate(after.getDate() + 1)
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Hubbub//Out of office//EN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')}`,
    `DTSTART;VALUE=DATE:${day(firstDay)}`,
    `DTEND;VALUE=DATE:${day(isoDay(after))}`,
    `SUMMARY:${title.replace(/[\r\n,;\\]/g, ' ')}`,
    'TRANSP:OPAQUE',
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR',
    ''
  ].join('\r\n')
  const href = `${target.href.replace(/\/?$/, '/')}${uid}.ics`
  const res = await window.hubbub.calendarObject(accountId, { method: 'PUT', href, body: ics, etag: null })
  if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`)
  return href
}

// Saving and ending

export interface OooForm {
  firstDay: string
  lastDay: string
  status: string
  message: string
  replacement: { id: string; name: string } | null
  parts: OooParts
}

/**
 * Sets everything chosen; parts that fail are said, and the others still set. Whether the absence itself
 * (or, on servers without it, the rest) was set.
 */
export async function saveOutOfOffice(accountId: string, form: OooForm): Promise<boolean> {
  const a = useApp.getState().accounts[accountId]
  if (!a) return false
  const supported = a.absenceSupported !== false
  const before = oooPlanOf(accountId)
  const plan: OooPlan = {
    firstDay: form.firstDay,
    lastDay: form.lastDay,
    message: form.status,
    parts: form.parts
  }
  const failed: string[] = []

  if (supported) {
    const ok = await saveOwnAbsence(accountId, {
      firstDay: form.firstDay,
      lastDay: form.lastDay,
      status: form.status,
      message: form.message,
      replacementUserId: form.replacement?.id ?? null,
      replacementUserDisplayName: form.replacement?.name ?? null
    })
    if (!ok) return false
  }
  const absence = supported ? (useApp.getState().accounts[accountId]?.ownAbsence ?? null) : null
  const reply = {
    subject: form.status || 'Out of office',
    text: form.message,
    firstDay: form.firstDay,
    lastDay: form.lastDay
  }

  // Mail
  const way = await mailReplyWay(accountId)
  try {
    if (form.parts.mail && way === 'nextcloud') {
      const done = await followSystem(accountId, absence, reply)
      // Keep what was there before the first time
      plan.ncMail = before?.ncMail ?? done
    } else if (form.parts.mail && way === 'sieve') {
      plan.sieveRule = await setSieveRule(accountId, before?.sieveRule, reply)
    }
    if (!form.parts.mail || way !== 'nextcloud') {
      if (before?.ncMail) await unfollowSystem(accountId, before.ncMail)
    }
    if ((!form.parts.mail || way !== 'sieve') && before?.sieveRule)
      await removeSieveRule(accountId, before.sieveRule)
  } catch (err) {
    failed.push(t('notices:outOfOffice.partMail', { error: errorText(err) }))
  }

  // Status: Nextcloud sets it when the absence starts; Hubbub at once when it already has
  try {
    const started = absentToday({ firstDay: form.firstDay, lastDay: form.lastDay } as OutOfOffice)
    if (form.parts.status && started) {
      await setAwayStatus(accountId, form.status || 'Out of office', form.lastDay)
      plan.statusSet = true
    } else if (before?.statusSet) {
      await clearAwayStatus(accountId, before.message)
    }
    if (form.parts.status && !started && !supported) plan.statusPending = true
  } catch (err) {
    failed.push(t('notices:outOfOffice.partStatus', { error: errorText(err) }))
  }

  // Calendar: newer servers add the event themselves with the absence
  try {
    if (!supported && form.parts.calendar) {
      if (before?.eventHref)
        await window.hubbub
          .calendarObject(accountId, { method: 'DELETE', href: before.eventHref, body: '', etag: null })
          .catch(() => undefined)
      plan.eventHref = await blockCalendar(
        accountId,
        form.status || 'Out of office',
        form.firstDay,
        form.lastDay
      )
    } else if (before?.eventHref) {
      await window.hubbub.calendarObject(accountId, {
        method: 'DELETE',
        href: before.eventHref,
        body: '',
        etag: null
      })
    }
  } catch (err) {
    failed.push(t('notices:outOfOffice.partCalendar', { error: errorText(err) }))
  }

  setPlan(accountId, plan)
  if (failed.length)
    showToast(
      t('notices:outOfOffice.setButNot', { parts: failed.join(t('notices:outOfOffice.and')) }),
      'error'
    )
  else showToast(t('notices:absence.set'))
  return true
}

/** Ends it now: the absence cleared, and what Hubbub set taken back */
export async function endOutOfOffice(accountId: string): Promise<boolean> {
  const a = useApp.getState().accounts[accountId]
  if (!a) return false
  const plan = oooPlanOf(accountId)
  if (a.absenceSupported !== false && a.ownAbsence) {
    if (!(await clearOwnAbsence(accountId))) return false
  }
  if (plan) await undoPlan(accountId, plan)
  setPlan(accountId, null)
  return true
}

async function undoPlan(accountId: string, plan: OooPlan): Promise<void> {
  const failed: string[] = []
  if (plan.ncMail) await unfollowSystem(accountId, plan.ncMail).catch((err) => failed.push(errorText(err)))
  if (plan.sieveRule)
    await removeSieveRule(accountId, plan.sieveRule).catch((err) => failed.push(errorText(err)))
  if (plan.statusSet)
    await clearAwayStatus(accountId, plan.message).catch((err) => failed.push(errorText(err)))
  if (plan.eventHref)
    await window.hubbub
      .calendarObject(accountId, { method: 'DELETE', href: plan.eventHref, body: '', etag: null })
      .catch((err) => failed.push(errorText(err)))
  if (failed.length) showToast(t('notices:outOfOffice.notUndone', { error: failed[0] }), 'error')
}

/**
 * While Hubbub runs: sets the status on the first day where the server doesn't, and tidies up after the
 * last day (the status taken back, a mail server's rule removed)
 */
export function startOutOfOfficeWatch(): void {
  const check = async (): Promise<void> => {
    const today = isoDay(new Date())
    for (const [accountId, plan] of Object.entries(usePrefs.getState().oooPlans)) {
      const a = useApp.getState().accounts[accountId]
      if (a?.status !== 'online') continue
      if (plan.lastDay < today) {
        await undoPlan(accountId, { ...plan, ncMail: undefined, eventHref: undefined })
        setPlan(accountId, null)
        void loadOwnAbsence(accountId)
      } else if (plan.statusPending && plan.firstDay <= today) {
        await setAwayStatus(accountId, plan.message || 'Out of office', plan.lastDay).catch(() => undefined)
        setPlan(accountId, { ...plan, statusPending: false, statusSet: true })
      }
    }
  }
  setTimeout(() => void check(), 20_000)
  setInterval(() => void check(), 30 * 60_000)
}
