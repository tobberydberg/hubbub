import { create } from 'zustand'
import { askBeforeClose, draftPrint } from '@renderer/lib/mail-close'
import { composeById } from '@renderer/store/mail'
import { composeWorthKeeping } from './mail'

// Closing a message being written with something unsaved in it asks first (lib/mail-close.ts): the
// composer's ×, Esc, and its own window's close button. The question shows in the composer the message is
// in (components/mail/SaveDraftDialog.tsx); `how` says what happens once it's answered with Save draft.

/** The message being asked about, and how it was being closed */
export const useCloseAsk = create<{ id: string | null; how: 'close' | 'window' }>(() => ({
  id: null,
  how: 'close'
}))

/** Whether closing the message now should ask (what its editor holds is taken into it first) */
export function askBeforeClosing(id: string): boolean {
  const worth = composeWorthKeeping(id)
  const c = composeById(id)
  if (!c || c.sending) return false
  return askBeforeClose(c, draftPrint(c), worth)
}

/** Asks about closing the message (`how`: with × or Esc, or by closing its window) */
export const askClose = (id: string, how: 'close' | 'window'): void => useCloseAsk.setState({ id, how })

export const endCloseAsk = (): void => useCloseAsk.setState({ id: null })
