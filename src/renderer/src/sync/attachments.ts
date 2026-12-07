import { talk } from '@renderer/api/talk'
import { t } from '@renderer/i18n'
import { setApp, showToast, useApp } from '@renderer/store/app'
import {
  attachFiles,
  filesOf,
  findAttachment,
  patchUpload,
  releaseAttachments,
  removeAttachment,
  restoreAttachments,
  setWaiting,
  takeAttachments,
  useAttachments
} from '@renderer/store/attachments'
import { cancelUpload } from '@renderer/store/uploads'
import { postFiles, sendMessage, type PostFilesOptions } from './actions'

// Files from this computer go up as soon as they're added to a message box (picked, dropped or pasted),
// into the place Talk uses: the conversation's draft folder in the user's Talk folder, which isn't shared
// until the message is sent (on servers without it, the Talk folder itself). Sending waits only for what
// is still on its way, then shares the files with the text.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** The uploads under way, by the waiting file's id: settle when it's up, failed or stopped */
const running = new Map<string, Promise<void>>()
/** Waiting files by their upload's id, for its progress */
const byUpload = new Map<string, string>()
let listening = false

function listen(): void {
  if (listening) return
  listening = true
  window.hubbub.onUploadProgress(({ id, sent, total }) => {
    const fileId = byUpload.get(id)
    if (fileId) patchUpload(fileId, { sent, total })
  })
}

/** Takes away a file uploaded for a message that wasn't sent (to the trash, as Files does) */
function discardUploaded(accountId: string, path: string): void {
  void window.hubbub.filesChange(accountId, { kind: 'delete', path }).catch(() => undefined)
}

/** Adds files from this computer to a message box, and starts uploading them */
export function addFiles(accountId: string, token: string, draftKey: string, files: File[]): void {
  for (const f of attachFiles(draftKey, files)) void uploadNow(accountId, token, f.id)
}

/** Uploads a waiting file (again, after it failed) */
export function uploadNow(accountId: string, token: string, id: string): Promise<void> {
  const busy = running.get(id)
  if (busy) return busy
  const done = upload(accountId, token, id).finally(() => running.delete(id))
  running.set(id, done)
  return done
}

async function upload(accountId: string, token: string, id: string): Promise<void> {
  const file = findAttachment(id)?.file.file
  if (!file) return
  listen()
  const uploadId = crypto.randomUUID()
  byUpload.set(uploadId, id)
  patchUpload(id, { state: 'uploading', sent: 0, total: file.size, uploadId, error: undefined })
  try {
    const caps = useApp.getState().accounts[accountId]?.caps
    if (!caps) throw new Error(t('notices:attachments.notConnected'))
    const draft = !!caps.config.attachments?.['conversation-subfolders']
    let remotePath: string
    if (draft) {
      // Under a name of its own: Talk gives it the file's name when it's sent
      const { folder } = await talk(accountId).attachmentFolder(token, [file.name])
      remotePath = `${folder.replace(/\/+$/, '')}/${crypto.randomUUID()}-${file.name}`
    } else {
      remotePath = `${(caps.config.attachments?.folder || '/Talk').replace(/\/+$/, '')}/${file.name}`
    }
    // Taken away meanwhile
    if (!findAttachment(id)) return
    const res = await window.hubbub.upload({
      accountId,
      remotePath,
      data: await file.arrayBuffer(),
      contentType: file.type,
      uploadId
    })
    if (res.cancelled) return
    if (!res.ok) throw new Error(res.error || `HTTP ${res.status}`)
    if (!findAttachment(id)) return discardUploaded(accountId, res.path)
    patchUpload(id, {
      state: 'done',
      sent: file.size,
      total: file.size,
      path: res.path,
      draft,
      uploadId: undefined
    })
  } catch (err) {
    patchUpload(id, { state: 'failed', error: errorText(err), uploadId: undefined })
  } finally {
    byUpload.delete(uploadId)
  }
}

/** Takes a file out of its message box: its upload stops, or what was uploaded is taken away */
export function removeFile(accountId: string, draftKey: string, id: string): void {
  const f = filesOf(draftKey).find((x) => x.id === id)
  removeAttachment(draftKey, id)
  const up = f?.upload
  if (up?.state === 'uploading' && up.uploadId) void cancelUpload(up.uploadId)
  else if (up?.state === 'done' && up.path) discardUploaded(accountId, up.path)
}

/** Takes all the files out of a message box (its draft discarded), and what was uploaded for them */
export function discardFiles(accountId: string, draftKey: string): void {
  for (const f of filesOf(draftKey)) removeFile(accountId, draftKey, f.id)
}

/** Discards the files waiting for conversations the server no longer has for you (left, deleted) */
export function discardGoneDrafts(accountId: string, rooms: Record<string, unknown>): void {
  const prefix = `${accountId}/`
  for (const draftKey of Object.keys(useAttachments.getState().byDraft)) {
    if (!draftKey.startsWith(prefix)) continue
    const token = draftKey.slice(prefix.length).split('#')[0]
    if (!rooms[token]) discardFiles(accountId, draftKey)
  }
}

/** Sends the message box's files with the text: once the uploads still on their way are done */
export async function sendFiles(
  accountId: string,
  token: string,
  draftKey: string,
  opts: PostFilesOptions
): Promise<void> {
  const wait = { caption: opts.caption }
  setWaiting(draftKey, wait)
  for (;;) {
    const busy = filesOf(draftKey)
      .filter((f) => f.upload?.state === 'uploading')
      .map((f) => running.get(f.id))
      .filter((p): p is Promise<void> => !!p)
    if (!busy.length) break
    await Promise.all(busy)
  }
  // Stopped waiting (Cancel): the text is back in the box
  if (useAttachments.getState().waiting[draftKey] !== wait) return
  setWaiting(draftKey, null)
  const failed = filesOf(draftKey).filter((f) => f.upload && f.upload.state !== 'done')
  if (failed.length) {
    putBack(draftKey, opts.caption)
    showToast(t('notices:attachments.notUploaded', { name: failed[0].name }), 'error')
    return
  }
  const files = takeAttachments(draftKey)
  if (!files.length) {
    // All taken away while waiting: the text alone
    if (opts.caption) await sendMessage(accountId, token, opts.caption, opts)
    return
  }
  const res = await postFiles(accountId, token, files, opts)
  // What couldn't be sent comes back into the box, to try again
  restoreAttachments(draftKey, res.failed)
  releaseAttachments(files.filter((f) => !res.failed.includes(f)))
  if (!res.textSent) putBack(draftKey, opts.caption)
}

/** Stops waiting to send: the files stay in the box, and the text comes back */
export function stopWaiting(draftKey: string): void {
  const wait = useAttachments.getState().waiting[draftKey]
  if (!wait) return
  setWaiting(draftKey, null)
  putBack(draftKey, wait.caption)
}

function putBack(draftKey: string, caption: string | undefined): void {
  if (!caption || useApp.getState().drafts[draftKey]) return
  setApp((s) => void (s.drafts[draftKey] = caption))
}
