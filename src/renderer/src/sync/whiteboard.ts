import { nextcloud } from '@renderer/api/nextcloud'
import { talk } from '@renderer/api/talk'
import { newReferenceId } from '@renderer/lib/messages'
import { placeRhsIn, setApp, showToast, useApp, type Whiteboard } from '@renderer/store/app'
import { filesOf } from '@renderer/store/files'
import { updateCall, useCall } from '@renderer/store/call'
import { reloadFiles } from './file-browser'
import { fileLink, openInNextcloud } from './files'

// Whiteboards (Nextcloud Whiteboard): drawn in Nextcloud's own editor, which Hubbub shows inside its
// window, beside a call, or in a window of its own.

export const WHITEBOARD_MIME = 'application/vnd.excalidraw+json'

export const isWhiteboard = (f: { name: string; mime?: string }): boolean =>
  f.mime === WHITEBOARD_MIME || f.name.toLowerCase().endsWith('.whiteboard')

/** Shows a whiteboard in the middle of Hubbub's window */
export function openWhiteboard(accountId: string, board: Whiteboard): void {
  setApp((s) => {
    const a = s.accounts[accountId]
    if (!a) return
    s.activeAccountId = accountId
    a.whiteboard = board
    a.view = 'whiteboard'
    placeRhsIn(s)
    s.rhs = null
  })
}

/** The whiteboard in a window of its own (Nextcloud's page) */
export function openWhiteboardWindow(accountId: string, fileId: string): void {
  openInNextcloud(accountId, fileLink(accountId, fileId))
}

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/**
 * A new whiteboard you name: made in the folder Files shows (or `folder`), then opened. With `shareIn` it
 * is shared in that conversation too, so everyone there can draw on it.
 */
export function newWhiteboard(
  accountId: string,
  opts: { folder?: string; shareIn?: string; open?: (board: Whiteboard) => void } = {}
): void {
  const place = filesOf(accountId).place
  const folder = opts.folder ?? (place.kind === 'folder' ? place.path : '/')
  setApp({
    modal: {
      type: 'ask-name',
      title: 'New whiteboard',
      placeholder: 'Whiteboard name',
      confirmLabel: 'Create',
      initial: 'Whiteboard',
      selectTo: 'Whiteboard'.length,
      onSubmit: async (name) => {
        if (/[/\\]/.test(name)) {
          showToast('A name can’t contain / or \\', 'error')
          return false
        }
        const file = `${name.replace(/\.whiteboard$/i, '')}.whiteboard`
        try {
          const made = await nextcloud(accountId).createFile(`${folder.replace(/\/+$/, '')}/${file}`)
          const board = { fileId: String(made.fileid), name: made.basename, path: made.filename }
          if (opts.shareIn) await talk(accountId).shareFile(opts.shareIn, made.filename, newReferenceId(), {})
          void reloadFiles(accountId)
          ;(opts.open ?? ((b) => openWhiteboard(accountId, b)))(board)
        } catch (err) {
          showToast(`The whiteboard couldn’t be made: ${errorText(err)}`, 'error')
          return false
        }
      }
    }
  })
}

/** The whiteboards shared in a conversation, newest first */
export async function whiteboardsIn(accountId: string, token: string): Promise<Whiteboard[]> {
  const items = await talk(accountId).sharedItems(token, 'file', undefined, 100)
  const boards: Whiteboard[] = []
  for (const m of items) {
    const f =
      m.messageParameters && !Array.isArray(m.messageParameters) ? m.messageParameters.file : undefined
    if (!f || !isWhiteboard({ name: f.name, mime: f.mimetype })) continue
    if (boards.some((b) => b.fileId === f.id)) continue
    boards.push({ fileId: f.id, name: f.name, path: typeof f.path === 'string' ? f.path : undefined })
  }
  return boards
}

/** Shows a whiteboard on the stage of the call you're in (in a window of its own when the call is popped out) */
export function showWhiteboardInCall(board: Whiteboard | null): void {
  const call = useCall.getState().active
  if (!call) return
  if (board && call.poppedOut) return openWhiteboardWindow(call.accountId, board.fileId)
  updateCall((c) => {
    c.whiteboard = board
    if (board) c.expanded = true
  })
}

/**
 * Opens a whiteboard shared in a conversation: on the call's stage when you're in that conversation's
 * call, else in the middle of Hubbub's window
 */
export function openSharedWhiteboard(accountId: string, token: string, board: Whiteboard): void {
  const call = useCall.getState().active
  if (call && call.accountId === accountId && call.token === token) return showWhiteboardInCall(board)
  openWhiteboard(accountId, board)
}

/** A new whiteboard for a conversation: shared there, and shown (on the call's stage when you're in its call) */
export function newWhiteboardIn(accountId: string, token: string): void {
  // In Talk's folder for what's shared in conversations, as an upload from the chat would be
  const folder = useApp.getState().accounts[accountId]?.caps?.config.attachments?.folder || '/'
  newWhiteboard(accountId, {
    folder,
    shareIn: token,
    open: (board) => openSharedWhiteboard(accountId, token, board)
  })
}
