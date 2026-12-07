import { RoomType, type ChatMessage, type Room } from '@shared/talk-types'
import { talk } from '@renderer/api/talk'
import { t } from '@renderer/i18n'
import { newReferenceId, toPlainText } from '@renderer/lib/messages'
import { chatKey, hasFeature, setApp, showToast, useApp } from '@renderer/store/app'
import { openDirectMessage, sendMessage } from './actions'

// Passing a message on, as Talk on the web does: forwarding it to another conversation, keeping it in
// Note to self, and answering its author privately. Files are shared again (they're in your files
// once they were shared with you); mentions become plain names, so nobody is notified in the other
// conversation.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** The message's text without its files; empty for a file without a caption */
function textOf(msg: ChatMessage): string {
  const params = Array.isArray(msg.messageParameters) ? {} : msg.messageParameters
  const withoutFiles = {
    ...msg,
    message: msg.message.replace(/\{(file\d*)\}/g, (w, k: string) => (params[k]?.type === 'file' ? '' : w))
  }
  return toPlainText(withoutFiles)
}

/** Paths of the files in a message, in the user's own files */
function filesOf(msg: ChatMessage): string[] {
  const params = Array.isArray(msg.messageParameters) ? {} : msg.messageParameters
  return Object.values(params).flatMap((p) =>
    p.type === 'file' && typeof p.path === 'string' ? [`/${p.path.replace(/^\/+/, '')}`] : []
  )
}

/** Forwards a message into another conversation; resolves with whether it arrived */
export async function forwardMessage(accountId: string, msg: ChatMessage, toToken: string): Promise<boolean> {
  const a = useApp.getState().accounts[accountId]
  const text = textOf(msg)
  const files = filesOf(msg)
  try {
    if (files.length) {
      const captions = hasFeature(a, 'media-caption')
      for (const [i, path] of files.entries()) {
        const caption = i === files.length - 1 && captions && text ? { caption: text } : {}
        await talk(accountId).shareFile(toToken, path, newReferenceId(), caption)
      }
      if (text && !captions) await sendMessage(accountId, toToken, text)
    } else if (text) {
      await sendMessage(accountId, toToken, text)
    } else {
      throw new Error(t('notices:forward.nothing'))
    }
    return true
  } catch (err) {
    showToast(t('notices:forward.failed', { error: errorText(err) }), 'error')
    return false
  }
}

/** The user's Note to self conversation, created by Talk when there is none yet */
export async function noteToSelfToken(accountId: string): Promise<string> {
  const rooms = Object.values(useApp.getState().accounts[accountId]?.rooms ?? {})
  const existing = rooms.find((r) => r.type === RoomType.NoteToSelf)
  if (existing) return existing.token
  const room = await talk(accountId).noteToSelf()
  return room.token
}

export async function saveToNoteToSelf(accountId: string, msg: ChatMessage): Promise<void> {
  try {
    const token = await noteToSelfToken(accountId)
    if (await forwardMessage(accountId, msg, token)) showToast(t('notices:forward.savedToNoteToSelf'))
  } catch (err) {
    showToast(t('notices:forward.notSaved', { error: errorText(err) }), 'error')
  }
}

/** Whether a message can be answered privately: someone else's, on this server, in a group conversation */
export function canReplyPrivately(
  room: Room | undefined,
  msg: ChatMessage,
  selfId: string | undefined
): boolean {
  return (
    !!room &&
    room.type !== RoomType.OneToOne &&
    room.type !== RoomType.NoteToSelf &&
    msg.actorType === 'users' &&
    msg.actorId !== selfId
  )
}

/** Opens the direct message with the author, with the message quoted in the box */
export async function replyPrivately(accountId: string, msg: ChatMessage): Promise<void> {
  try {
    const token = await openDirectMessage(accountId, msg.actorId)
    const quote = toPlainText(msg)
      .split('\n')
      .slice(0, 6)
      .map((l) => `> ${l}`)
      .join('\n')
    setApp((s) => {
      const key = chatKey(accountId, token)
      s.drafts[key] = `${quote}\n\n${s.drafts[key] ?? ''}`
    })
  } catch (err) {
    showToast(t('notices:forward.conversationNotOpened', { error: errorText(err) }), 'error')
  }
}
