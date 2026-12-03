import { nextcloud } from '@renderer/api/nextcloud'
import { NoteConflict, notes, titleOf, type Note } from '@renderer/api/notes'
import { mergeText } from '@renderer/lib/text-merge'
import { setApp, showToast, useApp } from '@renderer/store/app'
import { noteDraft, notesOf, setNoteDraft, updateNotes } from '@renderer/store/notes'
import { showView } from './actions'

// Notes in Hubbub, kept in Nextcloud Notes: reading them, writing (saved by itself a moment after you
// stop typing), new notes, favorites, categories and deleting. A note changed elsewhere while you wrote
// isn't overwritten: the changes are merged when they're to different lines, else what you wrote is kept
// as a copy next to it.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

const newestFirst = (a: Note, b: Note): number =>
  Number(b.favorite) - Number(a.favorite) || b.modified - a.modified

export async function loadNotes(accountId: string): Promise<void> {
  try {
    const list = await notes(accountId).list()
    updateNotes(accountId, (n) => {
      n.notes = list.sort(newestFirst)
      n.error = undefined
    })
  } catch (err) {
    updateNotes(accountId, (n) => {
      n.notes = n.notes ?? []
      n.error = errorText(err)
    })
  }
}

/** Opens a note (saving the one open first); text typed before and not saved yet comes back */
export async function openNote(accountId: string, id: number): Promise<void> {
  await saveNow(accountId)
  await readNote(accountId, id)
}

/** Shows a note as Nextcloud has it (without saving first: also while a save is under way) */
async function readNote(accountId: string, id: number): Promise<void> {
  try {
    const note = await notes(accountId).get(id)
    const draft = noteDraft(accountId, id)
    updateNotes(accountId, (n) => {
      n.open = { id, content: note.content ?? '', etag: note.etag, readonly: note.readonly }
      n.saving = 'saved'
      const i = n.notes?.findIndex((x) => x.id === id) ?? -1
      if (n.notes && i >= 0) n.notes[i] = { ...note, content: undefined }
    })
    if (draft && draft.content !== note.content) {
      editing.set(accountId, { id, content: draft.content, base: draft.etag })
      updateNotes(accountId, (n) => {
        n.saving = 'waiting'
      })
      showToast('Text you hadn’t saved before is back, and is being saved now')
      void saveNow(accountId)
    } else if (draft) setNoteDraft(accountId, id, null)
  } catch (err) {
    showToast(`The note couldn’t be opened: ${errorText(err)}`, 'error')
  }
}

/** What's typed in the open note and not saved yet: the text, and the version it was typed on */
const editing = new Map<string, { id: number; content: string; base: string }>()
const timers = new Map<string, ReturnType<typeof setTimeout>>()

/** The text of the open note as typed (also before it's saved) */
export const typedText = (accountId: string, id: number): string | undefined => {
  const e = editing.get(accountId)
  return e?.id === id ? e.content : undefined
}

/** Typing in the open note: kept on this computer at once, saved to Nextcloud after a pause */
export function typeInNote(accountId: string, id: number, content: string): void {
  const open = notesOf(accountId).open
  if (!open || open.id !== id || open.readonly) return
  const base = editing.get(accountId)?.base ?? open.etag
  editing.set(accountId, { id, content, base })
  setNoteDraft(accountId, id, { content, etag: base })
  updateNotes(accountId, (n) => {
    n.saving = 'waiting'
  })
  clearTimeout(timers.get(accountId))
  timers.set(
    accountId,
    setTimeout(() => void saveNow(accountId), 1200)
  )
}

let saving: Promise<void> | null = null

/** Saves what's typed in the open note now (leaving it, or Hubbub) */
export async function saveNow(accountId: string): Promise<void> {
  clearTimeout(timers.get(accountId))
  // One save at a time: the next one goes over what the last one saved
  while (saving) await saving
  const typed = editing.get(accountId)
  if (!typed) return
  saving = (async () => {
    updateNotes(accountId, (n) => {
      n.saving = 'saving'
    })
    const note = notesOf(accountId).notes?.find((x) => x.id === typed.id)
    try {
      const saved = await notes(accountId).update(
        typed.id,
        { content: typed.content, title: titleOf(typed.content), category: note?.category },
        typed.base
      )
      const now = editing.get(accountId)
      // Typed on meanwhile: that is saved next, over this version
      if (now && now.id === typed.id && now.content !== typed.content) now.base = saved.etag
      else {
        editing.delete(accountId)
        setNoteDraft(accountId, typed.id, null)
      }
      updateNotes(accountId, (n) => {
        if (n.open?.id === typed.id) {
          n.open.etag = saved.etag
          n.open.content = typed.content
        }
        n.saving = editing.has(accountId) ? 'waiting' : 'saved'
        const i = n.notes?.findIndex((x) => x.id === typed.id) ?? -1
        if (n.notes && i >= 0) n.notes[i] = { ...saved, content: undefined }
      })
      if (editing.has(accountId))
        timers.set(
          accountId,
          setTimeout(() => void saveNow(accountId), 1200)
        )
    } catch (err) {
      if (err instanceof NoteConflict) {
        if (!(await mergeTheirs(accountId, typed))) await keepAsCopy(accountId, typed)
      } else {
        // Kept on this computer: saved again when you type on, open the note again or try again
        updateNotes(accountId, (n) => {
          n.saving = 'failed'
        })
      }
    }
  })()
  try {
    await saving
  } finally {
    saving = null
  }
}

/**
 * The note changed elsewhere while you wrote: both changes, when they're to different lines (saved
 * next). false when they can't be merged.
 */
async function mergeTheirs(accountId: string, typed: { id: number; base: string }): Promise<boolean> {
  const open = notesOf(accountId).open
  // The text it was typed on is known only when it's the version open
  if (open?.id !== typed.id || open.etag !== typed.base) return false
  const latest = await notes(accountId)
    .get(typed.id)
    .catch(() => null)
  const now = editing.get(accountId)
  if (!latest || now?.id !== typed.id) return false
  // Everything typed so far, also while the save was under way
  const merged = mergeText(open.content, now.content, latest.content ?? '')
  if (merged === null) return false
  editing.set(accountId, { id: typed.id, content: merged, base: latest.etag })
  setNoteDraft(accountId, typed.id, { content: merged, etag: latest.etag })
  updateNotes(accountId, (n) => {
    if (n.open?.id === typed.id) {
      n.open.content = latest.content ?? ''
      n.open.etag = latest.etag
    }
    n.saving = 'waiting'
  })
  showToast('This note was changed elsewhere while you wrote. Both changes are kept.')
  // Saved after this save is done
  timers.set(
    accountId,
    setTimeout(() => void saveNow(accountId), 300)
  )
  return true
}

/** Shows changes made elsewhere to the open note, when nothing typed is waiting to be saved */
export async function refreshOpenNote(accountId: string, id: number): Promise<void> {
  if (saving || editing.get(accountId)) return
  const note = await notes(accountId)
    .get(id)
    .catch(() => null)
  const open = notesOf(accountId).open
  if (!note || saving || editing.get(accountId) || open?.id !== id || open.etag === note.etag) return
  updateNotes(accountId, (n) => {
    if (n.open?.id !== id) return
    n.open.content = note.content ?? ''
    n.open.etag = note.etag
  })
}

/** The note changed elsewhere while you wrote: yours becomes a note of its own, the other version shows */
async function keepAsCopy(accountId: string, typed: { id: number; content: string }): Promise<void> {
  const note = notesOf(accountId).notes?.find((x) => x.id === typed.id)
  editing.delete(accountId)
  try {
    const copy = await notes(accountId).create({
      title: `${titleOf(typed.content)} (your version)`,
      content: typed.content,
      category: note?.category
    })
    setNoteDraft(accountId, typed.id, null)
    showToast(
      `This note was changed elsewhere while you wrote. What you wrote is kept as “${copy.title}”.`,
      'error'
    )
  } catch (err) {
    showToast(
      `This note was changed elsewhere, and your version couldn’t be kept: ${errorText(err)}`,
      'error'
    )
    return
  }
  await loadNotes(accountId)
  // Runs within the save: reading, not saving again, which would wait for itself
  await readNote(accountId, typed.id)
}

/**
 * After writing in Nextcloud Text: the open note and the list read again, and the note named after its
 * first line, as Notes names it (Text writes only the file's text)
 */
export async function refreshWrittenNote(accountId: string, id: number): Promise<void> {
  await refreshOpenNote(accountId, id)
  const note = await notes(accountId)
    .get(id)
    .catch(() => null)
  if (note && !note.readonly && note.content?.trim()) {
    const title = titleOf(note.content)
    // Renamed while Text holds the file may not go through: then the next time
    if (title !== note.title)
      await notes(accountId)
        .update(id, { title })
        .catch(() => undefined)
  }
  await loadNotes(accountId)
}

const notesFolders = new Map<string, { folder: string; suffix: string }>()

/** A note's file, as Nextcloud Files has it (for a link, to share it, to open it in Text) */
export async function noteFilePath(accountId: string, noteId: number): Promise<string> {
  let where = notesFolders.get(accountId)
  if (!where) {
    const settings = await window.hubbub
      .ocs<{ notesPath?: string; fileSuffix?: string }>({
        accountId,
        method: 'GET',
        path: '/index.php/apps/notes/api/v1/settings'
      })
      .then((r) => (r.ok ? r.data : null))
      .catch(() => null)
    where = {
      folder: (settings?.notesPath || 'Notes').replace(/^\/+|\/+$/g, ''),
      suffix: settings?.fileSuffix || '.md'
    }
    if (settings) notesFolders.set(accountId, where)
  }
  const note = await notes(accountId).get(noteId)
  return `/${[where.folder, note.category, `${note.title}${where.suffix}`].filter(Boolean).join('/')}`
}

/**
 * A note in Nextcloud Text's editor alone (a page that opens once), where Markdown formats as you type
 * and everyone who has the note writes together live. null when the server has no Text.
 */
export async function textEditorUrl(
  accountId: string,
  file: { noteId: number } | { path: string }
): Promise<string | null> {
  try {
    const path = 'path' in file ? file.path : await noteFilePath(accountId, file.noteId)
    return await nextcloud(accountId).directEditing(path, 'text')
  } catch {
    return null
  }
}

export async function newNote(
  accountId: string,
  opts: { content?: string; category?: string } = {}
): Promise<void> {
  await saveNow(accountId)
  const filter = notesOf(accountId).filter
  const content = opts.content ?? ''
  try {
    const note = await notes(accountId).create({
      title: content ? titleOf(content) : 'New note',
      content,
      category: opts.category ?? (filter.kind === 'category' ? filter.name : '')
    })
    await loadNotes(accountId)
    await openNote(accountId, note.id)
  } catch (err) {
    showToast(`No note could be made: ${errorText(err)}`, 'error')
  }
}

export async function setNoteFavorite(accountId: string, note: Note, favorite: boolean): Promise<void> {
  try {
    await notes(accountId).update(note.id, { favorite })
    await loadNotes(accountId)
  } catch (err) {
    showToast(`The note couldn’t be changed: ${errorText(err)}`, 'error')
  }
}

export function setNoteCategory(accountId: string, note: Note): void {
  setApp({
    modal: {
      type: 'ask-name',
      title: 'Category',
      placeholder: 'Category (empty for none)',
      confirmLabel: 'Save',
      initial: note.category,
      allowEmpty: true,
      onSubmit: async (category) => {
        await saveNow(accountId)
        try {
          await notes(accountId).update(note.id, { category: category.trim() })
          await loadNotes(accountId)
        } catch (err) {
          showToast(`The note couldn’t be changed: ${errorText(err)}`, 'error')
          return false
        }
      }
    }
  })
}

export function deleteNote(accountId: string, note: Note): void {
  setApp({
    modal: {
      type: 'confirm',
      title: `Delete “${note.title}”?`,
      body: 'It goes to the trash in Nextcloud Files, where it can be restored for a while.',
      confirmLabel: 'Delete',
      danger: true,
      onConfirm: () =>
        void (async () => {
          if (editing.get(accountId)?.id === note.id) editing.delete(accountId)
          setNoteDraft(accountId, note.id, null)
          try {
            await notes(accountId).remove(note.id)
            updateNotes(accountId, (n) => {
              if (n.open?.id === note.id) n.open = null
            })
            await loadNotes(accountId)
          } catch (err) {
            showToast(`The note couldn’t be deleted: ${errorText(err)}`, 'error')
          }
        })()
    }
  })
}

/** A message kept as a note: its text, with who wrote it and when, then opened in Notes */
export async function saveMessageAsNote(
  accountId: string,
  message: { text: string; author: string; timestamp: number; room: string }
): Promise<void> {
  const when = new Date(message.timestamp * 1000).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short'
  })
  const first = message.text.split('\n').find((l) => l.trim()) ?? 'Message'
  const content = `${titleOf(first)}\n\n${message.text}\n\n— ${message.author}, ${message.room}, ${when}\n`
  showView(accountId, 'notes')
  await newNote(accountId, { content })
  if (useApp.getState().accounts[accountId]) showToast('Saved as a note')
}

// Leaving Hubbub saves what's typed (and it's on this computer anyway)
window.addEventListener('beforeunload', () => {
  for (const accountId of editing.keys()) void saveNow(accountId)
})
