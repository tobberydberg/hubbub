import { t } from '@renderer/i18n'
import type { FilePreviewRead } from '@shared/ipc'
import type { MailBody, MailSummary } from '@shared/mail'
import { talk, type SharedItemType } from '@renderer/api/talk'
import { draftOf, type Contact } from '@renderer/lib/contacts'
import { mailKey as mailKeyOf } from '@renderer/lib/mail-threads'
import { params } from '@renderer/lib/messages'
import {
  chatItem,
  chatItems,
  fileItems,
  fileKey,
  indexOfKey,
  mailItems,
  attachmentKey,
  type ChatFile,
  type MailBodyLike,
  type PreviewItem
} from '@renderer/lib/preview'
import { previewKind } from '@renderer/lib/preview-kind'
import { safeEntryPath, unpackEntry, type ExtractPlan } from '@renderer/lib/zip-entries'
import { setApp, showToast, type AppState } from '@renderer/store/app'
import { updateContacts } from '@renderer/store/contacts'
import { filesOf, updateFiles, type FileRow } from '@renderer/store/files'
import { useMail } from '@renderer/store/mail'
import { useMailWindows } from '@renderer/store/mail-windows'
import { trackedUpload } from '@renderer/store/uploads'
import { showView } from './actions'
import { saveContact } from './contact-book'
import { copyPublicLink, downloadToComputer, fileLink, openInNextcloud } from './files'
import { openOnComputer } from './files-outside'
import { isOfficeDocument, openOfficeDocument } from './office'
import { isWhiteboard, openSharedWhiteboard } from './whiteboard'

// The file viewer opened from Files, a conversation, Mail and Today, each with the list its arrows step
// through; reading the files it shows; and what its buttons do (download, open on this computer or in
// Nextcloud, edit, add to the calendar or contacts, extract a zip).

const errorText = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

type PreviewModal = Extract<NonNullable<AppState['modal']>, { type: 'preview' }>

function open(items: PreviewItem[], index: number, extra: Partial<PreviewModal> = {}): void {
  if (!items.length) return
  setApp({ modal: { type: 'preview', items, index, ...extra } })
}

/**
 * A file of Files in the viewer, with the others of the list shown (its order and filter, no folders);
 * closed, the list has the last one looked at chosen
 */
export function previewInFiles(accountId: string, f: FileRow): void {
  const state = filesOf(accountId)
  const rows = state.entries?.some((e) => e.path === f.path) ? state.entries : [f]
  const items = fileItems(accountId, rows)
  open(items, indexOfKey(items, fileKey(accountId, f.path)), {
    folder: state.place.kind === 'folder' ? state.place.path : undefined,
    onClose: (item) => {
      if (item.source.kind !== 'files' || !item.source.path) return
      const path = item.source.path
      updateFiles(accountId, (s) => {
        if (s.entries?.some((e) => e.path === path)) s.selected = [path]
      })
    }
  })
}

/** A list of files (Today's recent files) in the viewer, from one of them */
export function previewList(accountId: string, rows: FileRow[], f: FileRow): void {
  const items = fileItems(accountId, rows)
  open(items, indexOfKey(items, fileKey(accountId, f.path)))
}

/** What a conversation shared that the viewer steps through: pictures and videos, files and sounds */
const CHAT_KINDS: SharedItemType[] = ['media', 'file', 'audio']

async function chatShared(accountId: string, token: string): Promise<PreviewItem[]> {
  const lists = await Promise.all(
    CHAT_KINDS.map((kind) =>
      talk(accountId)
        .sharedItems(token, kind, undefined, 200)
        .catch(() => [])
    )
  )
  return chatItems(
    accountId,
    lists.flat().map((m) => ({
      id: m.id,
      timestamp: m.timestamp,
      actorDisplayName: m.actorDisplayName,
      file: params(m).file as ChatFile | undefined
    }))
  )
}

/** A file shared in a conversation in the viewer, stepping through all the conversation shared */
export function previewChatFile(
  accountId: string,
  token: string | undefined,
  f: ChatFile,
  shared?: { by?: string; at?: number }
): void {
  open([chatItem(accountId, f, shared)], 0, token ? { more: () => chatShared(accountId, token) } : {})
}

/**
 * Opens a file shared in a conversation: a whiteboard on the call's stage, an office document for editing
 * (as before), anything else in the viewer
 */
export function openChatFile(
  accountId: string,
  token: string | undefined,
  f: ChatFile,
  shared?: { by?: string; at?: number }
): void {
  const path = typeof f.path === 'string' ? f.path : undefined
  if (token && isWhiteboard({ name: f.name, mime: f.mimetype }))
    return openSharedWhiteboard(accountId, token, { fileId: f.id, name: f.name, path })
  if (isOfficeDocument({ name: f.name, mime: f.mimetype }))
    return openOfficeDocument(accountId, { fileId: f.id, name: f.name, path, mime: f.mimetype })
  previewChatFile(accountId, token, f, shared)
}

/**
 * A mail's attachment in the viewer, stepping through the message's, then those of the other messages of
 * its conversation (the one in Mail's reader, or in a message's own window, whichever holds it)
 */
export function previewMailAttachment(accountId: string, body: MailBody, attachmentId: string): void {
  const like = (b: MailBody, from?: string, date?: number): MailBodyLike => ({
    key: b.key,
    attachments: b.attachments,
    from,
    date
  })
  const conversations = [
    useMail.getState().accounts[accountId]?.open,
    ...useMailWindows.getState().windows.map((w) => w.open)
  ]
  const holding = conversations.find((c) =>
    c?.messages.some((m) => c.read[mailKeyOf(m)]?.body?.key === body.key)
  )
  const messages = holding?.messages ?? []
  const bodyOf = (m: MailSummary): MailBody | undefined => holding?.read[mailKeyOf(m)]?.body
  const own = messages.find((m) => bodyOf(m)?.key === body.key)
  const who = (m: MailSummary | undefined): string | undefined => m?.from[0]?.name || m?.from[0]?.email
  const others = messages
    .filter((m) => !!bodyOf(m) && bodyOf(m)!.key !== body.key)
    .map((m) => like(bodyOf(m)!, who(m), m.date))
  const items = mailItems(accountId, like(body, who(own), own?.date), others)
  open(items, indexOfKey(items, attachmentKey(body.key, attachmentId)))
}

/** A picture by its address (what an AI task made) */
export function previewPicture(src: string, name: string, link?: string): void {
  open([{ key: `url:${src}`, name, source: { kind: 'url', src }, ...(link ? { hasPreview: true } : {}) }], 0)
}

/** Read files kept a little while, so stepping back is quick: a few, and not too much in all */
const kept = new Map<string, Promise<FilePreviewRead>>()
const KEEP = 6

/** A file's bytes, unless it's larger than `max` (then its size) */
export function readItem(item: PreviewItem, max: number): Promise<FilePreviewRead> {
  const key = `${item.key}@${max}`
  const hit = kept.get(key)
  if (hit) {
    kept.delete(key)
    kept.set(key, hit)
    return hit
  }
  const read = readFresh(item, max)
  kept.set(key, read)
  read.catch(() => kept.delete(key))
  while (kept.size > KEEP) kept.delete(kept.keys().next().value!)
  return read
}

async function readFresh(item: PreviewItem, max: number): Promise<FilePreviewRead> {
  const s = item.source
  if (s.kind === 'files') {
    if (!s.path) throw new Error(t('files:preview.notReadable'))
    return window.hubbub.preview.read(s.accountId, s.path, max)
  }
  if (s.kind === 'mail') {
    if (s.notKept) throw new Error(t('mail:attachments.notKept', { name: item.name }))
    if (item.size !== undefined && item.size > max) return { tooBig: true, size: item.size }
    const data = await window.hubbub.mail.attachment(s.bodyKey, s.id, 'data')
    return data.byteLength > max ? { tooBig: true, size: data.byteLength } : { data }
  }
  throw new Error(t('files:preview.notReadable'))
}

/** Whether the file can be downloaded or opened outside from where it is */
export const canDownload = (item: PreviewItem): boolean =>
  (item.source.kind === 'files' && !!item.source.path) || item.source.kind === 'mail'

export async function downloadItem(item: PreviewItem): Promise<void> {
  const s = item.source
  if (s.kind === 'files' && s.path) return downloadToComputer(s.accountId, s.path, item.name)
  if (s.kind !== 'mail') return
  try {
    await window.hubbub.mail.attachment(s.bodyKey, s.id, 'downloads')
    showToast(t('mail:attachments.savedInDownloads', { name: item.name }))
  } catch (err) {
    showToast(t('mail:attachments.saveFailed', { name: item.name, error: errorText(err) }), 'error')
  }
}

/** Opens it in this computer's app for it */
export function openItemOutside(item: PreviewItem): void {
  const s = item.source
  if (s.kind === 'files' && s.path)
    return void openOnComputer(s.accountId, { path: s.path, name: item.name, mime: item.mime })
  if (s.kind === 'mail')
    void window.hubbub.mail.openAttachment(s.bodyKey, s.id).catch((err) => showToast(errorText(err), 'error'))
}

/** Its page in Nextcloud, for files there */
export function linkOf(item: PreviewItem): string | null {
  const s = item.source
  if (s.kind !== 'files') return null
  return s.link ?? (s.fileId ? fileLink(s.accountId, s.fileId) : null)
}

export function openItemInNextcloud(item: PreviewItem): void {
  const link = linkOf(item)
  if (link && item.source.kind === 'files') openInNextcloud(item.source.accountId, link)
}

/** An office document opened for editing in the server's office app (the viewer closes) */
export function editItem(item: PreviewItem): void {
  const s = item.source
  if (s.kind === 'files' && s.fileId) {
    setApp({ modal: null })
    openOfficeDocument(s.accountId, { fileId: s.fileId, name: item.name, path: s.path, mime: item.mime })
  } else openItemOutside(item)
}

export const canEdit = (item: PreviewItem): boolean =>
  (item.source.kind === 'files' && !!item.source.fileId) || item.source.kind === 'mail'

export function shareItemPublicly(item: PreviewItem): void {
  const s = item.source
  if (s.kind === 'files' && s.path) void copyPublicLink(s.accountId, s.path)
}

/** The account a file belongs to (a mail's: the server whose Mail it was read in) */
export const accountOf = (item: PreviewItem): string | undefined =>
  item.source.kind === 'url' ? undefined : item.source.accountId

/** An invitation's events added to one of your calendars (asked which, as importing a file does) */
export function addToCalendar(accountId: string, name: string, text: string): void {
  setApp({ modal: { type: 'calendar-io', accountId, mode: 'import', file: { name, text } } })
}

/** Contacts from a contact file: one in the new-contact form to check, several saved at once */
export async function addToContacts(accountId: string, contacts: Contact[]): Promise<void> {
  if (!contacts.length) return
  if (contacts.length === 1) {
    setApp({ modal: null })
    showView(accountId, 'contacts')
    updateContacts(accountId, (c) => {
      c.newDraft = draftOf({ ...contacts[0], href: undefined, etag: undefined, vcard: undefined })
      c.editing = 'new'
      c.open = null
    })
    return
  }
  let done = 0
  for (const c of contacts.slice(0, 100)) if (await saveContact(accountId, undefined, draftOf(c))) done++
  if (done) showToast(t('files:preview.contactsAdded', { count: done }))
}

/**
 * A zip's files extracted into a folder of yours, as the plan says (folders made first); each file
 * uploaded as uploads go (a name that's taken gets a number). Resolves with how many were written.
 */
export async function extractZip(
  accountId: string,
  folder: string,
  data: Uint8Array,
  plan: ExtractPlan,
  onProgress?: (done: number) => void
): Promise<number> {
  const base = folder.replace(/\/+$/, '')
  for (const dir of plan.folders) {
    const safe = safeEntryPath(dir)
    if (!safe) continue
    // A folder that's there already is fine
    await window.hubbub
      .filesChange(accountId, { kind: 'mkdir', path: `${base}/${safe}` })
      .catch(() => undefined)
  }
  let done = 0
  for (const f of plan.files) {
    const safe = safeEntryPath(f.path)
    const bytes = safe ? unpackEntry(data, f.entry, f.size) : null
    if (!safe || !bytes) continue
    const name = safe.split('/').pop()!
    try {
      const res = await trackedUpload(
        {
          accountId,
          remotePath: `${base}/${safe}`,
          data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
        },
        { kind: 'files' },
        name
      )
      if (res.cancelled) break
      if (res.ok) done++
    } catch (err) {
      showToast(t('notices:files.uploadFailed', { name, error: errorText(err) }), 'error')
    }
    onProgress?.(done)
  }
  return done
}

/** Whether the viewer can show the file at all from where it is (else it shows the card) */
export const readable = (item: PreviewItem): boolean =>
  item.source.kind === 'mail' || (item.source.kind === 'files' && !!item.source.path)

export { previewKind }
