import { keepAttachments, keptAttachment } from './mail-parse'
import { offlineGet, offlinePut } from './offline'

// Mail kept on this computer for working offline, the part done here: the small attachments of the
// messages kept, so they open offline too.

const FILES = 'mail-file'
/** Attachments up to this size are kept with their message */
export const KEEP_FILE_MAX = 2 * 1024 * 1024

interface KeptFile {
  name: string
  type: string
  /** base64 */
  data: string
}

const fileKey = (bodyKey: string, id: string): string => `${bodyKey}#${id}`

/**
 * Keeps the small attachments of a message just read (by the key its attachments are kept under while
 * open). Only called for messages kept to read offline, never encrypted ones; the ids kept.
 */
export function keepFiles(
  accountId: string,
  bodyKey: string,
  attachmentsKey: string,
  ids: string[],
  date?: number
): string[] {
  const kept: string[] = []
  for (const id of ids) {
    try {
      const a = keptAttachment(attachmentsKey, String(id))
      if (a.content.length > KEEP_FILE_MAX) continue
      const file: KeptFile = { name: a.name, type: a.type, data: a.content.toString('base64') }
      if (offlinePut(accountId, FILES, fileKey(bodyKey, String(id)), file, date)) kept.push(String(id))
    } catch {
      // Not there any more: not kept
    }
  }
  return kept
}

/**
 * A kept message's attachments, opened again offline: those kept on this computer are made available
 * under a new key (as when the message is read); which ones
 */
export function restoreFiles(
  accountId: string,
  bodyKey: string,
  ids: string[]
): { key: string; kept: string[] } {
  const files = new Map<string, { name: string; type: string; content: Buffer }>()
  for (const id of ids) {
    const f = offlineGet(accountId, FILES, fileKey(bodyKey, String(id))) as KeptFile | null
    if (f && typeof f.data === 'string')
      files.set(String(id), { name: f.name, type: f.type, content: Buffer.from(f.data, 'base64') })
  }
  return { key: keepAttachments(files), kept: [...files.keys()] }
}
