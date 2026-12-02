import ICAL from 'ical.js'
import { escapeHtml } from './mail-compose'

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
  const when = new Date(e.start).toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  })
  const time = e.allDay
    ? ''
    : `, ${new Date(e.start).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}–${new Date(
        e.end
      ).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`
  return [
    `# ${meetingNoteTitle(e)}`,
    '',
    `${when}${time}`,
    '',
    '## Agenda',
    '',
    '1. ',
    '',
    '## Notes',
    '',
    '',
    '## Action items',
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

export interface ActionItem {
  text: string
  done: boolean
  /** Who it's for, as written after it ("· Anna", "(you)", "@anna") */
  who?: string
  /** When, as written ("Fri", "2026-12-04") */
  due?: string
}

/** The action items of a note: the list under a heading "Action items" (or every checkbox, without one) */
export function actionItems(markdown: string): ActionItem[] {
  const lines = markdown.split(/\r?\n/)
  const start = lines.findIndex((l) => /^#{1,6}\s+action items\b/i.test(l.trim()))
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
