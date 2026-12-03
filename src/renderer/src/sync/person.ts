import type { MailSummary } from '@shared/mail'
import { RoomType, type ChatMessage } from '@shared/talk-types'
import { nextcloud } from '@renderer/api/nextcloud'
import { talk } from '@renderer/api/talk'
import { callsFrom, type CallEntry } from '@renderer/lib/call-log'
import type { CalendarEvent } from '@renderer/lib/caldav'
import { parseQuery } from '@renderer/lib/mail-query'
import { mailKey } from '@renderer/lib/mail-threads'
import { meetingsWith, sharedBetween, type SharedBetween } from '@renderer/lib/person'
import { useApp } from '@renderer/store/app'
import { useCalendar } from '@renderer/store/calendar'
import { useCallLog } from './call-log'
import { calendarOn } from './calendar-access'
import { fetchEvents, refreshCalendars } from './calendar'
import { loadContacts } from './contacts'
import { loadDirectory } from './people'
import { featureOn, hasMail } from './features'
import { backendOf, listRows, openConversation, openPlace, searchMail, showMail } from './mail'
import { loadPersonCard } from './status'

// The person view: what you have to do with someone, each part read only when the view opens and only
// a little of it (the latest few): mail with them, your direct messages and calls, files shared between
// you, and meetings together. Someone outside the server has only an address: mail, meetings and what
// your contacts say.

export interface Person {
  userId?: string
  email?: string
  name: string
}

/** Their addresses: the profile's, the contact's (a server user's own card), and the one given */
export async function emailsOf(accountId: string, p: Person): Promise<string[]> {
  const out = new Set<string>()
  if (p.email) out.add(p.email.toLowerCase())
  if (p.userId) {
    const card = await loadPersonCard(accountId, p.userId).catch(() => null)
    const email = card?.profile?.actions?.find((a) => a.id === 'email')?.target.replace(/^mailto:/i, '')
    if (email) out.add(email.toLowerCase())
  }
  const contacts = await loadContacts(accountId).catch(() => [])
  for (const c of contacts) {
    const emails = c.emails.map((e) => e.value.toLowerCase())
    if ((p.userId && c.userId === p.userId) || (p.email && emails.includes(p.email.toLowerCase())))
      emails.forEach((e) => out.add(e))
  }
  return [...out]
}

/** A server user with this address, from your contacts (the server's own address book) */
export async function userOf(accountId: string, email: string): Promise<string | undefined> {
  const e = email.toLowerCase()
  const contacts = await loadContacts(accountId).catch(() => [])
  return contacts.find((c) => c.userId && c.emails.some((x) => x.value.toLowerCase() === e))?.userId
}

/** The server user with this address: from your contacts, the server's people, or the server asked */
export async function userByAddress(accountId: string, address: string): Promise<string | undefined> {
  const email = address.toLowerCase()
  const known =
    (await userOf(accountId, email).catch(() => undefined)) ??
    (await loadDirectory(accountId).catch(() => null))?.people.find((u) => u.subline?.toLowerCase() === email)
      ?.id
  if (known) return known
  const found = await talk(accountId)
    .autocompleteUsers(email, 5)
    .catch(() => [])
  // The server finds users by their address; it shows it as the subline or the unique name
  const users = found.filter((r) => r.source === 'users')
  const named = (r: (typeof users)[number]): string =>
    (
      r.subline ||
      (r as { shareWithDisplayNameUnique?: string }).shareWithDisplayNameUnique ||
      ''
    ).toLowerCase()
  return (users.find((r) => named(r) === email) ?? (users.length === 1 ? users[0] : undefined))?.id
}

/** The latest mail from and to them (the inbox and Sent of each mail account) */
export async function mailWith(accountId: string, emails: string[], cap = 6): Promise<MailSummary[] | null> {
  if (!featureOn('mail') || !emails.length || !(await hasMail(accountId).catch(() => false))) return null
  const backend = backendOf(accountId)
  const found: MailSummary[] = []
  for (const acc of await backend.accounts()) {
    const folders = await backend.folders(acc.id)
    const inbox = folders.find((f) => f.role === 'inbox')
    const sent = folders.find((f) => f.role === 'sent')
    const email = emails[0]
    if (inbox)
      found.push(
        ...(
          await backend.list(inbox, undefined, parseQuery(`from:${email}`)).catch(() => ({ messages: [] }))
        ).messages.slice(0, cap)
      )
    if (sent)
      found.push(
        ...(
          await backend.list(sent, undefined, parseQuery(`to:${email}`)).catch(() => ({ messages: [] }))
        ).messages.slice(0, cap)
      )
  }
  const seen = new Set<string>()
  return found
    .sort((a, b) => b.date - a.date)
    .filter((m) => {
      const k = m.messageId ?? mailKey(m)
      return seen.has(k) ? false : (seen.add(k), true)
    })
    .slice(0, cap)
}

/** Opens a message in Mail: its folder, and the message (or a search for the person when it's further back) */
export async function openMailMessage(accountId: string, m: MailSummary, email: string): Promise<void> {
  showMail(accountId)
  await openPlace(accountId, { kind: 'folder', account: m.account, folder: m.folder })
  const find = (): boolean => {
    const row = listRows(accountId).find((c) => c.messages.some((x) => mailKey(x) === mailKey(m)))
    if (row) openConversation(accountId, row)
    return !!row
  }
  if (!find()) {
    await searchMail(accountId, `from:${email}`)
    find()
  }
}

export interface DirectChat {
  token: string
  messages: ChatMessage[]
  calls: CallEntry[]
}

/** Your direct-message conversation with them: the last messages, and the calls in it */
export async function directChat(accountId: string, userId: string): Promise<DirectChat | null> {
  const a = useApp.getState().accounts[accountId]
  const room = Object.values(a?.rooms ?? {}).find((r) => r.type === RoomType.OneToOne && r.name === userId)
  if (!a || !room) return null
  const page = await talk(accountId).messages(room.token, { lookIntoFuture: false, limit: 100 })
  const self = a.info.userId
  const messages = page.messages
    .filter((m) => !m.systemMessage && m.messageType !== 'command' && m.message)
    .sort((x, y) => y.id - x.id)
    .slice(0, 4)
  const calls = callsFrom(page.messages, room.token, self, { id: userId, name: room.displayName })
  // Group calls with them, from the Calls list when it has been read
  const others = (useCallLog.getState().accounts[accountId]?.calls ?? []).filter(
    (c) => c.token !== room.token && (c.people.some((p) => p.id === userId) || c.startedBy.id === userId)
  )
  return {
    token: room.token,
    messages,
    calls: [...calls, ...others].sort((x, y) => y.startedAt - x.startedAt).slice(0, 4)
  }
}

/** Files and folders shared between you */
export async function filesWith(accountId: string, userId: string): Promise<SharedBetween[] | null> {
  if (!featureOn('files')) return null
  const api = nextcloud(accountId)
  const [withMe, byMe] = await Promise.all([
    api.sharedWithMe().catch(() => []),
    api.sharedByMe().catch(() => [])
  ])
  return sharedBetween(withMe, byMe, userId)
}

const DAY = 86_400_000

/** Meetings with them: the next ones and the latest ones, from your calendars (a month each way) */
export async function meetingsWithPerson(
  accountId: string,
  emails: string[]
): Promise<{ next: CalendarEvent[]; recent: CalendarEvent[] } | null> {
  if (!featureOn('calendar') || !calendarOn(accountId) || !emails.length) return null
  if (!useCalendar.getState().accounts[accountId]?.calendars) await refreshCalendars(accountId)
  const calendars = (useCalendar.getState().accounts[accountId]?.calendars ?? []).filter(
    (c) => !c.subscription
  )
  const now = Date.now()
  const events = (
    await Promise.all(
      calendars.map((c) => fetchEvents(accountId, c, now - 30 * DAY, now + 30 * DAY).catch(() => []))
    )
  ).flat()
  return meetingsWith(events, emails, now)
}
