// A message on its way out, between "Send" and the server having it: for a few seconds it can still be
// taken back (Undo), then it's handed over. Until then it used to live only in the window's memory, so
// quitting Hubbub in that moment lost it. It's now also kept on this computer, with a note of how far it
// got, and picked up when Hubbub starts again.

/** How far a message got: still in its Undo time, being handed to the server, or come back to be written on */
export type UnsentState = 'waiting' | 'handed' | 'returned'

/** The note kept for each such message (the message itself is kept beside it, by `id`) */
export interface UnsentNote {
  accountId: string
  id: string
  state: UnsentState
}

const valid = (n: unknown): n is UnsentNote => {
  const x = n as UnsentNote | null
  return (
    !!x &&
    typeof x.accountId === 'string' &&
    typeof x.id === 'string' &&
    (x.state === 'waiting' || x.state === 'handed' || x.state === 'returned')
  )
}

/** The notes as kept (text), read; nothing for anything unreadable */
export function readNotes(text: string | null): UnsentNote[] {
  try {
    const list = JSON.parse(text ?? '[]') as unknown
    return Array.isArray(list) ? list.filter(valid) : []
  } catch {
    return []
  }
}

/** The notes with this message at this state (added when new) */
export const withNote = (notes: UnsentNote[], note: UnsentNote): UnsentNote[] => [
  ...notes.filter((n) => n.id !== note.id),
  note
]

export const withoutNote = (notes: UnsentNote[], id: string): UnsentNote[] => notes.filter((n) => n.id !== id)

/**
 * What to do with a message found when Hubbub starts again:
 * - `send`: it was in its Undo time and wasn't taken back, so it's sent (through the Outbox);
 * - `ask`: it was being handed to the server, which may have it: it's shown again, saying so, unless
 *   it's found in Sent;
 * - `write`: it had come back to be written on (taken back, or not sent): it's shown again.
 */
export const onRestart = (state: UnsentState): 'send' | 'ask' | 'write' =>
  state === 'waiting' ? 'send' : state === 'handed' ? 'ask' : 'write'
