import { useEffect, useState } from 'react'
import { useCall } from '@renderer/store/call'
import { textEditorUrl } from '@renderer/sync/notes'
import { EmbeddedPage } from '../common/EmbeddedPage'

// A note in Nextcloud Text's own editor, inside Hubbub's window: Markdown formats as you type, and
// everyone who has the note open (here, on the web or in Nextcloud Notes) writes together live. Notes and
// the meeting hub show their notes in it; where the server has no Text, they keep their plain editor.

/** A note of yours, or a file shared with you (its path in your files) */
export type NoteFile = { noteId: number } | { path: string }

/**
 * Text's editor for a note: its page, undefined while it's asked for, null when there is none (no Text
 * on the server, or the page didn't load: `failed`)
 */
export function useTextEditor(
  accountId: string,
  file: NoteFile | null,
  /** Done first (a note renamed after its first line, which Text can't do while it's open) */
  prepare?: () => Promise<void>
): { url: string | null | undefined; failed: () => void } {
  const [url, setUrl] = useState<string | null | undefined>(undefined)
  // The page of a whiteboard on the call's stage is the one shown inside the window then
  const boardInCall = useCall((s) => !!s.active?.whiteboard)
  const key = !file ? '' : 'path' in file ? `path:${file.path}` : `note:${file.noteId}`
  useEffect(() => {
    if (!file) return
    if (boardInCall) return setUrl(null)
    let current = true
    setUrl(undefined)
    void (prepare?.() ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => textEditorUrl(accountId, file))
      .then((u) => current && setUrl(u))
    return () => {
      current = false
    }
    // The file, by what it is
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, key, boardInCall])
  return { url, failed: () => setUrl(null) }
}

export function TextEditor({
  accountId,
  url,
  className,
  clipTo,
  onError
}: {
  accountId: string
  url: string
  className?: string
  /** The scrolling part it's in */
  clipTo?: string
  onError: () => void
}) {
  return (
    <EmbeddedPage
      className={`text-editor${className ? ` ${className}` : ''}`}
      accountId={accountId}
      url={url}
      clipTo={clipTo}
      onError={onError}
    />
  )
}
