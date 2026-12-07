import ICAL from 'ical.js'
import type { EventPerson } from './caldav'
import { escapeHtml } from './mail-compose'
import { fold, type Person } from './people'
import { t } from '@renderer/i18n'
import { resources } from '@renderer/i18n/resources'
import { dateLocale } from '@renderer/lib/locale'

// Meeting notes: a note in Nextcloud Notes for one meeting (one occurrence of a repeating one), made
// from the template "Meeting notes" (Agenda, Notes, Action items). The event remembers its notes in an
// X- property per user and occurrence, so another computer finds them too; the note's title (the date
// and the meeting's name, in the category "Meetings") finds them when the event can't be written.

export const MEETING_CATEGORY = 'Meetings'
export const NOTE_PROPERTY = 'X-HUBBUB-NOTES'

/** The occurrence an event is: its recurrence id, or "" for a single event */
export const occurrenceOf = (e: { recurrenceId?: string }): string => e.recurrenceId ?? ''

const pad = (n: number): string => String(n).padStart(2, '0')

/** "2026-12-02", in local time */
export function isoDay(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** The note's title: the day and the meeting, e.g. "2026-12-02 Weekly product sync" */
export function meetingNoteTitle(e: { title: string; start: number }): string {
  const title = e.title
    .replace(/[/\\:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return `${isoDay(e.start)} ${title}`.slice(0, 100)
}

/** The template "Meeting notes", for an occurrence */
export function meetingNoteTemplate(e: {
  title: string
  start: number
  end: number
  allDay?: boolean
}): string {
  const when = new Date(e.start).toLocaleDateString(dateLocale(), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  })
  const time = e.allDay
    ? ''
    : `, ${new Date(e.start).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })}–${new Date(
        e.end
      ).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })}`
  return [
    `# ${meetingNoteTitle(e)}`,
    '',
    `${when}${time}`,
    '',
    `## ${t('calendar:meetingNotes.agenda')}`,
    '',
    '1. ',
    '',
    `## ${t('calendar:meetingNotes.notes')}`,
    '',
    '',
    `## ${t('calendar:meetingNotes.actionItems')}`,
    '',
    '- [ ] ',
    ''
  ].join('\n')
}

export interface MeetingNoteLink {
  /** The Nextcloud user whose note it is */
  user: string
  occurrence: string
  noteId: number
}

/** The meeting notes an event names (X-HUBBUB-NOTES;X-USER=…;X-OCCURRENCE=…:<note id>) */
export function noteLinksIn(vevent: ICAL.Component): MeetingNoteLink[] {
  return vevent
    .getAllProperties(NOTE_PROPERTY.toLowerCase())
    .map((p) => ({
      user: String(p.getParameter('x-user') ?? ''),
      occurrence: String(p.getParameter('x-occurrence') ?? ''),
      noteId: Number(p.getFirstValue())
    }))
    .filter((l) => l.user && Number.isInteger(l.noteId) && l.noteId > 0)
}

/** Which note is this user's for this occurrence */
export const noteFor = (
  links: MeetingNoteLink[] | undefined,
  user: string,
  occurrence: string
): number | undefined => links?.find((l) => l.user === user && l.occurrence === occurrence)?.noteId

/**
 * Names a user's notes for an occurrence on the stored event: on the series and on each changed
 * occurrence, as the server hands out every occurrence with its own copy. Nothing else changes: not the
 * sequence, and nobody is invited again.
 */
export function setNoteLinkIcs(ics: string, link: MeetingNoteLink): string {
  const calendar = new ICAL.Component(ICAL.parse(ics))
  const events = calendar.getAllSubcomponents('vevent')
  if (!events.length) throw new Error('The event could not be read')
  for (const vevent of events) {
    for (const p of vevent.getAllProperties(NOTE_PROPERTY.toLowerCase())) {
      if (
        p.getParameter('x-user') === link.user &&
        String(p.getParameter('x-occurrence') ?? '') === link.occurrence
      )
        vevent.removeProperty(p)
    }
    const prop = new ICAL.Property(NOTE_PROPERTY.toLowerCase(), vevent)
    prop.setParameter('x-user', link.user)
    prop.setParameter('x-occurrence', link.occurrence)
    prop.setValue(String(link.noteId))
    vevent.addProperty(prop)
  }
  return calendar.toString()
}

// Everyone invited can edit: the note's file is shared with each invited server user, to read and change.
// Hubbub remembers the shares it made, so taking them back leaves any made otherwise alone.

/** What those shares allow: reading and changing (Files' permissions 1 and 2) */
export const NOTE_EDIT_PERMISSIONS = 1 | 2

export interface Invitee {
  person: EventPerson
  /** Their user on the server, when they have one */
  userId?: string
}

/**
 * The people invited (not you) with their server user: found by their address, or by their name when
 * they have no address (a name alone isn't enough to give someone a note to edit)
 */
export function inviteeUsers(invited: EventPerson[], people: Person[]): Invitee[] {
  return invited
    .filter((p) => !p.isMe && !p.resource)
    .map((person) => {
      const email = person.email?.toLowerCase()
      const name = fold(person.name)
      const user = email
        ? people.find((u) => u.subline?.toLowerCase() === email)
        : name
          ? people.find((u) => fold(u.name) === name)
          : undefined
      return { person, ...(user ? { userId: user.id } : {}) }
    })
}

/** A share of the note's file with one user */
export interface UserShare {
  id: string
  user: string
  permissions: number
}

export interface NoteSharePlan {
  /** Users to share with */
  add: string[]
  /** Shares to end (only ones Hubbub made) */
  remove: string[]
  /** The shares Hubbub made that stay, by user */
  made: Record<string, string>
}

/**
 * What to change so the note is shared with the users invited (on), or with nobody Hubbub shared it
 * with (off). Shares made otherwise are left as they are, and someone with one isn't shared with again.
 */
export function noteSharePlan(opts: {
  on: boolean
  /** The invited users (the owner is left out) */
  users: string[]
  owner: string
  shares: UserShare[]
  /** The shares Hubbub made, by user */
  made: Record<string, string>
}): NoteSharePlan {
  const ids = new Set(opts.shares.map((s) => s.id))
  const wanted = new Set(opts.on ? opts.users.filter((u) => u && u !== opts.owner) : [])
  const made: Record<string, string> = {}
  const remove: string[] = []
  for (const [user, id] of Object.entries(opts.made)) {
    if (!ids.has(id)) continue
    if (wanted.has(user)) made[user] = id
    else remove.push(id)
  }
  const shared = new Set(opts.shares.filter((s) => !remove.includes(s.id)).map((s) => s.user))
  return { add: [...wanted].filter((u) => !shared.has(u)), remove, made }
}

/** A file shared with you, as far as finding meeting notes goes */
export interface SharedFile {
  owner: string
  fileId: number
  /** Where it is in your files */
  path: string
  permissions: number
}

/**
 * The meeting's notes someone shared with you: the note named on the event (a note's id is its file's
 * id), the organizer's first; or, when the event names none, the organizer's file with the notes' name
 */
export function sharedMeetingNote<T extends SharedFile>(
  shares: T[],
  opts: { links: MeetingNoteLink[]; organizer?: string; fileName: string }
): T | undefined {
  const links = [...opts.links].sort(
    (a, b) => Number(b.user === opts.organizer) - Number(a.user === opts.organizer)
  )
  for (const l of links) {
    const found = shares.find((s) => s.owner === l.user && s.fileId === l.noteId)
    if (found) return found
  }
  if (!opts.organizer) return undefined
  const name = opts.fileName.toLowerCase()
  return shares.find(
    (s) => s.owner === opts.organizer && (s.path.split('/').pop() ?? '').toLowerCase() === name
  )
}

export interface ActionItem {
  text: string
  done: boolean
  /** Who it's for, as written after it ("· Anna", "(you)", "@anna") */
  who?: string
  /** When, as written ("Fri", "2026-12-04") */
  due?: string
}

/** The heading of the action items in the template, in every language (notes are shared across languages) */
const ACTION_HEADINGS = Object.values(resources).map((r) => r.calendar.meetingNotes.actionItems.toLowerCase())

const isActionHeading = (line: string): boolean => {
  const m = /^#{1,6}\s+(.*)$/.exec(line.trim())
  const text = m?.[1].toLowerCase() ?? ''
  return ACTION_HEADINGS.some((h) => text.startsWith(h) && !/[\p{L}\p{N}_]/u.test(text.charAt(h.length)))
}

/** The action items of a note: the list under a heading "Action items" (or every checkbox, without one) */
export function actionItems(markdown: string): ActionItem[] {
  const lines = markdown.split(/\r?\n/)
  const start = lines.findIndex(isActionHeading)
  const section =
    start >= 0
      ? lines.slice(
          start + 1,
          (() => {
            const next = lines.findIndex((l, i) => i > start && /^#{1,6}\s/.test(l.trim()))
            return next < 0 ? lines.length : next
          })()
        )
      : lines.filter((l) => /^\s*[-*]\s+\[[ xX]\]/.test(l))
  const items: ActionItem[] = []
  for (const line of section) {
    const m = /^\s*(?:[-*]|\d+\.)\s+(?:\[([ xX])\]\s*)?(.*)$/.exec(line)
    if (!m || !m[2].trim()) continue
    let text = m[2].trim()
    let who: string | undefined
    let due: string | undefined
    // "Draft the notes · Anna · Thu"
    const parts = text.split(/\s+·\s+/)
    if (parts.length > 1) {
      text = parts[0]
      who = parts[1]
      due = parts[2]
    } else {
      const at = /(?:^|\s)@([\w.-]+)/.exec(text)
      const paren = /\(([^)]+)\)\s*$/.exec(text)
      if (at) who = at[1]
      else if (paren) {
        who = paren[1]
        text = text.slice(0, paren.index).trim()
      }
    }
    items.push({
      text,
      done: (m[1] ?? ' ').toLowerCase() === 'x',
      ...(who ? { who } : {}),
      ...(due ? { due } : {})
    })
  }
  return items
}

/** Whether an action item is for you: your name, first name, user id, or "you"/"me" */
export function isMine(item: ActionItem, me: { id: string; name: string }): boolean {
  if (!item.who) return false
  const who = item.who.toLowerCase().replace(/^@/, '')
  const name = me.name.toLowerCase()
  return (
    who === 'you' || who === 'me' || who === me.id.toLowerCase() || who === name || who === name.split(' ')[0]
  )
}

const inline = (s: string): string =>
  escapeHtml(s)
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<i>$2</i>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>')

/** A note's Markdown as simple HTML for a mail: headings, lists, checkboxes, bold, links */
export function notesToHtml(markdown: string): string {
  const out: string[] = []
  let list: 'ul' | 'ol' | null = null
  const close = (): void => {
    if (list) out.push(`</${list}>`)
    list = null
  }
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trimEnd()
    const h = /^(#{1,6})\s+(.*)$/.exec(line)
    const ul = /^\s*[-*]\s+(?:\[([ xX])\]\s*)?(.*)$/.exec(line)
    const ol = /^\s*\d+\.\s+(.*)$/.exec(line)
    if (h) {
      close()
      const level = Math.min(h[1].length + 1, 4)
      out.push(`<h${level}>${inline(h[2])}</h${level}>`)
    } else if (ul) {
      if (list !== 'ul') {
        close()
        out.push('<ul>')
        list = 'ul'
      }
      const box = ul[1] === undefined ? '' : ul[1].trim() ? '☑ ' : '☐ '
      out.push(`<li>${box}${inline(ul[2])}</li>`)
    } else if (ol) {
      if (list !== 'ol') {
        close()
        out.push('<ol>')
        list = 'ol'
      }
      out.push(`<li>${inline(ol[1])}</li>`)
    } else if (!line.trim()) {
      close()
    } else {
      close()
      out.push(`<p>${inline(line)}</p>`)
    }
  }
  close()
  return out.join('')
}

/** A note without what's left empty of the template (an empty "1." or "- [ ]") */
export function withoutEmptyItems(markdown: string): string {
  return markdown
    .split(/\r?\n/)
    .filter((l) => !/^\s*(?:[-*]|\d+\.)\s*(?:\[[ xX]\])?\s*$/.test(l))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
