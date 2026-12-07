import { nextcloud } from '@renderer/api/nextcloud'
import { NoteConflict, notes, titleOf, type Note } from '@renderer/api/notes'
import { TalkError } from '@renderer/api/talk'
import { mergeText } from '@renderer/lib/text-merge'
import { setApp, showToast, useApp } from '@renderer/store/app'
import { noteDraft, notesOf, setNoteDraft, updateNotes } from '@renderer/store/notes'
import { showView } from './actions'
import { errorText, isConnectionError } from '@renderer/lib/connection'
import { shouldRetry } from '@renderer/lib/replay-status'
import { afterSave, typingBase, type Typed } from '@renderer/lib/note-editing'
import type { ReplayOutcome } from '@renderer/lib/offline-queue'
import {
  cacheGet,
  cachePut,
  cacheRemove,
  editQueue,
  NeedsConnection,
  nowOrLater,
  pendingChanges,
  queueChange,
  registerReplay,
  serverReachable,
  showingCached,
  type PendingChange
} from './offline'

// Notes in Hubbub, kept in Nextcloud Notes: reading them, writing (saved by itself a moment after you
// stop typing), new notes, favorites, categories and deleting. A note changed elsewhere while you wrote
// isn't overwritten: the changes are merged when they're to different lines, else what you wrote is kept
// as a copy next to it.

const newestFirst = (a: Note, b: Note): number =>
  Number(b.favorite) - Number(a.favorite) || b.modified - a.modified

export async function loadNotes(accountId: string): Promise<void> {
  try {
    if (!serverReachable(accountId)) throw new NeedsConnection('offline')
    const list = await notes(accountId).list()
    showingCached(accountId, 'notes', false)
    void cachePut(accountId, BUCKET, 'list', list)
    void keepNotesAhead(accountId, list)
    updateNotes(accountId, (n) => {
      n.notes = withPendingNotes(list, pendingNotes(accountId)).sort(newestFirst)
      n.error = undefined
    })
  } catch (err) {
    // Offline: the notes as kept on this computer
    const kept =
      err instanceof NeedsConnection || isConnectionError(err)
        ? await cacheGet<Note[]>(accountId, BUCKET, 'list')
        : null
    if (kept) showingCached(accountId, 'notes', true)
    updateNotes(accountId, (n) => {
      if (kept) {
        n.notes = withPendingNotes(kept, pendingNotes(accountId)).sort(newestFirst)
        n.error = undefined
      } else {
        n.notes = n.notes ?? []
        n.error =
          err instanceof NeedsConnection
            ? 'You’re offline, and no notes are kept on this computer yet.'
            : errorText(err)
      }
    })
  }
}

// Kept on this computer to read and write offline: the list, and each note with its text

const BUCKET = 'notes'
const noteKey = (id: number): string => `note/${id}`
/** A note as it was when written in offline */
const baseKey = (id: number): string => `base/${id}`

/** Keeps every note's text on this computer, read again when a note changed (its ETag) */
async function keepNotesAhead(accountId: string, list: Note[]): Promise<void> {
  const etags = (await cacheGet<Record<string, string>>(accountId, BUCKET, 'etags')) ?? {}
  if (list.every((n) => etags[n.id] === n.etag) && Object.keys(etags).length === list.length) return
  try {
    const all = await notes(accountId).listWithText()
    const next: Record<string, string> = {}
    for (const note of all) {
      // Written in offline and not saved yet: kept as it was written on, to merge with
      if (noteDraft(accountId, note.id)) {
        if (etags[note.id]) next[note.id] = etags[note.id]
        continue
      }
      next[note.id] = note.etag
      if (etags[note.id] !== note.etag) await cachePut(accountId, BUCKET, noteKey(note.id), note)
    }
    for (const id of Object.keys(etags))
      if (!(id in next)) void cacheRemove(accountId, BUCKET, noteKey(Number(id)))
    await cachePut(accountId, BUCKET, 'etags', next)
  } catch {
    // Kept as they were: tried again with the next list
  }
}

const keptNote = (accountId: string, id: number): Promise<Note | null> =>
  cacheGet<Note>(accountId, BUCKET, noteKey(id))

/** A note's text as kept on this computer (to write in offline), null when it isn't */
export const keptNoteText = (accountId: string, id: number): Promise<string | null> =>
  keptNote(accountId, id).then((n) => n?.content ?? null)

const pendingNotes = (accountId: string): PendingChange[] =>
  pendingChanges(accountId).filter((c) => c.kind.startsWith('note.'))

interface NoteChangeData {
  id: number
  /** A note made offline, as listed */
  note?: Note
  /** A note made offline: what was sent to make it, when (ms), should its answer not come back */
  sent?: { content: string; category: string; at: number }
  change?: { category?: string; favorite?: boolean }
}

/** The notes as the changes waiting make them: new ones listed, deleted ones gone, favorites and categories */
function withPendingNotes(list: Note[], pending: PendingChange[]): Note[] {
  let out = list
  for (const c of pending) {
    const data = c.data as NoteChangeData
    if (c.kind === 'note.create' && data.note) out = [...out.filter((n) => n.id !== data.id), data.note]
    else if (c.kind === 'note.delete') out = out.filter((n) => n.id !== data.id)
    else if (c.kind === 'note.meta' && data.change) {
      const change = data.change
      out = out.map((n) => (n.id === data.id ? { ...n, ...change } : n))
    }
  }
  return out
}

/** Whether a note was made offline and isn't in Nextcloud yet */
const madeOffline = (id: number): boolean => id < 0

/** Opens a note (saving the one open first); text typed before and not saved yet comes back */
export async function openNote(accountId: string, id: number): Promise<void> {
  await saveNow(accountId)
  await readNote(accountId, id)
}

/** Shows a note as Nextcloud has it (without saving first: also while a save is under way) */
async function readNote(accountId: string, id: number): Promise<void> {
  try {
    const note = await getNote(accountId, id)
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
      if (serverReachable(accountId) && !madeOffline(id))
        showToast('Text you hadn’t saved before is back, and is being saved now')
      void saveNow(accountId)
    } else if (draft && !madeOffline(id)) setNoteDraft(accountId, id, null)
  } catch (err) {
    showToast(`The note couldn’t be opened: ${errorText(err)}`, 'error')
  }
}

/** A note from Nextcloud (kept on this computer then), or as kept when offline */
async function getNote(accountId: string, id: number): Promise<Note> {
  if (madeOffline(id)) {
    const note = notesOf(accountId).notes?.find((n) => n.id === id)
    if (!note) throw new Error('The note is gone')
    return { ...note, content: noteDraft(accountId, id)?.content ?? '' }
  }
  try {
    if (!serverReachable(accountId)) throw new NeedsConnection('offline')
    const note = await notes(accountId).get(id)
    void cachePut(accountId, BUCKET, noteKey(id), note)
    return note
  } catch (err) {
    if (!(err instanceof NeedsConnection) && !isConnectionError(err)) throw err
    const kept = await keptNote(accountId, id)
    if (!kept) throw new Error('This note isn’t kept on this computer. It opens when you’re back online.')
    return kept
  }
}

/** What's typed in the open note and not saved yet: the text, and the version it was typed on */
const editing = new Map<string, Typed>()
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
  // The version this note's typing started on; not the one of another note whose text still waits
  const base = typingBase(editing.get(accountId), id, open.etag)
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
    // Offline (or made offline): kept on this computer, saved when the connection is back
    if (madeOffline(typed.id) || !serverReachable(accountId)) {
      await saveLater(accountId, typed)
      return
    }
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
      // Typed on meanwhile: that is saved next, over this version (another note's typing stays its own)
      const after = afterSave(editing.get(accountId), typed, saved.etag)
      if (after.waiting) editing.set(accountId, after.waiting)
      else editing.delete(accountId)
      if (after.done) setNoteDraft(accountId, typed.id, null)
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
      } else if (isConnectionError(err)) {
        await saveLater(accountId, typed)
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

/** What's typed, kept to save when the connection is back (a note made offline is made with it then) */
async function saveLater(
  accountId: string,
  typed: { id: number; content: string; base: string }
): Promise<void> {
  setNoteDraft(accountId, typed.id, { content: typed.content, etag: typed.base })
  // The version it was written on, to merge with a change made elsewhere meanwhile
  if (!madeOffline(typed.id)) {
    const base = await cacheGet<Note>(accountId, BUCKET, baseKey(typed.id))
    if (base?.etag !== typed.base) {
      const kept = await keptNote(accountId, typed.id)
      if (kept?.etag === typed.base) await cachePut(accountId, BUCKET, baseKey(typed.id), kept)
    }
  }
  updateNotes(accountId, (n) => {
    n.saving = 'offline'
    const i = n.notes?.findIndex((x) => x.id === typed.id) ?? -1
    if (n.notes && i >= 0)
      n.notes[i] = { ...n.notes[i], title: titleOf(typed.content), modified: Math.floor(Date.now() / 1000) }
  })
  if (madeOffline(typed.id)) return
  await queueChange(accountId, {
    target: `note:${typed.id}`,
    kind: 'note.save',
    op: 'update',
    label: `Wrote in “${titleOf(typed.content)}”`,
    base: typed.base,
    data: { id: typed.id } satisfies NoteChangeData
  })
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
  const fields = {
    title: content ? titleOf(content) : 'New note',
    content,
    category: opts.category ?? (filter.kind === 'category' ? filter.name : '')
  }
  try {
    if (serverReachable(accountId)) {
      try {
        const note = await notes(accountId).create(fields)
        await loadNotes(accountId)
        await openNote(accountId, note.id)
        return
      } catch (err) {
        if (!isConnectionError(err)) throw err
      }
    }
    // Offline: a note here now, made in Nextcloud when the connection is back
    const id = -Date.now()
    const note: Note = {
      id,
      etag: '',
      readonly: false,
      modified: Math.floor(Date.now() / 1000),
      title: fields.title,
      category: fields.category,
      favorite: false
    }
    setNoteDraft(accountId, id, { content, etag: '' })
    await queueChange(accountId, {
      target: `note:${id}`,
      kind: 'note.create',
      op: 'create',
      label: `Made “${fields.title}”`,
      data: { id, note } satisfies NoteChangeData
    })
    updateNotes(accountId, (n) => {
      n.notes = [note, ...(n.notes ?? [])]
      n.open = { id, content, etag: '', readonly: false }
      n.saving = 'offline'
    })
  } catch (err) {
    showToast(`No note could be made: ${errorText(err)}`, 'error')
  }
}

export async function setNoteFavorite(accountId: string, note: Note, favorite: boolean): Promise<void> {
  try {
    await changeNote(accountId, note, { favorite })
  } catch (err) {
    showToast(`The note couldn’t be changed: ${errorText(err)}`, 'error')
  }
}

/** A note's favorite or category changed: now, or kept to send when the connection is back */
async function changeNote(
  accountId: string,
  note: Note,
  change: { favorite?: boolean; category?: string }
): Promise<void> {
  const later = await nowOrLater(
    accountId,
    serverReachable(accountId) && !madeOffline(note.id),
    () => notes(accountId).update(note.id, change),
    {
      target: `note:${note.id}`,
      kind: madeOffline(note.id) ? 'note.create' : 'note.meta',
      op: 'update',
      label: `Changed “${note.title}”`,
      data: { id: note.id, change } satisfies NoteChangeData
    },
    (earlier, next) => {
      const e = earlier as NoteChangeData
      const n = next as NoteChangeData
      const merged = { ...e.change, ...n.change }
      return { ...e, change: merged, ...(e.note ? { note: { ...e.note, ...merged } } : {}) }
    }
  )
  if (later)
    updateNotes(accountId, (n) => {
      const i = n.notes?.findIndex((x) => x.id === note.id) ?? -1
      if (n.notes && i >= 0) n.notes[i] = { ...n.notes[i], ...change }
    })
  else await loadNotes(accountId)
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
          await changeNote(accountId, note, { category: category.trim() })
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
            const later = await nowOrLater(
              accountId,
              serverReachable(accountId) && !madeOffline(note.id),
              () => notes(accountId).remove(note.id),
              {
                target: `note:${note.id}`,
                kind: 'note.delete',
                op: 'delete',
                label: `Deleted “${note.title}”`,
                data: { id: note.id } satisfies NoteChangeData
              }
            )
            updateNotes(accountId, (n) => {
              if (n.open?.id === note.id) n.open = null
              if (later) n.notes = n.notes?.filter((x) => x.id !== note.id) ?? null
            })
            if (!later) await loadNotes(accountId)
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

// Changes made offline, sent when the connection is back

async function replayNote(accountId: string, c: PendingChange): Promise<ReplayOutcome> {
  const data = c.data as NoteChangeData
  try {
    if (c.kind === 'note.create') return await replayCreate(accountId, data, c.id)
    if (c.kind === 'note.save') return await replaySave(accountId, data.id, c.base ?? '')
    if (c.kind === 'note.meta' && data.change) await notes(accountId).update(data.id, data.change)
    else if (c.kind === 'note.delete') await notes(accountId).remove(data.id)
    else return { failed: 'Hubbub can’t send this change' }
  } catch (err) {
    if (shouldRetry(err)) throw err
    const gone = err instanceof TalkError && err.status === 404
    if (gone) return c.kind === 'note.delete' ? 'gone' : { conflict: 'It was deleted elsewhere meanwhile.' }
    return { failed: errorText(err) }
  }
  reloadSoon(accountId)
  return 'done'
}

registerReplay('note', replayNote)

const reloads = new Map<string, ReturnType<typeof setTimeout>>()

function reloadSoon(accountId: string): void {
  clearTimeout(reloads.get(accountId))
  reloads.set(
    accountId,
    setTimeout(() => void loadNotes(accountId), 1500)
  )
}

/** What was typed in a note offline: the latest text (in the editor, else as kept), and its version */
function typedOffline(accountId: string, id: number): { content: string; base: string } | null {
  const now = editing.get(accountId)
  if (now?.id === id) return { content: now.content, base: now.base }
  const draft = noteDraft(accountId, id)
  return draft ? { content: draft.content, base: draft.etag } : null
}

/** A note made offline, made in Nextcloud: it takes the id Nextcloud gives it, here and in what waits */
async function replayCreate(
  accountId: string,
  data: NoteChangeData,
  changeId: string
): Promise<ReplayOutcome> {
  const tempId = data.id
  const typed = typedOffline(accountId, tempId)
  const content = typed?.content ?? ''
  const category = data.note?.category ?? ''
  const title = content ? titleOf(content) : (data.note?.title ?? 'New note')
  // A try before may have made it with its answer lost on the way: then that note is it, not made twice
  let found = data.sent ? await madeBefore(accountId, data.sent) : null
  // … with the text as it was then: what was typed since goes on it
  if (found && found.content !== content)
    found = await notes(accountId).update(found.id, { content, title, category }, found.etag)
  const made =
    found ??
    (await (async () => {
      const sent = { content, category, at: Date.now() }
      await editQueue(accountId, (queue) =>
        queue.map((q) => (q.id === changeId ? { ...q, data: { ...(q.data as NoteChangeData), sent } } : q))
      )
      return notes(accountId).create({ title, content, category })
    })())
  if (data.note?.favorite)
    await notes(accountId)
      .update(made.id, { favorite: true })
      .catch(() => undefined)
  const now = editing.get(accountId)
  // Typed on while it was being made: saved next, over this version
  const later = now?.id === tempId && now.content !== content
  if (now?.id === tempId) editing.set(accountId, { ...now, id: made.id, base: made.etag })
  if (!later) editing.delete(accountId)
  setNoteDraft(accountId, tempId, null)
  if (later && now) setNoteDraft(accountId, made.id, { content: now.content, etag: made.etag })
  updateNotes(accountId, (n) => {
    if (n.notes) n.notes = n.notes.map((x) => (x.id === tempId ? { ...made, content: undefined } : x))
    if (n.open?.id === tempId) n.open = { id: made.id, content, etag: made.etag, readonly: false }
    if (!later && n.saving === 'offline') n.saving = 'saved'
  })
  // What waits for the note refers to it by its id now
  await editQueue(accountId, (queue) =>
    queue.map((q) =>
      q.target === `note:${tempId}`
        ? { ...q, target: `note:${made.id}`, data: { ...(q.data as NoteChangeData), id: made.id } }
        : q
    )
  )
  if (later) void saveNow(accountId)
  reloadSoon(accountId)
  return 'done'
}

/** The note an earlier try made from what it sent, if it did: the same text, made since */
async function madeBefore(
  accountId: string,
  sent: NonNullable<NoteChangeData['sent']>
): Promise<Note | null> {
  const list = await notes(accountId).listWithText()
  // A minute's leeway for the server's clock
  const since = Math.floor(sent.at / 1000) - 60
  return (
    list.find(
      (n) => n.content === sent.content && (n.category ?? '') === sent.category && n.modified >= since
    ) ?? null
  )
}

/**
 * Saves what was written offline over the version it was written on. Changed elsewhere meanwhile: the
 * changes are merged when they're to different lines, else what was written is kept as a copy.
 */
async function replaySave(accountId: string, id: number, base: string): Promise<ReplayOutcome> {
  const typed = typedOffline(accountId, id)
  if (!typed) return 'done'
  /** What was written, before it's merged with a change made elsewhere */
  const wrote = typed.content
  const note = notesOf(accountId).notes?.find((x) => x.id === id)
  const saveText = (content: string, etag: string): Promise<Note> =>
    notes(accountId).update(id, { content, title: titleOf(content), category: note?.category }, etag)
  let saved: Note
  try {
    saved = await saveText(typed.content, typed.base || base)
  } catch (err) {
    if (err instanceof TalkError && err.status === 404) {
      // Deleted elsewhere: what was written becomes a note of its own
      const copy = await notes(accountId).create({
        title: titleOf(typed.content),
        content: typed.content,
        category: note?.category
      })
      forgetTyped(accountId, id)
      showToast(
        `A note you wrote in offline was deleted elsewhere. What you wrote is kept as “${copy.title}”.`,
        'error'
      )
      reloadSoon(accountId)
      return 'done'
    }
    if (!(err instanceof NoteConflict)) throw err
    const latest = await notes(accountId).get(id)
    const before = (await cacheGet<Note>(accountId, BUCKET, baseKey(id))) ?? (await keptNote(accountId, id))
    const merged =
      before && before.etag === (typed.base || base)
        ? mergeText(before.content ?? '', typed.content, latest.content ?? '')
        : null
    if (merged === null) {
      const copy = await notes(accountId).create({
        title: `${titleOf(typed.content)} (your version)`,
        content: typed.content,
        category: note?.category
      })
      forgetTyped(accountId, id)
      showToast(
        `“${latest.title}” was changed elsewhere while you were offline. What you wrote is kept as “${copy.title}”.`,
        'error'
      )
      if (notesOf(accountId).open?.id === id) await readNote(accountId, id)
      reloadSoon(accountId)
      return 'done'
    }
    saved = await saveText(merged, latest.etag)
    typed.content = merged
    showToast(`“${latest.title}” was changed elsewhere while you were offline. Both changes are kept.`)
  }
  const now = editing.get(accountId)
  // Typed on while this was saved: that's saved next (what was merged is saved, and isn't typed on)
  if (now?.id === id && now.content !== wrote) now.base = saved.etag
  else forgetTyped(accountId, id)
  void cachePut(accountId, BUCKET, noteKey(id), { ...saved, content: typed.content })
  updateNotes(accountId, (n) => {
    if (n.open?.id === id) {
      n.open.etag = saved.etag
      n.open.content = typed.content
    }
    if (n.saving === 'offline') n.saving = editing.has(accountId) ? 'waiting' : 'saved'
  })
  if (editing.has(accountId)) void saveNow(accountId)
  reloadSoon(accountId)
  return 'done'
}

function forgetTyped(accountId: string, id: number): void {
  if (editing.get(accountId)?.id === id) editing.delete(accountId)
  setNoteDraft(accountId, id, null)
  void cacheRemove(accountId, BUCKET, baseKey(id))
}

// Leaving Hubbub saves what's typed (and it's on this computer anyway)
window.addEventListener('beforeunload', () => {
  for (const accountId of editing.keys()) void saveNow(accountId)
})
