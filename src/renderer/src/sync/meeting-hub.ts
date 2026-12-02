import type { MailAddress, MailSummary } from '@shared/mail'
import { notes } from '@renderer/api/notes'
import { talk } from '@renderer/api/talk'
import type { CalendarEvent } from '@renderer/lib/caldav'
import { callsFrom, type CallEntry } from '@renderer/lib/call-log'
import { parseQuery } from '@renderer/lib/mail-query'
import { mailKey } from '@renderer/lib/mail-threads'
import {
  MEETING_CATEGORY,
  meetingNoteTemplate,
  meetingNoteTitle,
  noteFor,
  notesToHtml,
  occurrenceOf,
  withoutEmptyItems
} from '@renderer/lib/meeting-notes'
import { showToast, useApp } from '@renderer/store/app'
import { allCalendars, updateCalendars, useCalendar } from '@renderer/store/calendar'
import { usePrefs } from '@renderer/store/prefs'
import { sendMessage } from './actions'
import { setCalendarDate, showCalendar } from './calendar'
import { linkMeetingNote } from './calendar-edit'
import { featureOn, hasMail } from './features'
import { backendOf, newMessage, showMail } from './mail'
import { useMail } from '@renderer/store/mail'
import { loadNotes } from './notes'

// The meeting hub: one meeting (one occurrence of a repeating one) with everything around it, its
// notes, the mail and chat about it, its files and people, and after it the call and sharing the notes.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** Shows the hub for an event, in place of the calendar */
export function openMeetingHub(accountId: string, event: CalendarEvent): void {
  showCalendar(accountId, true)
  setCalendarDate(accountId, event.start)
  updateCalendars(accountId, (c) => void (c.hub = event))
}

/** Back to the calendar */
export function closeMeetingHub(accountId: string): void {
  updateCalendars(accountId, (c) => void (c.hub = null))
}

const mapKey = (accountId: string, e: CalendarEvent): string => `${accountId}|${e.uid}|${occurrenceOf(e)}`

/**
 * The note kept for an occurrence: named on the event, found on this computer before, or a note in
 * Meetings with its title. null when there's none.
 */
export async function findMeetingNote(accountId: string, event: CalendarEvent): Promise<number | null> {
  const user = useApp.getState().accounts[accountId]?.user?.id ?? ''
  const api = notes(accountId)
  const candidates = [
    noteFor(event.noteLinks, user, occurrenceOf(event)),
    usePrefs.getState().meetingNotes[mapKey(accountId, event)]
  ].filter((x): x is number => typeof x === 'number')
  for (const id of candidates) {
    try {
      await api.get(id)
      remember(accountId, event, id)
      return id
    } catch {
      // Deleted meanwhile
    }
  }
  const title = meetingNoteTitle(event)
  const found = (await api.list().catch(() => [])).find(
    (n) => n.category === MEETING_CATEGORY && n.title === title
  )
  if (found) remember(accountId, event, found.id)
  return found?.id ?? null
}

function remember(accountId: string, event: CalendarEvent, id: number): void {
  const key = mapKey(accountId, event)
  const prefs = usePrefs.getState()
  if (prefs.meetingNotes[key] !== id) prefs.set({ meetingNotes: { ...prefs.meetingNotes, [key]: id } })
}

/** Makes an occurrence's notes from the template, and names them on the event where it can be changed */
export async function createMeetingNote(accountId: string, event: CalendarEvent): Promise<number | null> {
  try {
    const note = await notes(accountId).create({
      title: meetingNoteTitle(event),
      content: meetingNoteTemplate(event),
      category: MEETING_CATEGORY
    })
    remember(accountId, event, note.id)
    void loadNotes(accountId)
    const calendar = allCalendars(useCalendar.getState().accounts[accountId]).find(
      (c) => c.href === event.calendarHref
    )
    void linkMeetingNote(accountId, event, note.id, !!calendar?.writable && !calendar.source)
    return note.id
  } catch (err) {
    showToast(`The meeting notes couldn’t be made: ${errorText(err)}`, 'error')
    return null
  }
}

/** Mail whose subject names the meeting (the invitation, answers, replies), newest first */
export async function mailAbout(accountId: string, title: string, cap = 5): Promise<MailSummary[] | null> {
  if (!featureOn('mail') || !title.trim() || !(await hasMail(accountId).catch(() => false))) return null
  const backend = backendOf(accountId)
  const query = parseQuery(`subject:"${title.replace(/"/g, '')}"`)
  const found: MailSummary[] = []
  for (const acc of await backend.accounts()) {
    const folders = await backend.folders(acc.id)
    for (const role of ['inbox', 'sent'] as const) {
      const folder = folders.find((f) => f.role === role)
      if (folder)
        found.push(
          ...(await backend.list(folder, undefined, query).catch(() => ({ messages: [] }))).messages.slice(
            0,
            cap
          )
        )
    }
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

/** The call held in the meeting's conversation around its time, from the conversation's messages */
export async function meetingCall(accountId: string, event: CalendarEvent): Promise<CallEntry | null> {
  const token = event.talkToken
  const a = useApp.getState().accounts[accountId]
  const self = a?.user?.id ?? a?.info.userId
  if (!token || !self || !a?.rooms[token]) return null
  const page = await talk(accountId)
    .messages(token, { lookIntoFuture: false, limit: 200 })
    .catch(() => null)
  if (!page) return null
  const from = event.start / 1000 - 30 * 60
  const until = event.end / 1000 + 60 * 60
  const calls = callsFrom(page.messages, token, self).filter(
    (c) => c.startedAt >= from && c.startedAt <= until && c.duration
  )
  return calls.sort((x, y) => (y.duration ?? 0) - (x.duration ?? 0))[0] ?? null
}

export interface ShareNotes {
  chat: boolean
  mail: boolean
  /** A view-only public link to the note */
  link: boolean
  encrypt: boolean
  to: MailAddress[]
  subject: string
}

/** The note's file, as Nextcloud Files has it (for a public link) */
async function notePath(accountId: string, noteId: number): Promise<string> {
  const settings = await window.hubbub
    .ocs<{ notesPath?: string; fileSuffix?: string }>({
      accountId,
      method: 'GET',
      path: '/index.php/apps/notes/api/v1/settings'
    })
    .then((r) => (r.ok ? r.data : null))
    .catch(() => null)
  const note = await notes(accountId).get(noteId)
  const folder = (settings?.notesPath || 'Notes').replace(/^\/+|\/+$/g, '')
  const suffix = settings?.fileSuffix || '.md'
  return `/${[folder, note.category, `${note.title}${suffix}`].filter(Boolean).join('/')}`
}

/**
 * Shares a meeting's notes: posted in its conversation, and/or written as a mail to everyone invited (the
 * composer opens with it, to read over and send), with a view-only link to the note when asked.
 */
export async function shareMeetingNotes(
  accountId: string,
  event: CalendarEvent,
  noteId: number,
  share: ShareNotes
): Promise<boolean> {
  try {
    const note = await notes(accountId).get(noteId)
    // Without the note's own title: the post and the mail say what it is
    const text = withoutEmptyItems(note.content ?? '').replace(/^#\s+[^\n]*\n+/, '')
    let link = ''
    if (share.link) {
      const made = await talk(accountId).createPublicLink(await notePath(accountId, noteId))
      link = made.url
    }
    const day = new Date(event.start).toLocaleDateString(undefined, {
      weekday: 'short',
      day: 'numeric',
      month: 'short'
    })
    if (share.chat && event.talkToken) {
      const body = `**Notes: ${event.title}, ${day}**\n\n${text}${link ? `\n\nThe note (view only): ${link}` : ''}`
      await sendMessage(accountId, event.talkToken, body.slice(0, 31_000))
    }
    if (share.mail && share.to.length) {
      const intro = 'Hi all, here are the notes from the meeting.'
      const linkHtml = link ? `<p>The note, view only: <a href="${link}">${link}</a></p>` : ''
      await newMessage(accountId, {
        to: share.to,
        subject: share.subject,
        startHtml: `<p>${intro}</p>${notesToHtml(text)}${linkHtml}<div><br></div>`,
        text: `${intro}\n\n${text}${link ? `\n\nThe note, view only: ${link}` : ''}\n`
      })
      // Signed as new messages are; encrypted when asked
      if (share.encrypt)
        useMail.setState((st) => {
          if (st.compose) {
            st.compose.security.encrypt = true
            st.compose.securityAuto = false
          }
        })
      showMail(accountId)
    }
    return true
  } catch (err) {
    showToast(`The notes couldn’t be shared: ${errorText(err)}`, 'error')
    return false
  }
}
