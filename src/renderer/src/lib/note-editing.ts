// What's typed in a note and not saved yet: which version of the note it's saved over. One note is
// typed in at a time, but the text of the one before can still be waiting (its save failed, or is under
// way) when the next is opened, and must not lend the next one its version.

export interface Typed {
  id: number
  content: string
  /** The version (ETag) it was typed on */
  base: string
}

/**
 * The version typing in a note is saved over: the one its own earlier typing was on, else the one
 * that's open. Never another note's (the server would take that for a change made elsewhere).
 */
export const typingBase = (waiting: Typed | undefined, id: number, openEtag: string): string =>
  waiting?.id === id ? waiting.base : openEtag

/**
 * What's waiting once `sent` was saved as version `etag`: typed on meanwhile in the same note, that's
 * saved next, over the new version; another note's typing stays as it is; else nothing waits. `done`:
 * the saved note has nothing left to save (its draft can go).
 */
export function afterSave(
  waiting: Typed | undefined,
  sent: Typed,
  etag: string
): { waiting: Typed | undefined; done: boolean } {
  if (!waiting) return { waiting: undefined, done: true }
  if (waiting.id !== sent.id) return { waiting, done: true }
  if (waiting.content !== sent.content) return { waiting: { ...waiting, base: etag }, done: false }
  return { waiting: undefined, done: true }
}
