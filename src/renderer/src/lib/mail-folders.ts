import type { MailFolder, MailFolderRole } from '@shared/mail'

// Mail's folders as the sidebar shows them: the special ones first (Inbox, Drafts, Sent, …) by their
// usual names, then the others alphabetically, each before its subfolders.

const ROLE_ORDER: MailFolderRole[] = ['inbox', 'drafts', 'sent', 'archive', 'snoozed', 'junk', 'trash']

export const ROLE_NAMES: Record<MailFolderRole, string> = {
  inbox: 'Inbox',
  drafts: 'Drafts',
  sent: 'Sent',
  archive: 'Archive',
  snoozed: 'Snoozed',
  junk: 'Junk',
  trash: 'Trash'
}

/** The folder's own name (the last part of its full name) */
export function folderName(f: Pick<MailFolder, 'path' | 'delimiter' | 'role'>): string {
  const parts = f.delimiter ? f.path.split(f.delimiter) : [f.path]
  const own = parts[parts.length - 1]
  if (f.role && parts.length === 1) return ROLE_NAMES[f.role]
  if (f.role && f.role !== 'inbox' && /^(sent|drafts|trash|junk|spam|archive|snoozed)/i.test(own))
    return ROLE_NAMES[f.role]
  return own.toUpperCase() === 'INBOX' ? 'Inbox' : own
}

export interface FolderRow {
  folder: MailFolder
  name: string
  depth: number
  /** Whether it has subfolders */
  parent: boolean
}

/** The folders as a tree, flattened: special folders first, then the others, each before its subfolders */
export function folderRows(folders: MailFolder[]): FolderRow[] {
  const byPath = new Map(folders.map((f) => [f.path, f]))
  const parentOf = (f: MailFolder): MailFolder | undefined => {
    if (!f.delimiter) return undefined
    const parts = f.path.split(f.delimiter)
    for (let n = parts.length - 1; n > 0; n--) {
      const p = byPath.get(parts.slice(0, n).join(f.delimiter))
      if (p) return p
    }
    return undefined
  }
  const children = new Map<string, MailFolder[]>()
  const roots: MailFolder[] = []
  for (const f of folders) {
    // Special folders stay at the top level, even under INBOX
    const p = f.role ? undefined : parentOf(f)
    if (p) children.set(p.path, [...(children.get(p.path) ?? []), f])
    else roots.push(f)
  }
  const rank = (f: MailFolder): number => (f.role ? ROLE_ORDER.indexOf(f.role) : ROLE_ORDER.length)
  const sort = (list: MailFolder[]): MailFolder[] =>
    list
      .slice()
      .sort(
        (a, b) =>
          rank(a) - rank(b) ||
          folderName(a).localeCompare(folderName(b), undefined, { sensitivity: 'base', numeric: true })
      )
  const out: FolderRow[] = []
  const walk = (list: MailFolder[], depth: number): void => {
    for (const f of sort(list)) {
      const kids = children.get(f.path) ?? []
      out.push({ folder: f, name: folderName(f), depth, parent: kids.length > 0 })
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
const LABEL_NAMES: Record<string, string> = {
  $label1: 'Important',
  $label2: 'Work',
  $label3: 'Personal',
  $label4: 'To do',
  $label5: 'Later'
}

export const labelName = (keyword: string): string => LABEL_NAMES[keyword.toLowerCase()] ?? keyword

/** A label's keyword for a name: IMAP keywords are atoms, so spaces and specials become "_" */
export function labelKeyword(name: string): string {
  const known = Object.entries(LABEL_NAMES).find(([, n]) => n.toLowerCase() === name.trim().toLowerCase())
  if (known) return known[0]
  // Control characters count as space (\s covers the rest that matter)
  const visible = [...name.trim()].map((c) => (c.charCodeAt(0) < 32 ? ' ' : c)).join('')
  return visible.replace(/[\s(){%*"\\\]]+/g, '_').slice(0, 64)
}
