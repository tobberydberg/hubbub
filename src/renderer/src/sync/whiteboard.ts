import { t } from '@renderer/i18n'
import { nextcloud } from '@renderer/api/nextcloud'
import { talk } from '@renderer/api/talk'
import { newReferenceId } from '@renderer/lib/messages'
import { placeRhsIn, setApp, showToast, useApp, type Whiteboard } from '@renderer/store/app'
import { filesOf } from '@renderer/store/files'
import { showBoardInCall } from '@renderer/calls/call'
import { updateCall, useCall } from '@renderer/store/call'
import { reloadFiles } from './file-browser'
import { fileLink, openInNextcloud } from './files'

// Whiteboards (Nextcloud Whiteboard): drawn in Nextcloud's own editor, which Hubbub shows inside its
// window, on a call's stage for everyone in the call, or in a window of its own.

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

/**
 * The page of a whiteboard for inside Hubbub: Whiteboard's editor alone (as the mobile apps open it, without
 * Files around it), else the file's page in Files
 */
export async function whiteboardPage(accountId: string, fileId: string): Promise<string> {
  try {
    return await nextcloud(accountId).directEditing('/', 'whiteboard', fileId)
  } catch {
    return fileLink(accountId, fileId)
  }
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
  opts: {
    folder?: string
    shareIn?: string
    /** Said with it in the conversation */
    caption?: string
    open?: (board: Whiteboard) => void
  } = {}
): void {
  const place = filesOf(accountId).place
  const folder = opts.folder ?? (place.kind === 'folder' ? place.path : '/')
  const initial = t('notices:whiteboard.defaultName')
  setApp({
    modal: {
      type: 'ask-name',
      title: t('notices:whiteboard.newTitle'),
      placeholder: t('notices:whiteboard.namePlaceholder'),
      confirmLabel: t('common:actions.create'),
      initial,
      selectTo: initial.length,
      onSubmit: async (name) => {
        if (/[/\\]/.test(name)) {
          showToast(t('notices:files.badName'), 'error')
          return false
        }
        const file = `${name.replace(/\.whiteboard$/i, '')}.whiteboard`
        try {
          const made = await nextcloud(accountId).createFile(`${folder.replace(/\/+$/, '')}/${file}`)
          const board = { fileId: String(made.fileid), name: made.basename, path: made.filename }
          if (opts.shareIn)
            await talk(accountId).shareFile(
              opts.shareIn,
              made.filename,
              newReferenceId(),
              opts.caption ? { caption: opts.caption } : {}
            )
          void reloadFiles(accountId)
          ;(opts.open ?? ((b) => openWhiteboard(accountId, b)))(board)
        } catch (err) {
          showToast(t('notices:whiteboard.makeFailed', { error: errorText(err) }), 'error')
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

/**
 * Puts a whiteboard on the stage of the call you're in, for everyone in it who uses Hubbub, or takes it
 * away (null); the stage is shown when it's put there
 */
export function showWhiteboardInCall(board: Whiteboard | null): void {
  const call = useCall.getState().active
  if (!call) return
  showBoardInCall(board)
  if (board && !call.poppedOut) updateCall((c) => void (c.expanded = true))
}

/** With a whiteboard and a shared screen both in the call: which of them your stage shows (letting go of a pin) */
export function showOnStage(which: 'board' | 'screen'): void {
  updateCall((c) => {
    c.stageShows = which
    c.pinned = null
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
  const inCall = useCall.getState().active
  const call = inCall?.accountId === accountId && inCall.token === token
  newWhiteboard(accountId, {
    folder,
    shareIn: token,
    // For those in the call without Hubbub (Talk on the web, the phone apps): the board to open
    caption: call ? 'A whiteboard for the call: open it to draw along' : undefined,
    open: (board) => openSharedWhiteboard(accountId, token, board)
  })
}
