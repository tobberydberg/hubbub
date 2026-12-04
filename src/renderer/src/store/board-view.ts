import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { EmbedTheme } from '@shared/ipc'

// How whiteboards are shown, remembered: light or dark (by default in Hubbub's theme), whatever theme the
// user chose on the server

interface BoardViewState {
  /** null: as Hubbub's theme */
  theme: EmbedTheme | null
  set: (theme: EmbedTheme | null) => void
}

export const useBoardView = create<BoardViewState>()(
  persist((set) => ({ theme: null, set: (theme) => set({ theme }) }), {
    name: 'hubbub-board-view',
    version: 1
  })
)
