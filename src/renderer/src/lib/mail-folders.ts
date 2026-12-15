import type { MailFolder, MailFolderRole, MailSummary } from '@shared/mail'
import { t } from '@renderer/i18n'

// Mail's folders as the sidebar shows them: the special ones first (Inbox, Drafts, Sent, …) by their
// usual names, then the others alphabetically, each before its subfolders, and other people's folders last.

const ROLE_ORDER: MailFolderRole[] = ['inbox', 'drafts', 'sent', 'junk', 'trash', 'archive', 'snoozed']

/** A special folder's usual name, in the language Hubbub speaks */
export const roleName = (role: MailFolderRole): string => t(`mail:folders.${role}`)

/** The last part of a folder's full name, as the server has it */
const ownName = (f: Pick<MailFolder, 'path' | 'delimiter'>): string => {
  const parts = f.delimiter ? f.path.split(f.delimiter) : [f.path]
  return parts[parts.length - 1]
}

/** The folder's own name (the last part of its full name) */
export function folderName(f: Pick<MailFolder, 'path' | 'delimiter' | 'role'>): string {
  const parts = f.delimiter ? f.path.split(f.delimiter) : [f.path]
  const own = parts[parts.length - 1]
  if (f.role && parts.length === 1) return roleName(f.role)
  if (f.role && f.role !== 'inbox' && /^(sent|drafts|trash|junk|spam|archive|snoozed)/i.test(own))
    return roleName(f.role)
  return own.toUpperCase() === 'INBOX' ? roleName('inbox') : own
}

export interface FolderRow {
  folder: MailFolder
  name: string
  depth: number
  /** Whether it has subfolders */
  parent: boolean
  /** Not a folder the server lists, only there to hold the ones it does (such as "Shared" above a shared inbox) */
  placeholder: boolean
  /** Unread in its subfolders, to show while they're hidden */
  unreadBelow: number
}

/** Whether unread mail in a folder counts: not in Sent, Trash or Drafts */
const countsUnread = (f: MailFolder): boolean =>
  f.role !== 'sent' && f.role !== 'trash' && f.role !== 'drafts'

/** The folders as a tree, flattened: special folders first, then the others, each before its subfolders */
export function folderRows(folders: MailFolder[]): FolderRow[] {
  const byPath = new Map(folders.map((f) => [f.path, f]))
  const placeholders = new Set<string>()
  const children = new Map<string, MailFolder[]>()
  const roots: MailFolder[] = []
  const add = (f: MailFolder, parent: string | undefined): void => {
    if (parent === undefined) roots.push(f)
    else children.set(parent, [...(children.get(parent) ?? []), f])
  }
  for (const f of folders) {
    const parts = f.delimiter ? f.path.split(f.delimiter) : [f.path]
    // Special folders stay at the top level, even under INBOX
    if ((f.role && f.role !== 'inbox') || parts.length === 1) {
      add(f, undefined)
      continue
    }
    // Folders above it that the server doesn't list (often the top of other people's folders) are made up
    for (let n = 1; n < parts.length; n++) {
      const path = parts.slice(0, n).join(f.delimiter)
      if (byPath.has(path)) continue
      const holder: MailFolder = {
        id: `placeholder:${f.account}:${path}`,
        account: f.account,
        path,
        delimiter: f.delimiter,
        unread: 0,
        selectable: false,
        ...(f.shared ? { shared: true } : {})
      }
      byPath.set(path, holder)
      placeholders.add(path)
      add(holder, n > 1 ? parts.slice(0, n - 1).join(f.delimiter) : undefined)
    }
    add(f, parts.slice(0, -1).join(f.delimiter))
  }
  // Other people's folders, or only folders holding theirs (a "Shared" the server says isn't shared itself)
  const othersOnly = (f: MailFolder): boolean => {
    if (f.shared) return true
    const kids = children.get(f.path) ?? []
    return !f.role && kids.length > 0 && kids.every(othersOnly)
  }
  const rank = (f: MailFolder, top: boolean): number =>
    top && othersOnly(f)
      ? ROLE_ORDER.length + 1
      : f.role
        ? ROLE_ORDER.indexOf(f.role)
        : // Someone's inbox first among their folders
          ownName(f).toUpperCase() === 'INBOX'
          ? 0
          : ROLE_ORDER.length
  const sort = (list: MailFolder[], top: boolean): MailFolder[] =>
    list
      .slice()
      .sort(
        (a, b) =>
          rank(a, top) - rank(b, top) ||
          folderName(a).localeCompare(folderName(b), undefined, { sensitivity: 'base', numeric: true })
      )
  const unreadBelow = (f: MailFolder): number =>
    (children.get(f.path) ?? []).reduce(
      (sum, c) => sum + (countsUnread(c) ? c.unread : 0) + unreadBelow(c),
      0
    )
  const out: FolderRow[] = []
  const walk = (list: MailFolder[], depth: number): void => {
    for (const f of sort(list, depth === 0)) {
      const kids = children.get(f.path) ?? []
      out.push({
        folder: f,
        name: folderName(f),
        depth,
        parent: kids.length > 0,
        placeholder: placeholders.has(f.path),
        unreadBelow: unreadBelow(f)
      })
      walk(kids, depth + 1)
    }
  }
  walk(roots, 0)
  return out
}

/** A new folder's full name: inside another one, or at the top (under INBOX where the server keeps all) */
export function childPath(name: string, parent: MailFolder | null, folders: MailFolder[]): string {
  const clean = name.trim()
  if (parent) return `${parent.path}${parent.delimiter}${clean}`
  const inbox = folders.find((f) => f.role === 'inbox')
  const underInbox = folders.some((f) => f.path.toUpperCase().startsWith(`INBOX${f.delimiter}`) && !f.role)
  return underInbox && inbox ? `${inbox.path}${inbox.delimiter}${clean}` : clean
}

/** A folder's full name with its own name changed */
export function renamedPath(f: MailFolder, name: string): string {
  const parts = f.delimiter ? f.path.split(f.delimiter) : [f.path]
  parts[parts.length - 1] = name.trim()
  return parts.join(f.delimiter)
}

/** The labels mail programs share (Thunderbird's, Nextcloud Mail's) by their names */
const LABEL_NAMES: Record<string, 'important' | 'work' | 'personal' | 'todo' | 'later' | undefined> = {
  $label1: 'important',
  $label2: 'work',
  $label3: 'personal',
  $label4: 'todo',
  $label5: 'later'
}

export const labelName = (keyword: string): string => {
  const known = LABEL_NAMES[keyword.toLowerCase()]
  return known ? t(`mail:labels.${known}`) : keyword
}

/**
 * A mail server's label as shown: its keyword keeps spaces as "_" (see labelKeyword), shown as spaces when
 * chosen (`spaces`). Only shown so: the keyword on the server stays as it is.
 */
export const spacedLabel = (keyword: string, spaces: boolean): string =>
  spaces ? keyword.replace(/_+/g, ' ').trim() || keyword : keyword

/** A label's keyword for a name: IMAP keywords are atoms, so spaces and specials become "_" */
export function labelKeyword(name: string): string {
  // By its name in the language Hubbub speaks, or in English
  const wanted = name.trim().toLowerCase()
  const known = Object.entries(LABEL_NAMES).find(
    ([, k]) =>
      !!k &&
      [t(`mail:labels.${k}`), t(`mail:labels.${k}`, { lng: 'en' })].some((n) => n.toLowerCase() === wanted)
  )
  if (known) return known[0]
  // Control characters count as space (\s covers the rest that matter)
  const visible = [...name.trim()].map((c) => (c.charCodeAt(0) < 32 ? ' ' : c)).join('')
  return visible.replace(/[\s(){%*"\\\]]+/g, '_').slice(0, 64)
}

/**
 * Counts messages just marked read (-1 each) or unread (+1 each) in their folders' unread numbers, which
 * never go below none. Changes the folders given.
 */
export function countUnreadChange(
  folders: Record<string, MailFolder[] | undefined>,
  ms: Pick<MailSummary, 'account' | 'folder'>[],
  each: 1 | -1
): void {
  for (const m of ms) {
    const f = folders[m.account]?.find((x) => x.id === m.folder)
    if (f) f.unread = Math.max(0, f.unread + each)
  }
}
