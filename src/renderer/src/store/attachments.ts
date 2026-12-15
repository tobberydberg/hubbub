import { create } from 'zustand'
import type { OutboxCopy } from '@shared/ipc'
import { t } from '@renderer/i18n'
import { listOf, readStoredMap, withStrings } from '@renderer/lib/stored-state'

// Files waiting in a message box until the message is sent, as in Mattermost: from this computer
// (uploaded as soon as they're added, see sync/attachments.ts) or already in Nextcloud (shared when sent).
// Kept per draft, so they stay when you switch conversations; uploaded ones also across restarts, and so
// do those added without a connection, whose copy waits on this computer (see sync/chat-outbox.ts).

export interface FileUpload {
  /** `waiting`: for the connection, as a copy kept on this computer */
  state: 'uploading' | 'done' | 'failed' | 'waiting'
  sent: number
  total: number
  /** Where it went, once there */
  path?: string
  /** Into the conversation's draft folder, for Talk's attachment API (else into Talk's folder, shared) */
  draft?: boolean
  error?: string
  /** While under way: to follow and stop it */
  uploadId?: string
}

export interface PendingFile {
  id: string
  name: string
  size?: number
  mime?: string
  /** From this computer */
  file?: File
  /** From this computer without a connection: the copy kept of it, uploaded when the connection is back */
  copy?: OutboxCopy
  /** Already in Nextcloud: its path in the user's files */
  path?: string
  /** For Nextcloud's preview of a file already there */
  fileId?: string
  /** An image from this computer, to show before it's sent (an object URL) */
  preview?: string
  /** From this computer: on its way to Nextcloud, or there */
  upload?: FileUpload
}

interface AttachmentStore {
  byDraft: Record<string, PendingFile[]>
  /** Message boxes whose message waits for its files to be uploaded, with its text */
  waiting: Record<string, { caption?: string }>
}

export const useAttachments = create<AttachmentStore>(() => ({ byDraft: {}, waiting: {} }))

export const NO_FILES: PendingFile[] = []

const set = (draftKey: string, files: PendingFile[]): void =>
  useAttachments.setState((s) => {
    const byDraft = { ...s.byDraft }
    if (files.length) byDraft[draftKey] = files
    else delete byDraft[draftKey]
    return { byDraft }
  })

export const filesOf = (draftKey: string): PendingFile[] =>
  useAttachments.getState().byDraft[draftKey] ?? NO_FILES

/** A file waiting in any message box, by its id */
export function findAttachment(id: string): { draftKey: string; file: PendingFile } | undefined {
  for (const [draftKey, files] of Object.entries(useAttachments.getState().byDraft)) {
    const file = files.find((f) => f.id === id)
    if (file) return { draftKey, file }
  }
  return undefined
}

/** Changes a waiting file's upload, wherever it waits */
export function patchUpload(id: string, change: Partial<FileUpload>): void {
  const found = findAttachment(id)
  if (!found) return
  set(
    found.draftKey,
    filesOf(found.draftKey).map((f) =>
      f.id === id
        ? { ...f, upload: { ...(f.upload ?? { state: 'uploading', sent: 0, total: 0 }), ...change } }
        : f
    )
  )
}

/** Changes a waiting file itself, wherever it waits (its copy) */
export function patchAttachment(id: string, change: Partial<Pick<PendingFile, 'copy' | 'upload'>>): void {
  const found = findAttachment(id)
  if (!found) return
  set(
    found.draftKey,
    filesOf(found.draftKey).map((f) => (f.id === id ? { ...f, ...change } : f))
  )
}

/** A pasted screenshot is called image.png; a name with the time tells them apart */
function nameOf(file: File): string {
  if (!/^image\.(png|jpe?g|gif|webp)$/i.test(file.name)) return file.name
  const d = new Date()
  const pad = (n: number): string => String(n).padStart(2, '0')
  const ext = file.name.split('.').pop()
  const when = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}`
  return `${t('notices:attachments.pastedImage', { when })}.${ext}`
}

/** Adds files from this computer to a message box (sync/attachments.ts uploads them) */
export function attachFiles(draftKey: string, files: File[]): PendingFile[] {
  if (!files.length) return []
  const added = files.map((file) => {
    const name = nameOf(file)
    return {
      id: crypto.randomUUID(),
      name,
      size: file.size,
      mime: file.type || undefined,
      file: name === file.name ? file : new File([file], name, { type: file.type }),
      preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined
    }
  })
  set(draftKey, [...filesOf(draftKey), ...added])
  return added
}

/** Adds files already in Nextcloud, to share when the message is sent */
export function attachNextcloudFiles(
  draftKey: string,
  files: { path: string; name: string; size?: number; mime?: string; fileId?: string; hasPreview?: boolean }[]
): void {
  const have = new Set(filesOf(draftKey).map((f) => f.path))
  const added = files
    .filter((f) => !have.has(f.path))
    .map((f) => ({
      id: crypto.randomUUID(),
      name: f.name,
      size: f.size,
      mime: f.mime,
      path: f.path,
      fileId: f.hasPreview ? f.fileId : undefined
    }))
  set(draftKey, [...filesOf(draftKey), ...added])
}

export function removeAttachment(draftKey: string, id: string): void {
  const files = filesOf(draftKey)
  const gone = files.find((f) => f.id === id)
  if (gone?.preview) URL.revokeObjectURL(gone.preview)
  set(
    draftKey,
    files.filter((f) => f.id !== id)
  )
}

/** Takes the files out of a message box to send them; `release` frees their previews afterwards */
export function takeAttachments(draftKey: string): PendingFile[] {
  const files = filesOf(draftKey)
  set(draftKey, [])
  return files
}

/** Puts files back that couldn't be sent */
export function restoreAttachments(draftKey: string, files: PendingFile[]): void {
  if (files.length) set(draftKey, [...files, ...filesOf(draftKey)])
}

export function releaseAttachments(files: PendingFile[]): void {
  for (const f of files) if (f.preview) URL.revokeObjectURL(f.preview)
}

export function setWaiting(draftKey: string, waiting: { caption?: string } | null): void {
  useAttachments.setState((s) => {
    const next = { ...s.waiting }
    if (waiting) next[draftKey] = waiting
    else delete next[draftKey]
    return { waiting: next }
  })
}

// Uploaded files, files from Nextcloud and those waiting for the connection (by their copy) stay in their
// message box across restarts (those still on their way, or failed, can't: their content is gone)
const FILES_KEY = 'hubbub-draft-files'

const isCopy = (v: unknown): v is OutboxCopy => withStrings('id', 'name')(v)

/** A file as kept across restarts: one in Nextcloud, by its path or where it was uploaded to, or a copy */
export const isKeptFile = (v: unknown): v is PendingFile =>
  withStrings('id', 'name')(v) &&
  (typeof (v as PendingFile).path === 'string' ||
    typeof (v as PendingFile).upload?.path === 'string' ||
    isCopy((v as PendingFile).copy))

/** What of a waiting file is kept across restarts; null when it can't be */
export function keptFile(f: PendingFile): PendingFile | null {
  // Waiting for the connection (or on its way up from its copy): from the copy again
  if (f.copy && f.upload?.state !== 'done') {
    const { id, name, size, mime, copy } = f
    return { id, name, size, mime, copy, upload: { state: 'waiting', sent: 0, total: size ?? 0 } }
  }
  if (f.upload) {
    if (f.upload.state !== 'done' || !f.upload.path) return null
    const { path, draft } = f.upload
    return {
      id: f.id,
      name: f.name,
      size: f.size,
      mime: f.mime,
      upload: { state: 'done', sent: 0, total: 0, path, draft }
    }
  }
  return f.path ? { ...f, file: undefined, preview: undefined } : null
}

try {
  useAttachments.setState({ byDraft: readStoredMap(FILES_KEY, listOf(isKeptFile)) })
} catch {
  // Storage unavailable or corrupt: start without
}
let filesTimer: ReturnType<typeof setTimeout> | null = null
useAttachments.subscribe((s, prev) => {
  if (s.byDraft === prev.byDraft) return
  if (filesTimer) clearTimeout(filesTimer)
  filesTimer = setTimeout(() => {
    const kept: Record<string, PendingFile[]> = {}
    for (const [key, files] of Object.entries(useAttachments.getState().byDraft)) {
      const list = files.map(keptFile).filter((f): f is PendingFile => !!f)
      if (list.length) kept[key] = list
    }
    try {
      localStorage.setItem(FILES_KEY, JSON.stringify(kept))
    } catch {
      // Quota or storage errors only cost keeping them
    }
  }, 400)
})
