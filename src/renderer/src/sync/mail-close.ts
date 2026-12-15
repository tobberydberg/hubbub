import { create } from 'zustand'
import { askBeforeClose, draftPrint } from '@renderer/lib/mail-close'
import { composeById } from '@renderer/store/mail'
import { closeCompose, composeWorthKeeping, discardCompose } from './mail'

// Closing a message being written with something unsaved in it asks first (lib/mail-close.ts): the
// composer's ×, Esc, its own window's close button, and the × on its bar at the bottom of Mail. The
// question shows in the composer the message is in, or over Mail for a bar
// (components/mail/SaveDraftDialog.tsx); `how` says what happens once it's answered with Save draft.

/** How a message was being closed: with × or Esc, by closing its window, or with × on its bar */
export type CloseHow = 'close' | 'window' | 'bar'

/** The message being asked about, and how it was being closed */
export const useCloseAsk = create<{ id: string | null; how: CloseHow }>(() => ({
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

/** Asks about closing the message (`how`: with × or Esc, by closing its window, or from its bar) */
export const askClose = (id: string, how: CloseHow): void => useCloseAsk.setState({ id, how })

export const endCloseAsk = (): void => useCloseAsk.setState({ id: null })

/** × on a message's bar at the bottom of Mail: asks first when something in it isn't saved, as × does */
export function closeFromBar(id: string): void {
  if (askBeforeClosing(id)) askClose(id, 'bar')
  else void closeCompose('save', id)
}

/** The answer to "Save this draft?" asked from a bar: Cancel leaves the bar as it was */
export function answerBar(how: 'cancel' | 'discard' | 'save'): void {
  const { id, how: by } = useCloseAsk.getState()
  if (!id || by !== 'bar') return
  endCloseAsk()
  if (how === 'discard') discardCompose(id)
  else if (how === 'save') void closeCompose('save', id)
}
