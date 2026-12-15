// The file viewer's list: the files it steps through with ← and →, where each one comes from (your
// Nextcloud files, a mail's attachment, or a picture by its address), and what a key does in it.

/** Where a file in the viewer is read from */
export type PreviewSource =
  /** A file of yours in Nextcloud (Files, a conversation's shared files, Recent, search) */
  | { kind: 'files'; accountId: string; path?: string; fileId?: string; link?: string }
  /** An attachment of a message read in Mail (or of a mail file shown in the viewer) */
  | { kind: 'mail'; accountId?: string; bodyKey: string; id: string; notKept?: boolean }
  /** A picture by its address (what an AI task made) */
  | { kind: 'url'; src: string }

export interface PreviewItem {
  /** Tells it apart from the others in the list */
  key: string
  name: string
  mime?: string
  size?: number
  /** ms */
  modified?: number
  /** Who changed or shared it, when known */
  by?: string
  /** The server can draw a picture of it (an office document's first page, a picture's preview) */
  hasPreview?: boolean
  source: PreviewSource
  /** Its owner, when it's someone else's */
  owner?: string
  /** Who you shared it with (in Files' "Shared by you") */
  sharedWith?: string[]
  /** It may be shared on */
  shareable?: boolean
}

/** A file as Files and the file pickers list it */
interface FileLike {
  path: string
  name: string
  folder: boolean
  fileId?: string
  mime?: string
  size?: number
  modified?: number
  hasPreview: boolean
  shareable: boolean
  owner?: { name: string }
  sharedWith?: string[]
}

export const fileKey = (accountId: string, path: string): string => `files:${accountId}:${path}`

/** A list of Files (a folder, Recent, a search) as the viewer's: its files in the order shown, no folders */
export function fileItems(accountId: string, rows: FileLike[]): PreviewItem[] {
  return rows
    .filter((f) => !f.folder)
    .map((f) => ({
      key: fileKey(accountId, f.path),
      name: f.name,
      mime: f.mime,
      size: f.size,
      modified: f.modified,
      hasPreview: f.hasPreview,
      source: { kind: 'files', accountId, path: f.path, fileId: f.fileId },
      owner: f.owner?.name,
      by: f.owner?.name,
      sharedWith: f.sharedWith,
      shareable: f.shareable
    }))
}

/** A file shared in a conversation (a message's file parameter) */
export interface ChatFile {
  id: string
  name: string
  path?: string
  link?: string
  mimetype?: string
  size?: number | string
  'preview-available'?: 'yes' | 'no'
}

export const chatKey = (accountId: string, fileId: string): string => `chat:${accountId}:${fileId}`

export function chatItem(accountId: string, f: ChatFile, shared?: { by?: string; at?: number }): PreviewItem {
  const size = Number(f.size)
  return {
    key: chatKey(accountId, f.id),
    name: f.name,
    mime: f.mimetype,
    size: Number.isFinite(size) && f.size !== undefined && f.size !== '' ? size : undefined,
    modified: shared?.at,
    by: shared?.by,
    hasPreview: f['preview-available'] === 'yes',
    source: {
      kind: 'files',
      accountId,
      path: typeof f.path === 'string' ? f.path : undefined,
      fileId: f.id,
      link: f.link
    }
  }
}

/**
 * What a conversation shared (its shared files and pictures, as Shared items lists them): oldest first,
 * newest last, each file once
 */
export function chatItems(
  accountId: string,
  shared: { id: number; timestamp: number; actorDisplayName: string; file?: ChatFile }[]
): PreviewItem[] {
  const seen = new Set<string>()
  return shared
    .filter((m) => !!m.file)
    .sort((a, b) => a.id - b.id)
    .filter((m) => !seen.has(m.file!.id) && !!seen.add(m.file!.id))
    .map((m) => chatItem(accountId, m.file!, { by: m.actorDisplayName, at: m.timestamp * 1000 }))
}

/** A message read in Mail, as far as its attachments go */
export interface MailBodyLike {
  key: string
  attachments: { id: string; name: string; type: string; size: number; inline: boolean; notKept?: boolean }[]
  /** Who sent it, and when (ms) */
  from?: string
  date?: number
}

export const attachmentKey = (bodyKey: string, id: string): string => `mail:${bodyKey}:${id}`

/** A message's attachments (not the pictures in its text), then the conversation's others, in its order */
export function mailItems(
  accountId: string | undefined,
  first: MailBodyLike,
  others: MailBodyLike[] = []
): PreviewItem[] {
  return [first, ...others.filter((b) => b.key !== first.key)].flatMap((b) =>
    b.attachments
      .filter((a) => !a.inline)
      .map((a) => ({
        key: attachmentKey(b.key, a.id),
        name: a.name,
        mime: a.type,
        size: a.size,
        modified: b.date,
        by: b.from,
        source: { kind: 'mail', accountId, bodyKey: b.key, id: a.id, notKept: a.notKept } as const
      }))
  )
}

/** Where the viewer starts: the item with the key, else the first */
export const indexOfKey = (items: PreviewItem[], key: string | undefined): number =>
  Math.max(
    0,
    items.findIndex((i) => i.key === key)
  )

export type StepAction = 'prev' | 'next' | 'first' | 'last'

/** The file a step goes to; it stops at either end (Quick Look doesn't go round) */
export function stepIndex(index: number, count: number, action: StepAction): number {
  if (count <= 0) return 0
  switch (action) {
    case 'prev':
      return Math.max(0, index - 1)
    case 'next':
      return Math.min(count - 1, index + 1)
    case 'first':
      return 0
    case 'last':
      return count - 1
  }
}

/** A list read again (more of a conversation's files): the file shown kept, wherever it is now */
export function mergeList(
  current: PreviewItem[],
  index: number,
  fresh: PreviewItem[]
): { items: PreviewItem[]; index: number } {
  const shown = current[index]
  if (!shown || !fresh.length) return { items: current, index }
  const at = fresh.findIndex((i) => i.key === shown.key)
  if (at === -1) return { items: [...fresh, shown], index: fresh.length }
  // The one shown kept as it is, so its view isn't read again
  return { items: fresh.map((i, n) => (n === at ? shown : i)), index: at }
}

export type ViewerAction =
  | StepAction
  | 'close'
  | 'playPause'
  | 'seekBack'
  | 'seekForward'
  | 'zoomIn'
  | 'zoomOut'
  | 'zoomFit'
  | 'zoomActual'
  | 'details'
  | 'find'
  | 'scrollUp'
  | 'scrollDown'
  | 'pageUp'
  | 'pageDown'

interface KeyLike {
  key: string
  shiftKey: boolean
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
}

/**
 * What a key does in the viewer. `typing`: in the viewer's own search box, where keys are its own.
 * `media`: a video or sound is shown (Space plays it, ⇧← and ⇧→ seek). `zoomable`: + − 0 (and 1, actual size) zoom it.
 */
export function viewerKey(
  e: KeyLike,
  ctx: { typing: boolean; media: boolean; zoomable: boolean }
): ViewerAction | null {
  if (ctx.typing) return null
  const mod = e.metaKey || e.ctrlKey
  if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f') return 'find'
  if (mod || e.altKey) return null
  switch (e.key) {
    case 'Escape':
      return 'close'
    case 'ArrowLeft':
      return e.shiftKey && ctx.media ? 'seekBack' : 'prev'
    case 'ArrowRight':
      return e.shiftKey && ctx.media ? 'seekForward' : 'next'
    case 'Home':
      return 'first'
    case 'End':
      return 'last'
    case 'ArrowUp':
      return 'scrollUp'
    case 'ArrowDown':
      return 'scrollDown'
    case 'PageUp':
      return 'pageUp'
    case 'PageDown':
      return 'pageDown'
    case ' ':
      return ctx.media ? 'playPause' : 'close'
    case 'i':
    case 'I':
      return 'details'
    case '+':
    case '=':
      return ctx.zoomable ? 'zoomIn' : null
    case '-':
    case '−':
      return ctx.zoomable ? 'zoomOut' : null
    case '0':
      return ctx.zoomable ? 'zoomFit' : null
    case '1':
      return ctx.zoomable ? 'zoomActual' : null
  }
  return null
}

/** Whether a key in Files' list opens the viewer (Space on a file, as Quick Look on a Mac) */
export const listSpacePreviews = (e: KeyLike, isFolder: boolean): boolean =>
  e.key === ' ' && !isFolder && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey
