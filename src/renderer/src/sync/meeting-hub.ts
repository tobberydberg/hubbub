import { t } from '@renderer/i18n'
import type { MailAddress, MailSummary } from '@shared/mail'
import { nextcloud, ShareType, type FileShare } from '@renderer/api/nextcloud'
import { notes } from '@renderer/api/notes'
import { talk } from '@renderer/api/talk'
import type { CalendarEvent, EventPerson } from '@renderer/lib/caldav'
import { callsFrom, type CallEntry } from '@renderer/lib/call-log'
import { parseQuery } from '@renderer/lib/mail-query'
import { mailKey } from '@renderer/lib/mail-threads'
import {
  inviteeUsers,
  MEETING_CATEGORY,
  meetingNoteTemplate,
  meetingNoteTitle,
  NOTE_EDIT_PERMISSIONS,
  noteFor,
  noteSharePlan,
  notesToHtml,
  occurrenceOf,
  sharedMeetingNote,
  withoutEmptyItems,
  type Invitee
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
import { loadNotes, noteFilePath } from './notes'
import { loadDirectory } from './people'
import { userByAddress } from './person'
import { dateLocale } from '@renderer/lib/locale'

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
    // Everyone invited can edit them, when Settings says so and it's your meeting
    if (usePrefs.getState().meetingNotesEditable && (!event.organizer || event.organizer.isMe))
      setSharing(accountId, note.id, { on: true, made: {} })
    void loadNotes(accountId)
    const calendar = allCalendars(useCalendar.getState().accounts[accountId]).find(
      (c) => c.href === event.calendarHref
    )
    void linkMeetingNote(accountId, event, note.id, !!calendar?.writable && !calendar.source)
    return note.id
  } catch (err) {
    showToast(t('notices:meetings.notesFailed', { error: errorText(err) }), 'error')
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
      const made = await talk(accountId).createPublicLink(await noteFilePath(accountId, noteId))
      link = made.url
    }
    const day = new Date(event.start).toLocaleDateString(dateLocale(), {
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
    showToast(t('notices:meetings.shareFailed', { error: errorText(err) }), 'error')
    return false
  }
}

// Everyone invited can edit: the note's file shared with each invited server user, to read and change.
// Hubbub keeps the shares in step with who's invited whenever the hub opens or the invitation changes.

const sharingKey = (accountId: string, noteId: number): string => `${accountId}|${noteId}`

/** Whether everyone invited can edit a note of yours, and the shares Hubbub made of it */
export const noteSharing = (
  accountId: string,
  noteId: number
): { on: boolean; made: Record<string, string> } =>
  usePrefs.getState().meetingNoteShares[sharingKey(accountId, noteId)] ?? { on: false, made: {} }

function setSharing(
  accountId: string,
  noteId: number,
  value: { on: boolean; made: Record<string, string> }
): void {
  const prefs = usePrefs.getState()
  prefs.set({ meetingNoteShares: { ...prefs.meetingNoteShares, [sharingKey(accountId, noteId)]: value } })
}

export interface NoteAccess {
  on: boolean
  /** Invited users who can open the note: whether they may change it */
  users: { userId: string; name: string; edit: boolean }[]
  /** Invited users without a share */
  without: string[]
  /** Invited only by mail (no user on the server) */
  mailOnly: EventPerson[]
}

/** The server users among the people invited: by the server's people, or the server asked by address */
async function invitees(accountId: string, invited: EventPerson[]): Promise<Invitee[]> {
  const directory = await loadDirectory(accountId).catch(() => null)
  return Promise.all(
    inviteeUsers(invited, directory?.people ?? []).map(async (i) =>
      i.userId || !i.person.email
        ? i
        : {
            ...i,
            ...(await userByAddress(accountId, i.person.email).then((id) => (id ? { userId: id } : {})))
          }
    )
  )
}

const syncing = new Map<string, Promise<unknown>>()

/**
 * Shares a note of yours with the users invited, to edit (on), or ends the shares Hubbub made of it
 * (off): `on` left out keeps it as it is. Who can open it, after.
 */
export function syncNoteSharing(
  accountId: string,
  noteId: number,
  invited: EventPerson[],
  on?: boolean
): Promise<NoteAccess> {
  const key = sharingKey(accountId, noteId)
  // One at a time for a note: the next one starts from what the last one did
  const run = (syncing.get(key) ?? Promise.resolve())
    .catch(() => undefined)
    .then(() => syncOnce(accountId, noteId, invited, on))
  syncing.set(key, run)
  return run
}

async function syncOnce(
  accountId: string,
  noteId: number,
  invited: EventPerson[],
  on?: boolean
): Promise<NoteAccess> {
  const owner = useApp.getState().accounts[accountId]?.user?.id ?? ''
  const state = noteSharing(accountId, noteId)
  const want = on ?? state.on
  const people = await invitees(accountId, invited)
  const users = [...new Set(people.map((i) => i.userId).filter((u): u is string => !!u && u !== owner))]
  const path = await noteFilePath(accountId, noteId)
  const api = nextcloud(accountId)
  const userShares = (list: FileShare[]): FileShare[] =>
    list.filter((s) => s.share_type === ShareType.User && s.share_with)
  let shares = userShares(await api.sharesOf(path))
  const plan = noteSharePlan({
    on: want,
    users,
    owner,
    shares: shares.map((s) => ({ id: String(s.id), user: s.share_with!, permissions: s.permissions ?? 0 })),
    made: state.made
  })
  const made = { ...plan.made }
  const failed: string[] = []
  for (const id of plan.remove) await api.unshare(id).catch(() => failed.push(id))
  for (const user of plan.add) {
    try {
      const share = await api.share(
        path,
        { shareType: ShareType.User, shareWith: user },
        { permissions: NOTE_EDIT_PERMISSIONS }
      )
      made[user] = String(share.id)
    } catch {
      failed.push(user)
    }
  }
  setSharing(accountId, noteId, { on: want, made })
  if (plan.add.length || plan.remove.length) shares = userShares(await api.sharesOf(path).catch(() => shares))
  if (failed.length) showToast(t('notices:meetings.notesNotForEveryone'), 'error')
  const name = (userId: string): string =>
    people.find((i) => i.userId === userId)?.person.name ||
    shares.find((s) => s.share_with === userId)?.share_with_displayname ||
    userId
  const shared = new Map(shares.map((s) => [s.share_with!, s]))
  return {
    on: want,
    users: users
      .filter((u) => shared.has(u))
      .map((u) => ({ userId: u, name: name(u), edit: !!((shared.get(u)!.permissions ?? 0) & 2) })),
    without: users.filter((u) => !shared.has(u)).map(name),
    mailOnly: people.filter((i) => !i.userId && i.person.email).map((i) => i.person)
  }
}

/** Meeting notes someone else shared with you, read and written as the file in your files */
export interface SharedNote {
  /** Where the file is in your files */
  path: string
  /** The file's id (the same for everyone it's shared with) */
  fileId: number
  owner: string
  ownerName: string
  edit: boolean
}

/**
 * The meeting's notes another invited person (the organizer, first) shared with you: the note the
 * event names (its id is its file's), or the organizer's file with the notes' name. null when none is.
 */
export async function findSharedMeetingNote(
  accountId: string,
  event: CalendarEvent
): Promise<SharedNote | null> {
  const self = useApp.getState().accounts[accountId]?.user?.id ?? ''
  const links = (event.noteLinks ?? []).filter((l) => l.user !== self && l.occurrence === occurrenceOf(event))
  const organizer =
    event.organizer && !event.organizer.isMe
      ? (await invitees(accountId, [event.organizer]))[0]?.userId
      : undefined
  if (!links.length && !organizer) return null
  const shares = (
    await nextcloud(accountId)
      .sharedWithMe()
      .catch(() => [] as FileShare[])
  )
    .filter((s) => s.item_type === 'file')
    .map((s) => ({
      owner: s.uid_file_owner || s.uid_owner,
      ownerName: s.displayname_file_owner || s.displayname_owner || s.uid_owner,
      fileId: Number(s.item_source ?? s.file_source),
      path: s.path || s.file_target,
      permissions: s.permissions ?? 1
    }))
  const found = sharedMeetingNote(shares, { links, organizer, fileName: `${meetingNoteTitle(event)}.md` })
  return found
    ? {
        path: found.path,
        fileId: found.fileId,
        owner: found.owner,
        ownerName: found.ownerName,
        edit: !!(found.permissions & 2)
      }
    : null
}
