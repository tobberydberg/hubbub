import { talk, TalkError, type MailMailbox } from '@renderer/api/talk'
import {
  cancellationOf,
  cancelledInvitation,
  conflictHref,
  includesMe,
  myAnswerIn,
  organizedByMe,
  revives,
  scheduledByClient,
  withMe,
  invitationFileName,
  organizerOf,
  parseMailInvitation,
  pendingChange,
  refusedChange,
  sequenceOf,
  updatedInvitation,
  type MailInvitation
} from '@renderer/lib/invitations'
import { organizerDoubt } from '@renderer/lib/mail-trust'
import { statusVerdict } from '@renderer/lib/replay-status'
import { t } from '@renderer/i18n'
import { dateLocale } from '@renderer/lib/locale'
import { setApp, showToast, useApp } from '@renderer/store/app'
import { useCalendar } from '@renderer/store/calendar'
import { usePrefs } from '@renderer/store/prefs'
import { calendarAddresses, myAddresses, refreshCalendars, showCalendar } from './calendar'
import { desktopNotify, kindLabel } from './desktop-notify'
import { logMailDebug } from './mail-debug'
import { calendarAccess, mayAnswer } from './calendar-access'

// Invitations that arrive by mail (from Microsoft Teams, Outlook, Google, …) in the calendar.
//
// They're read from Nextcloud Mail (which recognises invitations and hands out their calendar part)
// or straight from a mail server over IMAP (see main/imap.ts); either way the mails stay unread.
// Hubbub puts each one into the calendar chosen as default (once: an event with the same UID
// anywhere in the user's calendars is updated instead), takes the organizer's updates and
// cancellations, and leaves meetings that are over alone. The user then answers in the calendar,
// and Nextcloud mails the answer to the organizer.
//
// A mail changes or cancels a meeting already in the calendar by itself only when it provably comes
// from the meeting's organizer: sent from the organizer's address, with the receiving mail server
// vouching for it (see organizerDoubt). Anything else (also every such mail of a server that doesn't
// say) is left for the user, who applies it from the mail's own banner ("Apply to calendar").

const POLL = 5 * 60_000
/** How far back the inbox is looked through */
const LOOK_BACK = 30 * 86_400_000
/** Messages per request, and at most this many requests per inbox and scan */
const PAGE = 100
const PAGES = 10
/** How many handled message ids are remembered per account (from a mail server: every message looked at) */
const REMEMBER = 10_000

export interface MailInvitationState {
  /** Whether this server has Nextcloud Mail with an account */
  available: boolean
  /** Why it isn't available */
  reason?: string
  /** The server couldn't be reached to tell */
  unreachable?: boolean
}

export async function mailInvitationState(accountId: string): Promise<MailInvitationState> {
  try {
    const accounts = await talk(accountId).mailAccounts()
    if (!accounts.length) return { available: false, reason: t('notices:invitations.noAccount') }
    return { available: true }
  } catch (err) {
    const missing = err instanceof TalkError && (err.status === 404 || err.status === 403)
    return {
      available: false,
      ...(missing ? {} : { unreachable: true }),
      reason: missing ? t('notices:invitations.noMail') : t('notices:invitations.unreachable')
    }
  }
}

/** Where this server's invitations come from */
export function sourceOf(accountId: string): 'nextcloud' | 'imap' {
  return usePrefs.getState().mailInvitationSource[accountId] ?? 'nextcloud'
}

export function setMailInvitationSource(accountId: string, source: 'nextcloud' | 'imap'): void {
  const prefs = usePrefs.getState()
  prefs.set({ mailInvitationSource: { ...prefs.mailInvitationSource, [accountId]: source } })
  sourceListeners.forEach((fn) => fn(accountId))
}

const sourceListeners: ((accountId: string) => void)[] = []

/** Calls back when a server's mail account changes (Nextcloud Mail or the mail server) */
export function onMailSourceChanged(fn: (accountId: string) => void): void {
  sourceListeners.push(fn)
}

function noteCheck(accountId: string, result: { error?: string; added?: number; changed?: number }): void {
  const prefs = usePrefs.getState()
  prefs.set({
    mailInvitationCheck: { ...prefs.mailInvitationCheck, [accountId]: { at: Date.now(), ...result } }
  })
}

/** Forgets which mails were handled, so the next check looks at all of the last 30 days again */
export function forgetHandledMail(accountId: string): void {
  const prefs = usePrefs.getState()
  const seen = { ...prefs.mailInvitesSeen }
  delete seen[accountId]
  prefs.set({ mailInvitesSeen: seen })
  logMailDebug(
    accountId,
    'info',
    'Forgot which mails were handled: the next check looks at all of them again'
  )
}

export function setMailInvitations(accountId: string, on: boolean): void {
  const prefs = usePrefs.getState()
  prefs.set({ mailInvitations: { ...prefs.mailInvitations, [accountId]: on } })
  if (on) void scanMail(accountId)
}

/** The calendar invitations go into: the default for new events, else the user's first own one */
function targetCalendar(accountId: string): string | undefined {
  const calendars = useCalendar.getState().accounts[accountId]?.calendars ?? []
  const writable = calendars.filter((c) => c.writable)
  const chosen = usePrefs.getState().defaultCalendars[accountId]
  return (writable.find((c) => c.href === chosen) ?? writable.find((c) => !c.sharedBy) ?? writable[0])?.href
}

/** The stored event with this UID in any of the user's calendars */
export async function findStored(
  accountId: string,
  uid: string
): Promise<{ href: string; etag: string | null } | null> {
  for (const c of useCalendar.getState().accounts[accountId]?.calendars ?? []) {
    const found = await window.hubbub.calendarFindByUid(accountId, c.href, uid).catch(() => null)
    if (found) return found
  }
  return null
}

type Result = 'added' | 'updated' | 'cancelled' | null

/**
 * What happened to an invitation, and why, for the summary and the debug log. The notes of what was left as
 * it is are in the user's language (applied by hand, the mail's banner says them); the others are log text.
 */
interface Outcome {
  result: Result
  note: string
  /** A change left for the user to apply from the mail: Hubbub couldn't confirm who sent it */
  held?: 'update' | 'cancel'
}

/** Why a mail isn't taken as coming from this organizer, or null when it is (or the user said so) */
type Doubt = (organizer: string) => Promise<string | null>

const confirmed: Doubt = () => Promise.resolve(null)

/** A calendar that didn't take a change: the reason in words, with the request for the debug log */
class CalendarRefused extends Error {
  constructor(
    readonly status: number,
    readonly request: string
  ) {
    super(failure(status))
  }
}

const nameOf = (href: string): string =>
  decodeURIComponent(href.replace(/\/+$/, '').split('/').slice(-2).join('/'))

/** Puts one invitation into the calendar; resolves with what happened */
/** You in an invitation: your addresses, and the one to add you with when it doesn't list you */
interface Me {
  email: string
  name: string
  emails: string[]
}

/**
 * The address the mail reached you at when your calendar knows it, else your main address. Not a
 * Nextcloud Mail alias your calendar doesn't know: Nextcloud wouldn't send your answer from it.
 */
function meFor(accountId: string, recipients: string[]): Me | null {
  const emails = calendarAddresses(accountId)
  const a = useApp.getState().accounts[accountId]
  const email = recipients.map((r) => r.toLowerCase()).find((r) => emails.includes(r)) ?? emails[0]
  if (!email) return null
  return { email, name: a?.user?.displayname ?? a?.info.displayName ?? '', emails }
}

async function apply(
  accountId: string,
  inv: MailInvitation,
  recipients: string[],
  doubt: Doubt
): Promise<Outcome> {
  const me = meFor(accountId, recipients)
  if (!me) return { result: null, note: t('notices:invitations.note.noAddress') }
  const stored = await findStored(accountId, inv.uid)
  if (inv.method === 'CANCEL') {
    if (!stored) return { result: null, note: t('notices:invitations.note.cancelledNotThere') }
    const res = await window.hubbub.calendarObject(accountId, { method: 'GET', href: stored.href })
    if (res.status !== 200)
      return {
        result: null,
        note: t('notices:invitations.note.cancelledUnread', { name: nameOf(stored.href), status: res.status })
      }
    const refused = refusedChange(res.body, inv.ics, me.emails)
    if (refused) return { result: null, note: t('notices:invitations.note.cancelIgnored', { why: refused }) }
    if (cancellationOf(res.body).cancelled)
      return { result: null, note: t('notices:invitations.note.alreadyCancelled') }
    const have = sequenceOf(res.body)
    // A cancellation older than the meeting in the calendar was overtaken by a newer invitation
    if (inv.sequence < have) {
      return {
        result: null,
        note: t('notices:invitations.note.cancelOlder', {
          name: nameOf(stored.href),
          cancellation: inv.sequence,
          meeting: have
        })
      }
    }
    const why = await doubt(organizerOf(res.body))
    if (why)
      return {
        result: null,
        held: 'cancel',
        note: `cancellation not applied by itself: ${why}. It can be applied from the mail`
      }
    await save(accountId, stored.href, cancelledInvitation(res.body, inv.sequence), res.etag)
    return { result: 'cancelled', note: `marked cancelled in ${nameOf(stored.href)}` }
  }
  if (stored) return update(accountId, stored.href, inv, me, doubt)
  if (inv.end < Date.now())
    return {
      result: null,
      note: t('notices:invitations.note.over', { when: new Date(inv.end).toLocaleString(dateLocale()) })
    }
  const calendar = targetCalendar(accountId)
  if (!calendar) return { result: null, note: t('notices:invitations.note.noCalendar') }
  const folder = calendar.replace(/\/?$/, '/')
  const href = `${folder}${invitationFileName(inv.uid)}`
  // Forwarded to you, or sent to an address your calendar doesn't know: you're added, unanswered
  const ics = withMe(inv.ics, me, me.emails)
  const added = ics !== inv.ics ? `; you were added to the invitees as ${me.email}` : ''
  const { status, body } = await saveQuietlyAnswer(accountId, href, ics, null)
  if (status === 409 || status === 400) {
    // The calendar already keeps this meeting, under a name the search didn't find: updated there
    const kept = conflictHref(body, folder)
    if (kept && kept !== href) return update(accountId, kept, inv, me, doubt)
  }
  if (status === 412) {
    // The name is taken: by this meeting (kept where the search didn't find it), or by something else
    const there = await window.hubbub.calendarObject(accountId, { method: 'GET', href })
    if (there.status === 200 && uidOf(there.body) === inv.uid) return update(accountId, href, inv, me, doubt)
    const other = `${folder}hubbub-${crypto.randomUUID()}.ics`
    await save(accountId, other, ics, null)
    return {
      result: 'added',
      note: `added to ${nameOf(other)} (its own name was taken by another event)${added}`
    }
  }
  if (status < 200 || status >= 300) throw new CalendarRefused(status, `PUT ${nameOf(href)} (new)`)
  return { result: 'added', note: `added to ${nameOf(href)}${added}` }
}

/** The organizer's newer version of a stored event, keeping the user's answer */
async function update(
  accountId: string,
  href: string,
  inv: MailInvitation,
  me: Me,
  doubt: Doubt
): Promise<Outcome> {
  const res = await window.hubbub.calendarObject(accountId, { method: 'GET', href })
  if (res.status !== 200)
    return {
      result: null,
      note: t('notices:invitations.note.unread', { name: nameOf(href), status: res.status })
    }
  const refused = refusedChange(res.body, inv.ics, me.emails)
  if (refused)
    return {
      result: null,
      note: t('notices:invitations.note.updateIgnored', { name: nameOf(href), why: refused })
    }
  const have = sequenceOf(res.body)
  const revive = revives(res.body, inv.sequence)
  const newer = inv.sequence > have || revive
  const missing = !includesMe(res.body, me.emails)
  if (!newer && !missing) {
    return {
      result: null,
      note: t(
        cancellationOf(res.body).cancelled
          ? 'notices:invitations.note.upToDateCancelled'
          : 'notices:invitations.note.upToDate',
        { name: nameOf(href), version: have, mail: inv.sequence }
      )
    }
  }
  const why = await doubt(organizerOf(res.body))
  if (why) {
    if (!newer)
      return { result: null, note: `already in ${nameOf(href)} (version ${have}); left as it is: ${why}` }
    return {
      result: null,
      held: 'update',
      note: `in ${nameOf(href)}; update (version ${have} → ${inv.sequence}) not applied by itself: ${why}. It can be applied from the mail`
    }
  }
  const merged = newer ? updatedInvitation(res.body, inv.ics, me.emails) : res.body
  // Forwarded to you: you stay among the invitees with your answer
  const next = withMe(merged, me, me.emails, myAnswerIn(res.body, me.emails))
  await save(accountId, href, next, res.etag)
  const added =
    missing || !includesMe(merged, me.emails) ? `; you were added to the invitees as ${me.email}` : ''
  return {
    result: newer ? 'updated' : null,
    note: revive
      ? `brought back in ${nameOf(href)}: it was marked cancelled, this invitation is as new or newer (version ${inv.sequence})${added}`
      : newer
        ? `updated in ${nameOf(href)} (version ${have} → ${inv.sequence})${added}`
        : `in ${nameOf(href)}, up to date${added}`
  }
}

/**
 * What a mail's invitation part would change in a meeting the calendar has, when it hasn't been applied:
 * for the mail's banner, which offers to apply it. Null when there's nothing to apply.
 */
export async function mailChangePending(
  accountId: string,
  ics: string,
  method: string
): Promise<{ change: 'update' | 'cancel'; organizer: string } | null> {
  const inv = parseMailInvitation(ics, method)
  if (!inv) return null
  if (!useCalendar.getState().accounts[accountId]?.calendars) await refreshCalendars(accountId)
  const stored = await findStored(accountId, inv.uid)
  if (!stored) return null
  const res = await window.hubbub.calendarObject(accountId, { method: 'GET', href: stored.href })
  if (res.status !== 200) return null
  const change = pendingChange(res.body, inv, calendarAddresses(accountId))
  return change ? { change, organizer: organizerOf(res.body) } : null
}

/**
 * Applies a mail's update or cancellation to the calendar because the user said so ("Apply to
 * calendar"); what happened, in words. It still has to name the meeting's own organizer, and never
 * changes a meeting the user organizes.
 */
export async function applyMailChange(
  accountId: string,
  ics: string,
  method: string,
  recipients: string[]
): Promise<{ done: boolean; text: string }> {
  const inv = parseMailInvitation(ics, method)
  if (!inv) return { done: false, text: t('notices:invitations.notApplicable') }
  try {
    const { result, note } = await apply(accountId, inv, recipients, confirmed)
    logMailDebug(accountId, 'info', `“${inv.title}” applied from its mail by hand: ${note}`)
    if (result) void refreshCalendars(accountId, true)
    return result
      ? {
          done: true,
          text: t(
            result === 'cancelled' ? 'notices:invitations.markedCancelled' : 'notices:invitations.upToDate'
          )
        }
      : { done: false, text: t('notices:invitations.nothingChanged', { note }) }
  } catch (err) {
    return { done: false, text: err instanceof Error ? err.message : String(err) }
  }
}

/** Who a mail is from, and what the receiving server says of that, to tell whether it's the organizer's */
interface SenderProof {
  from: string[]
  sender?: string
  auth: string[]
}

/** Why the calendar didn't take an event, in words */
function failure(status: number): string {
  if (status === 403) return t('notices:invitations.failure.forbidden')
  if (status === 412) return t('notices:invitations.failure.changed')
  if (status === 507) return t('notices:invitations.failure.full')
  if (status === 400 || status === 409) return t('notices:invitations.failure.refused', { status })
  return `HTTP ${status}`
}

/**
 * Saves an invitation from mail without Nextcloud answering the organizer on the user's behalf.
 * Saved as it is, Nextcloud sees the user's "needs action" as an answer and mails it to the organizer
 * (Outlook shows it as accepted). So it's saved with the organizer marked as scheduling the meeting
 * (SCHEDULE-AGENT=CLIENT), which makes Nextcloud send nothing, and then once more without the mark:
 * the answer hasn't changed then, so again nothing is sent, and later answers reach the organizer.
 * Resolves with the status of the first save.
 */
export async function saveQuietly(
  accountId: string,
  href: string,
  ics: string,
  etag: string | null
): Promise<number> {
  return (await saveQuietlyAnswer(accountId, href, ics, etag)).status
}

/** saveQuietly, with what the calendar answered the first save */
async function saveQuietlyAnswer(
  accountId: string,
  href: string,
  ics: string,
  etag: string | null
): Promise<{ status: number; body: string }> {
  const mine = organizedByMe(ics, myAddresses(accountId))
  // The invitees are marked only in a meeting you organize (see scheduledByClient)
  const res = await window.hubbub.calendarObject(accountId, {
    method: 'PUT',
    href,
    body: scheduledByClient(ics, true, mine),
    etag
  })
  if (res.status < 200 || res.status >= 300) return res
  // A meeting you organize keeps the mark: taking it off would make Nextcloud invite everyone.
  // Editing it in Hubbub takes it off, and then the invitees get your change as they should.
  if (mine) return res
  const now = await window.hubbub.calendarObject(accountId, { method: 'GET', href })
  if (now.status === 200) {
    // Left marked if this fails: answering in Hubbub takes the mark off
    await window.hubbub.calendarObject(accountId, {
      method: 'PUT',
      href,
      body: scheduledByClient(now.body, false),
      etag: now.etag
    })
  }
  return res
}

async function save(accountId: string, href: string, ics: string, etag: string | null): Promise<void> {
  const status = await saveQuietly(accountId, href, ics, etag)
  if (status < 200 || status >= 300) {
    throw new CalendarRefused(status, `PUT ${nameOf(href)} ${etag ? `If-Match ${etag}` : '(new)'}`)
  }
}

const uidOf = (ics: string): string | undefined =>
  /^UID:(.*(?:\r?\n[ \t].*)*)/m
    .exec(ics)?.[1]
    .replace(/\r?\n[ \t]/g, '')
    .trim()

/**
 * Whether Mail says it hasn't copied a mailbox from the mail server yet: 412 in older versions; 428 when
 * syncing and 400 (MailboxNotCachedException) when listing in newer ones
 */
const notCopied = (status: number): boolean => status === 412 || status === 428 || status === 400

/**
 * A page of a mailbox's messages. When Mail hasn't copied the mailbox yet, it is asked to, and asked
 * again once.
 */
async function mailMessages(
  accountId: string,
  mailboxId: number,
  opts: { limit: number; since: number; cursor?: number }
): ReturnType<ReturnType<typeof talk>['mailMessages']> {
  const api = talk(accountId)
  try {
    return await api.mailMessages(mailboxId, opts)
  } catch (err) {
    if (!(err instanceof TalkError && notCopied(err.status))) throw err
    await api.mailSync(mailboxId, true)
    try {
      return await api.mailMessages(mailboxId, opts)
    } catch (again) {
      if (again instanceof TalkError && notCopied(again.status)) {
        throw new Error(t('notices:invitations.stillCopying'))
      }
      throw again
    }
  }
}

/** Whether a Mail folder can hold messages (not one that only holds other folders) */
export const holdsMessages = (m: MailMailbox): boolean =>
  !(m.attributes ?? []).some((a) => /^\\?(noselect|nonexistent)$/i.test(a))

/** The Mail folders looked through for invitations: the chosen ones, or the inbox */
export function chosenMailboxes(
  accountId: string,
  mailAccountId: number,
  mailboxes: MailMailbox[]
): MailMailbox[] {
  const chosen = usePrefs.getState().mailInvitationMailboxes[accountId]?.[mailAccountId]
  const inbox = mailboxes.filter((m) => m.specialRole === 'inbox')
  if (!chosen?.length) return inbox
  const picked = mailboxes.filter((m) => chosen.includes(m.name) && holdsMessages(m))
  return picked.length ? picked : inbox
}

export function setChosenMailboxes(accountId: string, mailAccountId: number, names: string[]): void {
  const prefs = usePrefs.getState()
  const mine = { ...prefs.mailInvitationMailboxes[accountId], [mailAccountId]: names }
  prefs.set({ mailInvitationMailboxes: { ...prefs.mailInvitationMailboxes, [accountId]: mine } })
}

/** The newest messages of the chosen Nextcloud Mail folders (the inboxes, unless more are chosen) */
async function scanNextcloudMail(
  accountId: string,
  done: Set<number | string>,
  handled: (number | string)[],
  take: (
    parts: { method: string; contents: string }[],
    mail: string,
    recipients: string[],
    sender: () => Promise<SenderProof | null>
  ) => Promise<boolean>
): Promise<void> {
  const api = talk(accountId)
  const since = Math.floor((Date.now() - LOOK_BACK) / 1000)
  for (const account of await api.mailAccounts()) {
    const { mailboxes } = await api.mailMailboxes(account.id)
    const fresh: {
      databaseId: number
      subject?: string
      dateInt?: number
      to?: { email?: string }[]
      cc?: { email?: string }[]
      from?: { email?: string }[]
      folder: string
    }[] = []
    for (const mailbox of chosenMailboxes(accountId, account.id, mailboxes)) {
      const folder = mailbox.name.toUpperCase() === 'INBOX' ? 'Inbox' : mailbox.name
      // Mail lists what it has copied from the mail server, which without its web page open may be
      // hours old: fetch what is new first
      await api.mailSync(mailbox.databaseId, false, POLL - 60_000)
      let cursor: number | undefined
      let listed = 0
      let invitations = 0
      let unseen = 0
      for (let page = 0; page < PAGES; page++) {
        const messages = await mailMessages(accountId, mailbox.databaseId, { limit: PAGE, since, cursor })
        listed += messages.length
        for (const msg of messages) {
          if (msg.imipMessage) invitations++
          if (msg.imipMessage && !done.has(msg.databaseId)) {
            unseen++
            fresh.push({ ...msg, folder })
          }
        }
        cursor = messages[messages.length - 1]?.dateInt
        if (messages.length < PAGE || cursor === undefined) break
      }
      logMailDebug(
        accountId,
        'info',
        `Nextcloud Mail ${account.emailAddress}, ${folder}: ${listed} messages from the last ${LOOK_BACK / 86_400_000} days, ${invitations} with invitations, ${unseen} not handled before`
      )
    }
    // Oldest first, so that a later update or cancellation has the last word
    fresh.sort((a, b) => (a.dateInt ?? 0) - (b.dateInt ?? 0) || a.databaseId - b.databaseId)
    for (const msg of fresh) {
      const { scheduling = [] } = await api.mailScheduling(msg.databaseId)
      const mail = `mail “${msg.subject ?? '(no subject)'}” in ${msg.folder} (Nextcloud Mail #${msg.databaseId})`
      const to = [...(msg.to ?? []), ...(msg.cc ?? [])].map((r) => r.email ?? '').filter(Boolean)
      // Read only when the mail would change a meeting: its headers say who sent it (nothing is marked read)
      const sender = async (): Promise<SenderProof | null> => {
        const body = await window.hubbub.mail
          .body(accountId, { kind: 'nextcloud', id: msg.databaseId }, { remote: false })
          .catch(() => null)
        if (!body) return null
        return {
          from: (msg.from ?? []).map((f) => f.email ?? '').filter(Boolean),
          ...(body.headers.sender ? { sender: body.headers.sender } : {}),
          auth: body.headers.authenticationResults
        }
      }
      if (await take(scheduling, mail, to, sender)) handled.push(msg.databaseId)
    }
  }
}

const scanning = new Map<string, Promise<void>>()

/** Looks for invitations now; a check already running is waited for instead of starting another */
export function scanMail(accountId: string): Promise<void> {
  // Adding invitations to the calendar is answering's business; view-only leaves the calendar alone
  if (!mayAnswer(calendarAccess(accountId))) return Promise.resolve()
  const running = scanning.get(accountId)
  if (running) return running
  const scan = runScan(accountId).finally(() => scanning.delete(accountId))
  scanning.set(accountId, scan)
  return scan
}

async function runScan(accountId: string): Promise<void> {
  const log = (level: 'info' | 'error', text: string): void => logMailDebug(accountId, level, text)
  const added: string[] = []
  const held: string[] = []
  let updated = 0
  let changed = false
  try {
    // Finding events that are already there needs the calendar list
    if (!useCalendar.getState().accounts[accountId]?.calendars) await refreshCalendars(accountId)
    const calendars = useCalendar.getState().accounts[accountId]?.calendars
    if (!calendars) {
      log('error', 'Check skipped: the calendars couldn’t be loaded')
      return
    }
    const target = calendars.find((c) => c.href === targetCalendar(accountId))
    log(
      'info',
      `Check started (${sourceOf(accountId) === 'imap' ? 'mail server' : 'Nextcloud Mail'}); new invitations go to ${target ? `“${target.name}”` : 'no calendar'}, ${calendars.length} calendars searched for existing ones`
    )
    const done = new Set<number | string>(usePrefs.getState().mailInvitesSeen[accountId] ?? [])
    const handled: (number | string)[] = []
    const failed: string[] = []
    /** Handles a message's invitations; false when one failed (the message is tried again next time) */
    const take = async (
      parts: { method: string; contents: string }[],
      mail: string,
      recipients: string[],
      sender: () => Promise<SenderProof | null>
    ): Promise<boolean> => {
      let ok = true
      let proof: Promise<SenderProof | null> | undefined
      const doubt: Doubt = async (organizer) => {
        const p = await (proof ??= sender())
        if (!p) return 'the mail couldn’t be read to see who sent it'
        return organizerDoubt(organizer, p, p.auth)
      }
      if (!parts.length) log('info', `${mail}: no calendar part`)
      for (const part of parts) {
        const inv = parseMailInvitation(part.contents, part.method)
        if (!inv) {
          log('info', `${mail}: ${part.method || 'no method'}, not an invitation Hubbub handles`)
          continue
        }
        const what = `“${inv.title}” (${inv.method}, version ${inv.sequence}, ${inv.start ? new Date(inv.start).toLocaleString() : 'no start'}${inv.organizer ? `, from ${inv.organizer}` : ''}, UID ${inv.uid.slice(0, 24)}${inv.uid.length > 24 ? '…' : ''}) in ${mail}`
        try {
          const { result, note, held: left } = await apply(accountId, inv, recipients, doubt)
          if (left) held.push(inv.title)
          if (result) changed = true
          if (result === 'updated' || result === 'cancelled') updated++
          if (result === 'added') added.push(inv.title)
          log('info', `${what}: ${note}`)
        } catch (err) {
          // An answer that will be the same next time (not valid, not allowed, a conflict) isn't asked
          // for again every few minutes: the message counts as done, and the mail can still apply it.
          // Anything that passes (no connection, a busy server, changed elsewhere meanwhile) is tried again.
          const final =
            err instanceof CalendarRefused && err.status !== 412 && statusVerdict(err.status) === 'drop'
          if (!final) ok = false
          const reason = err instanceof Error ? err.message : String(err)
          failed.push(`“${inv.title}”: ${reason}`)
          log(
            'error',
            `${what}: ${reason}${err instanceof CalendarRefused ? ` [${err.request} → HTTP ${err.status}]` : ''}; ${final ? 'not tried again: it can be applied from the mail' : 'tried again next time'}`
          )
        }
      }
      return ok
    }
    if (sourceOf(accountId) === 'imap') {
      // Straight from the mail server: messages already looked at are left out there
      const skip = [...done].filter((d): d is string => typeof d === 'string' && d.startsWith('imap:'))
      const messages = await window.hubbub.imap.invitations(accountId, {
        sinceDays: LOOK_BACK / 86_400_000,
        skip: skip.map((d) => d.slice(5))
      })
      const withParts = messages.filter((m) => m.parts.length)
      log(
        'info',
        `Mail server: ${messages.length} messages from the last ${LOOK_BACK / 86_400_000} days not looked at before, ${withParts.length} with calendar parts`
      )
      for (const m of messages) {
        const mail = `mail “${m.subject ?? '(no subject)'}”${m.date ? ` of ${new Date(m.date).toLocaleString()}` : ''} in ${m.folder}`
        if (!m.parts.length) {
          handled.push(`imap:${m.id}`)
          continue
        }
        if (
          await take(
            m.parts.map((p) => ({ method: p.method, contents: p.ics })),
            mail,
            m.to ?? [],
            () =>
              Promise.resolve({
                from: m.from ?? [],
                ...(m.sender ? { sender: m.sender } : {}),
                auth: m.auth ?? []
              })
          )
        )
          handled.push(`imap:${m.id}`)
      }
    } else {
      await scanNextcloudMail(accountId, done, handled, take)
    }
    if (handled.length) {
      const prefs = usePrefs.getState()
      const all = [...(prefs.mailInvitesSeen[accountId] ?? []), ...handled].slice(-REMEMBER)
      prefs.set({ mailInvitesSeen: { ...prefs.mailInvitesSeen, [accountId]: all } })
    }
    log(
      failed.length ? 'error' : 'info',
      `Check done: ${added.length} added, ${updated} updated, ${held.length} left to apply from their mail, ${failed.length} failed, ${handled.length} messages done`
    )
    noteCheck(accountId, {
      added: added.length,
      changed: updated,
      error: failed.length
        ? t('notices:invitations.notAdded', { count: failed.length, first: failed[0] })
        : undefined
    })
  } catch (err) {
    // Mail unreachable for now: the next scan tries again, nothing was marked as handled
    console.warn('Invitations from mail:', err)
    log('error', `Check failed: ${err instanceof Error ? err.message : String(err)}`)
    noteCheck(accountId, {
      error:
        err instanceof Error
          ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
          : String(err)
    })
  }
  if (added.length) {
    showToast(
      added.length === 1
        ? t('notices:invitations.added', { name: added[0] })
        : t('notices:invitations.addedMany', { count: added.length })
    )
    void tellAdded(accountId, added)
  }
  if (held.length) {
    // Said once per mail: it's handled now, and its banner offers to apply it
    showToast(
      held.length === 1
        ? t('notices:invitations.heldOne', { name: held[0] })
        : t('notices:invitations.heldMany', { count: held.length })
    )
  }
  if (changed) void refreshCalendars(accountId, true)
}

/** New invitations put into the calendar, as a notification (Settings → Notifications → Invitations) */
async function tellAdded(accountId: string, added: string[]): Promise<void> {
  const prefs = usePrefs.getState()
  if (!prefs.notificationsEnabled || !prefs.notifyInvitations) return
  // Focus time holds them back: they wait in the calendar (focus.ts, loaded here when needed: it leads
  // back to this module through Mail)
  const { useFocus } = await import('./focus')
  if (useFocus.getState().reason) return
  const one = added.length === 1
  void desktopNotify(
    {
      title: one ? added[0] : t('notices:notify.invitationsMany', { count: added.length }),
      kind: kindLabel('invitation'),
      body: one
        ? t('notices:notify.invitationsAdded')
        : added.length > 3
          ? t('notices:notify.andMore', { names: added.slice(0, 3).join(', '), count: added.length - 3 })
          : added.join(', '),
      silent: !prefs.notifySound,
      tag: `invitations-${accountId}`
    },
    () => {
      void window.hubbub.app.focusWindow()
      setApp((s) => void (s.activeAccountId = accountId))
      showCalendar(accountId, true)
    }
  )
}

let timer: ReturnType<typeof setInterval> | null = null

export function startMailInvitationSync(): void {
  if (timer) return
  const tick = (): void => {
    const s = useApp.getState()
    for (const [id, on] of Object.entries(usePrefs.getState().mailInvitations)) {
      if (on && s.accounts[id]?.status === 'online') void scanMail(id)
    }
  }
  timer = setInterval(tick, POLL)
  setTimeout(tick, 15_000)
}
