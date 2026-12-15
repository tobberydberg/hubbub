import { create } from 'zustand'
import type { OutboxCopy } from '@shared/ipc'
import { talk } from '@renderer/api/talk'
import { t } from '@renderer/i18n'
import {
  CHAT_SEND,
  chatOutboxOf,
  chatTarget,
  copiesIn,
  copiesSize,
  fileMeta,
  LARGE_COPIES,
  outboxLabel,
  refusalText,
  uploadError,
  waitsForConnection,
  type ChatOutboxChange,
  type ChatOutboxData,
  type OutboxFile
} from '@renderer/lib/chat-outbox'
import { batchReferenceIds } from '@renderer/lib/file-batches'
import { formatBytes, newReferenceId } from '@renderer/lib/messages'
import { readQueue, withoutChange, type PendingChange, type ReplayOutcome } from '@renderer/lib/offline-queue'
import { RetryLater } from '@renderer/lib/replay-status'
import { chatKey, hasFeature, setApp, showToast, useApp, type AccountState } from '@renderer/store/app'
import { restoreAttachments, useAttachments, type PendingFile } from '@renderer/store/attachments'
import { trackedUpload } from '@renderer/store/uploads'
import { applyMessages, catchUp } from './chat'
import {
  editQueue,
  forgetQueue,
  pendingChanges,
  queueChange,
  queueReady,
  registerReplay,
  replayPending,
  serverReachable,
  useOffline
} from './offline'

// The chat's outbox (see lib/chat-outbox): what's sent without a connection, or while messages to the
// same conversation still wait, goes in here and is sent with the other changes made offline when the
// server can be reached. Files from this computer wait as copies the main process keeps.

interface ChatOutboxStore {
  /** The message being sent right now, per server (it can't be edited or removed meanwhile) */
  sending: Record<string, string | undefined>
}

export const useChatOutbox = create<ChatOutboxStore>(() => ({ sending: {} }))

const setSending = (accountId: string, id: string | undefined): void =>
  useChatOutbox.setState((s) => ({ sending: { ...s.sending, [accountId]: id } }))

/** The chat messages waiting for a server (for one conversation) */
export const chatOutbox = (accountId: string, token?: string): ChatOutboxChange[] =>
  chatOutboxOf(pendingChanges(accountId), token)

/**
 * Whether a message to a conversation waits in the outbox rather than going now: the server can't be
 * reached, or messages to the conversation wait already (it goes after them, in the order written)
 */
export const mustWait = (accountId: string, token: string): boolean =>
  !serverReachable(accountId) || chatOutbox(accountId, token).length > 0

// Thumbnails of the pictures waiting, by the file's id: made from the file while Hubbub runs, or read
// from its copy after a restart

const thumbs = new Map<string, string>()
const reading = new Map<string, Promise<string | null>>()
/** Pictures larger than this show their icon instead of a thumbnail read from the copy */
const THUMB_MAX = 30 * 1024 * 1024

const isPicture = (mime: string | undefined): boolean => !!mime?.startsWith('image/')

export const thumbOf = (fileId: string): string | undefined => thumbs.get(fileId)

/** A thumbnail for a waiting picture, read from its copy (once) */
export function loadThumb(
  accountId: string,
  f: { id: string; copy?: OutboxCopy; mime?: string; size?: number }
): Promise<string | null> {
  const have = thumbs.get(f.id)
  if (have) return Promise.resolve(have)
  if (!f.copy || !isPicture(f.mime) || (f.size ?? 0) > THUMB_MAX) return Promise.resolve(null)
  let busy = reading.get(f.id)
  if (!busy) {
    const copy = f.copy
    busy = window.hubbub.chatOutbox
      .read(accountId, copy.id, copy.name)
      .then((data) => {
        if (!data) return null
        const url = URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type: f.mime }))
        thumbs.set(f.id, url)
        return url
      })
      .catch(() => null)
      .finally(() => reading.delete(f.id))
    reading.set(f.id, busy)
  }
  return busy
}

function forgetThumbs(files: { id: string }[]): void {
  for (const f of files) {
    const url = thumbs.get(f.id)
    if (url) URL.revokeObjectURL(url)
    thumbs.delete(f.id)
  }
}

// Copies of files from this computer

/** Copies being written, which nothing refers to yet: not cleaned up as left over */
const keeping = new Set<string>()

/** Keeps a copy of a file on this computer, to upload when the connection is back */
export async function keepCopy(accountId: string, file: File, name: string): Promise<OutboxCopy> {
  const id = crypto.randomUUID()
  keeping.add(id)
  const kept = await window.hubbub.chatOutbox.keep(accountId, id, name, await file.arrayBuffer())
  return { id, name: kept.name }
}

/** A copy no longer needed (its file was sent or taken out) */
export function dropCopy(accountId: string, copy: OutboxCopy | undefined): void {
  if (!copy) return
  keeping.delete(copy.id)
  void window.hubbub.chatOutbox.drop(accountId, copy.id).catch(() => undefined)
}

/** Over about 500 MB of copies waiting, and said so: not said again until it's been below and over again */
let overLarge = false
const copiesNow = (): number => copiesSize(useOffline.getState().queues, useAttachments.getState().byDraft)

/**
 * When a file kept takes the copies waiting over about 500 MB, says how much is kept on this computer
 * (it doesn't stop anything); once each time the total goes over
 */
export function warnIfLarge(): void {
  const bytes = copiesNow()
  if (bytes > LARGE_COPIES && !overLarge)
    showToast(t('notices:chatOutbox.large', { size: formatBytes(bytes) }), 'info', undefined, 12_000)
  overLarge = bytes > LARGE_COPIES
}

// Below the line again (sent, or taken out): the next time over is said
const belowAgain = (): void => {
  if (overLarge && copiesNow() <= LARGE_COPIES) overLarge = false
}
useOffline.subscribe(belowAgain)
useAttachments.subscribe(belowAgain)

/** A file from a message box as it waits in the outbox: a copy is kept of one from this computer */
async function outboxFile(accountId: string, f: PendingFile): Promise<OutboxFile> {
  const base = { id: f.id, name: f.name, size: f.size ?? f.file?.size ?? 0, mime: f.mime }
  // A thumbnail of its own while Hubbub runs (the message box frees its preview)
  if (f.file && isPicture(f.mime) && !thumbs.has(f.id)) thumbs.set(f.id, URL.createObjectURL(f.file))
  if (f.copy) return { ...base, copy: f.copy }
  if (f.path) return { ...base, path: f.path, ...(f.fileId ? { fileId: f.fileId } : {}) }
  if (f.upload?.state === 'done' && f.upload.path)
    return { ...base, uploaded: { path: f.upload.path, draft: !!f.upload.draft } }
  if (f.file) return { ...base, copy: await keepCopy(accountId, f.file, f.name) }
  throw new Error(t('notices:chatOutbox.copyGone', { name: f.name }))
}

export interface OutgoingMessage {
  text: string
  files?: PendingFile[]
  replyTo?: number
  threadId?: number
  threadTitle?: string
  silent?: boolean
  voice?: boolean
  /** Kept from a try that didn't get through: the server may have it, which is looked at first */
  referenceId?: string
  referenceIds?: string[]
  tried?: boolean
  /** The server refused it: it's held with the reason, to try again, edit or remove */
  error?: string
}

/** Puts a message in the outbox; it's sent at once when the server can be reached and nothing is ahead */
export async function queueMessage(accountId: string, token: string, m: OutgoingMessage): Promise<void> {
  const files: OutboxFile[] = []
  for (const f of m.files ?? []) files.push(await outboxFile(accountId, f))
  const room = useApp.getState().accounts[accountId]?.rooms[token]?.displayName || token
  const data: ChatOutboxData = {
    token,
    room,
    text: m.text.trim(),
    referenceId: m.referenceId ?? newReferenceId(),
    files,
    referenceIds:
      m.referenceIds && m.referenceIds.length === files.length
        ? m.referenceIds
        : files.length > 1
          ? batchReferenceIds(files.length)
          : files.map(() => newReferenceId()),
    ...(m.replyTo ? { replyTo: m.replyTo } : {}),
    ...(m.threadId ? { threadId: m.threadId } : {}),
    ...(m.threadTitle ? { threadTitle: m.threadTitle } : {}),
    ...(m.silent ? { silent: true } : {}),
    ...(m.voice ? { voice: true } : {}),
    ...(m.tried ? { tried: true } : {}),
    at: Date.now()
  }
  await queueChange(accountId, {
    target: chatTarget(token),
    kind: CHAT_SEND,
    op: 'create',
    label: outboxLabel(room),
    data,
    ...(m.error ? { error: m.error } : {})
  })
  for (const f of files) if (f.copy) keeping.delete(f.copy.id)
  if (files.some((f) => f.copy)) warnIfLarge()
  if (serverReachable(accountId)) void replayPending(accountId)
}

// Sending

/** Uploads a waiting file's copy where Talk wants it (as sync/attachments does for one just added) */
async function uploadCopy(
  accountId: string,
  token: string,
  a: AccountState,
  f: OutboxFile
): Promise<{ path: string; draft: boolean } | { held: string }> {
  if (!f.copy) return { held: t('notices:chatOutbox.copyGone', { name: f.name }) }
  const draft = !!a.caps?.config.attachments?.['conversation-subfolders']
  let remotePath: string
  if (draft) {
    const { folder } = await talk(accountId).attachmentFolder(token, [f.name])
    remotePath = `${folder.replace(/\/+$/, '')}/${crypto.randomUUID()}-${f.name}`
  } else {
    remotePath = `${(a.caps?.config.attachments?.folder || '/Talk').replace(/\/+$/, '')}/${f.name}`
  }
  const res = await trackedUpload(
    { accountId, remotePath, copy: f.copy, contentType: f.mime },
    { kind: 'chat', token },
    f.name
  )
  if (res.ok) return { path: res.path, draft }
  if (res.cancelled) return { held: t('notices:chatOutbox.uploadStopped', { name: f.name }) }
  const err = uploadError(res)
  if (waitsForConnection(err)) throw err
  return { held: refusalText(err, f.name) }
}

/**
 * Sends a waiting message: its files (uploaded from their copies), then its text. How far it got is
 * noted as it goes, so a try that stops half way goes on from there; and a message tried before is
 * looked for in the conversation first, so nothing the server has already is sent twice.
 */
async function sendWaiting(accountId: string, id: string, start: ChatOutboxData): Promise<ReplayOutcome> {
  let d = start
  const a = useApp.getState().accounts[accountId]
  if (!a?.caps) throw new RetryLater(t('notices:attachments.notConnected'))
  if (a.roomsLoaded && !a.rooms[d.token]) return { held: t('notices:chatOutbox.gone') }
  const key = chatKey(accountId, d.token)
  const api = talk(accountId)
  const note = (patch: Partial<ChatOutboxData>): Promise<void> => {
    d = { ...d, ...patch }
    const data = d
    return editQueue(accountId, (queue) => queue.map((c) => (c.id === id ? { ...c, data } : c)))
  }
  const setFile = (i: number, f: OutboxFile): Promise<void> =>
    note({ files: d.files.map((x, j) => (j === i ? f : x)) })

  let seen = (_ref: string): boolean => false
  if (d.tried) {
    // Messages that arrive take their waiting copy's place (see applyMessages)
    if (!(await catchUp(accountId, d.token))) throw new RetryLater(t('connection.errorText'))
    const refs = new Set<string>()
    for (const m of Object.values(useApp.getState().chats[key]?.byId ?? {}))
      if (m.referenceId) refs.add(m.referenceId)
    seen = (ref) => refs.has(ref)
  } else {
    await note({ tried: true })
  }

  const captions = hasFeature(a, 'media-caption')
  const opts = {
    caption: d.text || undefined,
    threadId: d.threadId,
    replyTo: d.replyTo,
    threadTitle: d.threadTitle,
    silent: d.silent,
    voice: d.voice
  }
  for (let i = 0; i < d.files.length; i++) {
    let f = d.files[i]
    const ref = d.referenceIds[i]
    if (f.sent) continue
    if (seen(ref)) {
      dropCopy(accountId, f.copy)
      await setFile(i, { ...f, sent: true })
      continue
    }
    if (!f.path && !f.uploaded) {
      const up = await uploadCopy(accountId, d.token, a, f)
      if ('held' in up) return up
      f = { ...f, uploaded: up }
      await setFile(i, f)
    }
    const meta = fileMeta(opts, i, d.files.length, captions)
    if (f.path) await api.shareFile(d.token, f.path, ref, meta)
    else if (f.uploaded?.draft) await api.postAttachment(d.token, f.uploaded.path, f.name, ref, meta)
    else if (f.uploaded) await api.shareFile(d.token, f.uploaded.path, ref, meta)
    dropCopy(accountId, f.copy)
    await setFile(i, { ...f, sent: true })
  }
  // The text on its own: a message without files, or after them on servers without captions
  if (d.text && !(d.files.length && captions) && !seen(d.referenceId)) {
    const sent = await api.send(d.token, {
      message: d.text,
      referenceId: d.referenceId,
      replyTo: d.replyTo || undefined,
      threadId: d.replyTo ? undefined : d.threadId || undefined,
      threadTitle: d.files.length ? undefined : d.threadTitle || undefined,
      silent: d.silent || undefined
    })
    if (sent) applyMessages(key, [sent], true)
  }
  forgetThumbs(d.files)
  // The files' messages come with what's new
  if (d.files.length) void catchUp(accountId, d.token)
  return 'done'
}

async function replayChat(accountId: string, change: PendingChange): Promise<ReplayOutcome> {
  // As it is now (how far it got), or gone: taken back (removed, or back in the box) since this round began
  const now = chatOutbox(accountId).find((c) => c.id === change.id)
  if (!now) return 'gone'
  setSending(accountId, change.id)
  try {
    return await sendWaiting(accountId, change.id, now.data)
  } catch (err) {
    // No connection: it and those after it stay, for next time
    if (waitsForConnection(err)) throw err
    return { held: refusalText(err) }
  } finally {
    setSending(accountId, undefined)
  }
}

registerReplay('chat', replayChat)

/** Tries held messages again (all of a conversation's), in their places */
export async function retryHeld(accountId: string, ids: string[]): Promise<void> {
  const again = new Set(ids)
  await editQueue(accountId, (queue) =>
    queue.map((c) => (again.has(c.id) ? (({ error: _e, ...rest }) => rest)(c) : c))
  )
  await replayPending(accountId)
}

// Taking back a message waiting

/** Takes a waiting message out of the outbox; false when it's being sent right now */
async function takeOut(accountId: string, id: string): Promise<ChatOutboxChange | null> {
  if (useChatOutbox.getState().sending[accountId] === id) return null
  const c = chatOutbox(accountId).find((x) => x.id === id)
  if (!c) return null
  await editQueue(accountId, (queue) => withoutChange(queue, id))
  // Those that waited behind it go now
  if (c.error && serverReachable(accountId)) void replayPending(accountId)
  return c
}

/** Removes a waiting message, not sent: its copies go, and what was uploaded for it */
export async function removeWaiting(accountId: string, id: string): Promise<boolean> {
  const c = await takeOut(accountId, id)
  if (!c) return false
  for (const f of c.data.files) {
    if (f.sent) continue
    dropCopy(accountId, f.copy)
    // Uploaded, not shared: to the trash, as Files does
    if (f.uploaded)
      void window.hubbub
        .filesChange(accountId, { kind: 'delete', path: f.uploaded.path })
        .catch(() => undefined)
  }
  forgetThumbs(c.data.files)
  return true
}

/**
 * Puts a waiting message back into its message box to change it: the text (before what's being written
 * there now), the message it replies to, and the files not sent yet
 */
export async function editWaiting(accountId: string, id: string): Promise<boolean> {
  const c = await takeOut(accountId, id)
  if (!c) return false
  const d = c.data
  const key = chatKey(accountId, d.token)
  const draftKey = d.threadId ? `${key}#${d.threadId}` : key
  setApp((s) => {
    const now = s.drafts[draftKey]?.trim()
    if (d.text) s.drafts[draftKey] = now ? `${d.text}\n${now}` : d.text
    const to = !d.threadId && d.replyTo ? s.chats[key]?.byId[d.replyTo] : undefined
    if (to) s.replyTo[key] = to
  })
  const files: PendingFile[] = d.files
    .filter((f) => !f.sent)
    .map((f) => {
      const preview = thumbs.get(f.id)
      thumbs.delete(f.id)
      return {
        id: f.id,
        name: f.name,
        size: f.size,
        mime: f.mime,
        ...(preview ? { preview } : {}),
        ...(f.path ? { path: f.path, fileId: f.fileId } : {}),
        ...(f.copy && !f.uploaded
          ? { copy: f.copy, upload: { state: 'waiting', sent: 0, total: f.size } }
          : {}),
        ...(f.uploaded
          ? {
              upload: {
                state: 'done',
                sent: f.size,
                total: f.size,
                path: f.uploaded.path,
                draft: f.uploaded.draft
              }
            }
          : {})
      } as PendingFile
    })
  // Uploaded meanwhile: its copy isn't needed any more
  for (const f of d.files) if (!f.sent && f.uploaded) dropCopy(accountId, f.copy)
  restoreAttachments(draftKey, files)
  return true
}

// Keeping things tidy

let cleaned = false

/**
 * Takes away the copies nothing refers to any more (left by a message sent just as Hubbub quit, say), once
 * per start. A server whose kept outbox can't be read keeps them all.
 */
export async function cleanCopies(): Promise<void> {
  if (cleaned) return
  cleaned = true
  for (const accountId of Object.keys(useApp.getState().accounts)) {
    let kept: unknown
    try {
      kept = await window.hubbub.offline.get(accountId, 'queue', 'queue')
    } catch {
      continue
    }
    await queueReady(accountId)
    const queue = [...readQueue(kept), ...pendingChanges(accountId)]
    const ids = [...copiesIn(queue, useAttachments.getState().byDraft, accountId), ...keeping]
    await window.hubbub.chatOutbox.keepOnly(accountId, ids).catch(() => 0)
  }
}

/** A removed server's messages waiting and files in its message boxes, gone here (the main process took the rest) */
export function forgetChatOutbox(accountId: string): void {
  forgetThumbs(chatOutbox(accountId).flatMap((c) => c.data.files))
  forgetQueue(accountId)
  useAttachments.setState((s) => ({
    byDraft: Object.fromEntries(Object.entries(s.byDraft).filter(([k]) => !k.startsWith(`${accountId}/`)))
  }))
}
