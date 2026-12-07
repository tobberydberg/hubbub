import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import type { Note } from '@renderer/api/notes'
import { readStoredMap, withStrings } from '@renderer/lib/stored-state'

// What Notes shows for each server: the notes (without their text), which ones (all, favorites, a
// category), and the note open with its text.

export type NotesFilter = { kind: 'all' } | { kind: 'favorites' } | { kind: 'category'; name: string }

export interface NotesAccount {
  notes: Note[] | null
  error?: string
  filter: NotesFilter
  /** The note open, and its text as last read from or saved to Nextcloud */
  open: { id: number; content: string; etag: string; readonly: boolean } | null
  /** Saving: what the editor shows next to the note */
  saving: 'saved' | 'saving' | 'waiting' | 'failed' | 'offline'
}

export const useNotes = create<{ accounts: Record<string, NotesAccount> }>()(immer(() => ({ accounts: {} })))

const fresh = (): NotesAccount => ({ notes: null, filter: { kind: 'all' }, open: null, saving: 'saved' })

export const notesOf = (accountId: string): NotesAccount => useNotes.getState().accounts[accountId] ?? fresh()

export function updateNotes(accountId: string, fn: (n: NotesAccount) => void): void {
  useNotes.setState((s) => {
    s.accounts[accountId] ??= fresh()
    fn(s.accounts[accountId])
  })
}

// Text typed but not saved yet, kept on this computer until it is: it survives being offline and
// restarting Hubbub

const DRAFTS_KEY = 'hubbub-note-drafts'

export interface NoteDraft {
  content: string
  /** The version the text was typed on */
  etag: string
}

function readDrafts(): Record<string, NoteDraft> {
  try {
    return readStoredMap(DRAFTS_KEY, withStrings('content', 'etag'))
  } catch {
    return {}
  }
}

export const noteDraft = (accountId: string, id: number): NoteDraft | undefined =>
  readDrafts()[`${accountId}/${id}`]

export function setNoteDraft(accountId: string, id: number, draft: NoteDraft | null): void {
  const all = readDrafts()
  if (draft) all[`${accountId}/${id}`] = draft
  else delete all[`${accountId}/${id}`]
  try {
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(all))
  } catch {
    // Storage full or off: the text is still in the editor
  }
}
