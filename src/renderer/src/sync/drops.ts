import { t } from '@renderer/i18n'
import { talk } from '@renderer/api/talk'
import { notes } from '@renderer/api/notes'
import { draftOf } from '@renderer/lib/contacts'
import { titleOf, type DragItem } from '@renderer/lib/drag'
import { setApp, showToast } from '@renderer/store/app'
import { notesOf } from '@renderer/store/notes'
import { updateContacts } from '@renderer/store/contacts'
import { messageLink, sendMessage } from './actions'
import { addFollowUpTask } from './followup'
import { loadNotes, newNote, openNote } from './notes'
import { appendToLive } from './text-session'
import { dateLocale } from '@renderer/lib/locale'

// What happens when something is dropped on another part: a mail or message becomes an event at that time,
// a share in a conversation, a note or a Follow up task; a file is shared or attached; a person is saved as
// a contact or invited.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

const when = (ms: number): string =>
  new Date(ms).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' })

/** What a dragged thing says, as text for an event, a task or a note */
function describe(item: DragItem): string {
  switch (item.kind) {
    case 'mail':
      return t('notices:drops.mail', {
        from: item.from.name ? `${item.from.name} <${item.from.email}>` : item.from.email,
        when: when(item.date),
        subject: item.subject
      })
    case 'message':
      return `${
        item.room
          ? t('notices:drops.messageIn', {
              name: item.author,
              room: item.room,
              when: when(item.timestamp * 1000)
            })
          : t('notices:drops.message', { name: item.author, when: when(item.timestamp * 1000) })
      }\n${item.text}`
    case 'file':
      return t('notices:drops.file', { path: item.path })
    case 'person':
      return item.email ? `${item.name} <${item.email}>` : item.name
  }
}

/** A new event at a time, from what was dropped there: its subject or text, and a person invited */
export function eventFromDrop(accountId: string, item: DragItem, start: number, allDay: boolean): void {
  const end = allDay ? start + 86_400_000 : start + 3_600_000
  const attendees =
    item.kind === 'person' && item.email
      ? [{ name: item.name, email: item.email }]
      : item.kind === 'mail' && item.from.email
        ? [{ name: item.from.name ?? item.from.email, email: item.from.email }]
        : []
  setApp({
    modal: {
      type: 'event-edit',
      accountId,
      start,
      end,
      allDay,
      template: {
        title:
          item.kind === 'mail'
            ? item.subject
            : item.kind === 'person'
              ? t('notices:drops.meetingWith', { name: item.name })
              : titleOf(item),
        location: '',
        description: item.kind === 'person' ? '' : describe(item),
        reminder: null,
        attendees
      }
    }
  })
}

/** Into a conversation: a file shared, a mail or message posted as a short summary */
export async function dropInConversation(accountId: string, token: string, item: DragItem): Promise<void> {
  try {
    if (item.kind === 'file') {
      await talk(accountId).shareFile(token, item.path, crypto.randomUUID(), {})
      showToast(t('notices:drops.shared', { name: item.name }))
      return
    }
    // An @ in the text mustn't mention anyone there
    const safe = (s: string): string => s.replace(/@/g, '＠')
    const text =
      item.kind === 'mail'
        ? `**${safe(item.subject || '(no subject)')}**\nMail from ${safe(item.from.name ?? item.from.email)}, ${when(item.date)}`
        : item.kind === 'message'
          ? `> ${safe(item.text).split('\n').join('\n> ')}\n— ${item.author}, ${messageLink(item.accountId, item.token, item.id)}`
          : `${item.name}${item.email ? ` (${item.email})` : ''}`
    await sendMessage(accountId, token, text)
  } catch (err) {
    showToast(t('notices:drops.shareFailed', { error: errorText(err) }), 'error')
  }
}

/** Into Notes: appended to the note open, or a new note */
export async function dropInNotes(accountId: string, item: DragItem): Promise<void> {
  const block = `${describe(item)}${item.kind === 'message' ? `\n${messageLink(item.accountId, item.token, item.id)}` : ''}`
  const open = notesOf(accountId).open
  // The note open is written in together: added to what's written there
  if (open && appendToLive(accountId, open.id, block)) return showToast(t('notices:drops.addedToNote'))
  try {
    const added =
      open &&
      !open.readonly &&
      (await (async () => {
        const note = await notes(accountId).get(open.id)
        await notes(accountId).update(
          open.id,
          { content: `${(note.content ?? '').trimEnd()}\n\n${block}\n` },
          note.etag
        )
        return true
      })().catch(() => false))
    if (added) {
      await loadNotes(accountId)
      await openNote(accountId, open.id)
      showToast(t('notices:drops.addedToNote'))
    } else {
      // Also when the note open can't be changed now (Nextcloud Text holds it while it's open)
      await newNote(accountId, { content: `# ${titleOf(item)}\n\n${block}\n` })
      if (open && !open.readonly) showToast(t('notices:drops.newNoteInstead'))
    }
  } catch (err) {
    showToast(t('notices:drops.addFailed', { error: errorText(err) }), 'error')
  }
}

/** Into Follow up: a task for tomorrow, linking back where it can */
export function dropInFollowUp(accountId: string, item: DragItem): Promise<boolean> {
  const tomorrow = new Date()
  tomorrow.setHours(0, 0, 0, 0)
  tomorrow.setDate(tomorrow.getDate() + 1)
  return addFollowUpTask(accountId, {
    title: titleOf(item),
    description: describe(item),
    ...(item.kind === 'message' ? { url: messageLink(item.accountId, item.token, item.id) } : {}),
    ...(item.kind === 'mail' && item.messageId
      ? { url: `mid:${encodeURIComponent(item.messageId.replace(/^<|>$/g, ''))}` }
      : {}),
    dueDay: tomorrow.getTime()
  })
}

/** Into Contacts: the new-contact form with the person's name and address */
export function dropInContacts(accountId: string, item: DragItem): void {
  const person =
    item.kind === 'person'
      ? { name: item.name, email: item.email }
      : item.kind === 'mail'
        ? { name: item.from.name ?? '', email: item.from.email }
        : null
  if (!person) return
  const [first, ...rest] = person.name.trim().split(/\s+/)
  updateContacts(accountId, (c) => {
    c.editing = 'new'
    c.newDraft = {
      ...draftOf(undefined),
      firstName: first ?? '',
      lastName: rest.join(' '),
      emails: person.email ? [{ value: person.email }] : []
    }
  })
}
