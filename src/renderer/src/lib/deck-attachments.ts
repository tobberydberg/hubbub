import type { DavFile } from './files'

// A Deck card's attachments as Deck's API (1.1) gives them. Most are files in Nextcloud Files shared with the
// card ("file": uploaded to your Deck folder, or picked from Files): each has its place in your files, to
// open as Files opens it. Older ones Deck keeps itself ("deck_file") are only downloaded through Deck.

export interface DeckAttachment {
  id: number
  cardId: number
  /** "file": a file in Nextcloud Files; "deck_file": kept by Deck */
  type: string
  name: string
  /** Bytes; null when not told */
  size: number | null
  mime: string
  /** Where it is in your files ("file" only) */
  path?: string
  fileId?: string
  hasPreview: boolean
  /** Who attached it */
  by: { id: string; name: string }
  /** ms */
  at: number
}

type Raw = Record<string, unknown>

const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v))
const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v) || 0)

/** An attachment from Deck's API; null for one deleted (Deck keeps it a while to undo, on the web) */
export function attachmentFromApi(r: Raw): DeckAttachment | null {
  if (num(r.deletedAt) > 0) return null
  const x = (r.extendedData && typeof r.extendedData === 'object' ? r.extendedData : {}) as Raw
  const creator = (
    x.attachmentCreator && typeof x.attachmentCreator === 'object' ? x.attachmentCreator : {}
  ) as Raw
  const by = str(creator.id ?? r.createdBy)
  const size = x.filesize == null ? null : num(x.filesize)
  return {
    id: num(r.id),
    cardId: num(r.cardId),
    type: str(r.type) || 'deck_file',
    name: str(x.data ?? r.data) || str(r.data),
    size,
    mime: str(x.mimetype) || 'application/octet-stream',
    ...(typeof x.path === 'string' && x.path ? { path: x.path } : {}),
    ...(x.fileid != null ? { fileId: str(x.fileid) } : {}),
    hasPreview: !!x.hasPreview,
    by: { id: by, name: str(creator.displayName) || by },
    at: num(r.createdAt) * 1000
  }
}

/** A card's attachments, newest first */
export const sortAttachments = (list: DeckAttachment[]): DeckAttachment[] =>
  [...list].sort((a, b) => b.at - a.at || b.id - a.id)

/** An attachment in your files, as Files has a file: to open, preview or download it as Files does */
export function attachmentFile(a: DeckAttachment): DavFile | null {
  if (a.type !== 'file' || !a.path) return null
  return {
    path: a.path,
    name: a.path.split('/').pop() || a.name,
    folder: a.mime === 'httpd/unix-directory',
    ...(a.fileId ? { fileId: a.fileId } : {}),
    mime: a.mime,
    ...(a.size !== null ? { size: a.size } : {}),
    hasPreview: a.hasPreview,
    shareable: false
  }
}

/** Bigger than this isn't uploaded from the computer (it's read into memory on the way, as in Files) */
export const MAX_ATTACHMENT = 1024 ** 3

/** Why an upload to a card was refused, for people: too big for the server, or what Deck said */
export function uploadProblem(status: number, message?: string): 'tooBig' | 'refused' | 'failed' {
  // 413 from the web server; PHP's upload limits as Deck repeats them
  if (
    status === 413 ||
    /exceeds|maximum|upload_max_filesize|post_max_size|No file uploaded/i.test(message ?? '')
  )
    return 'tooBig'
  if (status === 403) return 'refused'
  return 'failed'
}
