import { create } from 'zustand'
import { persist } from 'zustand/middleware'

// How an open note is shown, remembered: on light or dark paper (by default in Hubbub's theme), and
// formatted or as its Markdown

export type NotePaper = 'light' | 'dark'

interface NoteViewState {
  /** null: as Hubbub's theme */
  paper: NotePaper | null
  /** The Markdown itself, not formatted */
  markdown: boolean
  set: (patch: Partial<Pick<NoteViewState, 'paper' | 'markdown'>>) => void
}

export const useNoteView = create<NoteViewState>()(
  persist((set) => ({ paper: null, markdown: false, set: (patch) => set(patch) }), {
    name: 'hubbub-note-view',
    version: 1
  })
)
