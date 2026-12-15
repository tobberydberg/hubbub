import { writtenPrint, type SaveState, type WrittenParts } from './mail-draft'

// Closing a message being written (×, Esc, or its own window's close button) asks whether to save it as a
// draft or throw it away, but only when there is something written that isn't saved yet. What the draft
// on the server holds is known by a print of it taken when it was saved (`savedPrint`); a message that
// says the same now has nothing unsaved, even when it was written on and changed back since.

/** A print of everything a draft holds: what's written, and (with formatting) how it looks */
export function draftPrint(c: WrittenParts & { startHtml: string; plain: boolean }): string {
  return JSON.stringify([writtenPrint(c), c.plain ? '' : c.startHtml])
}

/**
 * Whether closing asks first. `worth`: whether it has anything worth keeping (see worthKeeping): an empty
 * message, or one nothing was written in since it opened, just closes. Saved and not changed since: it's
 * in Drafts already. Changed since (or never saved, or the save failed): asks, unless it says just what the
 * saved draft says.
 */
export function askBeforeClose(
  c: { saved: SaveState; savedPrint?: string },
  print: string,
  worth: boolean
): boolean {
  if (!worth) return false
  if (c.saved === 'new' || c.saved === 'saved') return false
  return c.savedPrint !== print
}

/** What the dialog says: whose reply or forward it is, or a new message */
export function closeKind(c: {
  answers?: unknown
  forwards?: unknown[]
  to: { name?: string; email: string }[]
}): { kind: 'reply' | 'forward' | 'new'; name: string } {
  const first = c.to[0]
  const name = first ? first.name || first.email : ''
  if (c.answers) return { kind: 'reply', name }
  if (c.forwards?.length) return { kind: 'forward', name }
  return { kind: 'new', name }
}
