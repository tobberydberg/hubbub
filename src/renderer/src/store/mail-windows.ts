import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import type { OpenConversation } from './mail'

// Messages read in windows of their own (double-click in Mail's list, or any opening when Settings → Mail →
// Reading → Where the message shows is Off): each window's conversation, read and kept apart from the one
// open in Mail's reader.

export interface MessageWindow {
  id: string
  /** The Hubbub server it's on */
  accountId: string
  /** The folder it was opened from (account and folder id): what Archive and Delete act on */
  account: string
  folder: string
  open: OpenConversation
  /** Raised to bring the window to the front again */
  focus: number
}

export const useMailWindows = create<{ windows: MessageWindow[] }>()(immer(() => ({ windows: [] })))

export function updateMailWindow(id: string, fn: (w: MessageWindow) => void): void {
  useMailWindows.setState((s) => {
    const w = s.windows.find((x) => x.id === id)
    if (w) fn(w)
  })
}

export const mailWindow = (id: string): MessageWindow | undefined =>
  useMailWindows.getState().windows.find((w) => w.id === id)
