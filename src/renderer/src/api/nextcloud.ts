import type { HttpMethod, OcsResponse, QueryValue } from '@shared/ipc'
import { TalkError } from './talk'

// Nextcloud besides Talk: sharing files (with people, groups, teams, conversations, by email and by
// link), the files shared with you and by you, new files from the Files app's templates (a new
// whiteboard is one), and a file opened in an app's editor alone.

const SHARES = '/ocs/v2.php/apps/files_sharing/api/v1/shares'
const SHAREES = '/ocs/v2.php/apps/files_sharing/api/v1/sharees'

/** The kinds of shares */
export const ShareType = {
  User: 0,
  Group: 1,
  Link: 3,
  Email: 4,
  Federated: 6,
  Team: 7,
  Conversation: 10
} as const

/** What a share allows, added together: read 1, change 2, add files 4, delete 8, share on 16 */
export const SharePermission = { Read: 1, Update: 2, Create: 4, Delete: 8, Share: 16 } as const
const TEMPLATES = '/ocs/v2.php/apps/files/api/v1/templates'
const DIRECT_EDITING = '/ocs/v2.php/apps/files/api/v1/directEditing'

/** A share as files_sharing lists it (the fields Hubbub uses) */
export interface FileShare {
  id: string
  /** 0 user, 1 group, 3 public link, 4 email, 6 federated, 10 Talk conversation, … */
  share_type: number
  item_type: 'file' | 'folder'
  /** The file's id */
  item_source: number
  file_source: number
  /** Where it is in your files: for one shared with you, where it shows up */
  path: string
  file_target: string
  mimetype?: string
  uid_owner: string
  displayname_owner: string
  /** Who it's shared with: the person, group or conversation */
  share_with?: string | null
  share_with_displayname?: string | null
  stime: number
  has_preview?: boolean
  item_size?: number
  item_mtime?: number
  /** What it allows (see SharePermission) */
  permissions?: number
  /** A link's address */
  url?: string
  token?: string
  /** YYYY-MM-DD 00:00:00, or null */
  expiration?: string | null
  /** For links and email shares: the password, as set (Nextcloud doesn't show it, only that there is one) */
  password?: string | null
  label?: string
  note?: string
  /** Whether you may change or end it (your own shares, or as the owner) */
  can_edit?: boolean
  can_delete?: boolean
  uid_file_owner?: string
  displayname_file_owner?: string
}

/** Someone or something a file can be shared with, as the server suggests while typing */
export interface Sharee {
  label: string
  shareType: number
  shareWith: string
  /** Shown under the name: an email address, a server */
  sub?: string
}

/** One of the server's users, as sharing lists them */
export interface ServerUser {
  id: string
  name: string
  /** Their email address, when the server shows it */
  email?: string
}

/** A change to a share: what it allows, until when, its password, label or note */
export interface ShareChange {
  permissions?: number
  /** YYYY-MM-DD, or '' for none */
  expireDate?: string
  /** '' removes it */
  password?: string
  label?: string
  note?: string
}

/** A kind of file the Files app can make new, from an app (Text, Office, Whiteboard, …) */
/** An app that opens files in an editor alone (Nextcloud Text, Nextcloud Office, …), see directEditing */
export interface DirectEditor {
  id: string
  name: string
  /** What it opens when asked to */
  mimetypes: string[]
  /** What it can open too, as asked for by name */
  optionalMimetypes?: string[]
  secure?: boolean
}

export interface FileCreator {
  app: string
  label: string
  extension: string
  mimetypes: string[]
  actionLabel: string
}

export function nextcloud(accountId: string) {
  const call = async <T>(
    method: HttpMethod,
    path: string,
    opts: { query?: Record<string, QueryValue>; body?: Record<string, unknown> } = {}
  ): Promise<T> => {
    const res: OcsResponse<T> = await window.hubbub.ocs<T>({ accountId, method, path, ...opts })
    if (!res.ok) throw new TalkError(res.error || `HTTP ${res.status}`, res.status)
    return res.data as T
  }
  return {
    /** Files and folders others shared with you (not those in Talk conversations' Talk folder only) */
    sharedWithMe: () => call<FileShare[]>('GET', SHARES, { query: { shared_with_me: 'true' } }),
    /** What you shared, with people, groups, conversations and by link */
    sharedByMe: () => call<FileShare[]>('GET', SHARES),
    /** The shares of a file or folder (yours, and those others made of it when you own it) */
    sharesOf: (path: string) => call<FileShare[]>('GET', SHARES, { query: { path, reshares: 'true' } }),
    /** Shares a file or folder; `permissions` left out takes the server's default */
    share: (
      path: string,
      to: { shareType: number; shareWith?: string },
      opts: { permissions?: number; password?: string; expireDate?: string; label?: string } = {}
    ) => call<FileShare>('POST', SHARES, { body: { path, ...to, ...opts } }),
    updateShare: (id: string, change: ShareChange) =>
      call<FileShare>('PUT', `${SHARES}/${encodeURIComponent(id)}`, { body: { ...change } }),
    /** Ends a share: whoever it was with can't open the file any more */
    unshare: (id: string) => call<unknown>('DELETE', `${SHARES}/${encodeURIComponent(id)}`),
    /** People, groups, teams, conversations and email addresses to share with, for what's typed
     *  (`principals`: whom a calendar can be shared with) */
    async sharees(search: string, itemType: 'file' | 'folder' | 'principals'): Promise<Sharee[]> {
      type Entry = {
        label: string
        subline?: string
        shareWithDisplayNameUnique?: string
        value: { shareType: number; shareWith: string; server?: string }
      }
      const data = await call<Record<string, unknown> & { exact?: Record<string, Entry[]> }>('GET', SHAREES, {
        query: { search, itemType, perPage: 20, lookup: false }
      })
      const all: Entry[] = []
      for (const group of [data.exact ?? {}, data]) {
        for (const kind of ['users', 'groups', 'circles', 'rooms', 'emails', 'remotes', 'remote_groups']) {
          const list = (group as Record<string, unknown>)[kind]
          if (Array.isArray(list)) all.push(...(list as Entry[]))
        }
      }
      const seen = new Set<string>()
      return all
        .filter((e) => {
          const key = `${e.value.shareType}/${e.value.shareWith}`
          if (seen.has(key)) return false
          seen.add(key)
          return true
        })
        .map((e) => ({
          label: e.label,
          shareType: e.value.shareType,
          shareWith: e.value.shareWith,
          sub:
            e.value.shareType === ShareType.Email
              ? e.value.shareWith
              : e.shareWithDisplayNameUnique && e.shareWithDisplayNameUnique !== e.label
                ? e.shareWithDisplayNameUnique
                : e.subline || undefined
        }))
    },
    /**
     * A page of the server's users that you may see (the server decides: everyone, your groups only, or
     * only those you search for), or those matching a search. `count` is how many the page held, to tell
     * whether there are more
     */
    async users(
      search: string,
      page: number,
      perPage: number
    ): Promise<{ users: ServerUser[]; count: number }> {
      type Entry = {
        label: string
        name?: string
        shareWithDisplayNameUnique?: string
        value: { shareType: number; shareWith: string }
      }
      const data = await call<{ users?: Entry[]; exact?: { users?: Entry[] } }>('GET', SHAREES, {
        query: { search, itemType: 'file', page, perPage, shareType: [ShareType.User], lookup: false }
      })
      const entries = [...(data.exact?.users ?? []), ...(data.users ?? [])].filter(
        (e) => e.value?.shareType === ShareType.User && e.value.shareWith
      )
      const seen = new Set<string>()
      const users: ServerUser[] = []
      for (const e of entries) {
        if (seen.has(e.value.shareWith)) continue
        seen.add(e.value.shareWith)
        const unique = e.shareWithDisplayNameUnique ?? ''
        users.push({
          id: e.value.shareWith,
          // Found by their address, sharing adds it to the label: "Name (name@example.com)"
          name: e.name || e.label || e.value.shareWith,
          ...(unique.includes('@') ? { email: unique } : {})
        })
      }
      return { users, count: data.users?.length ?? 0 }
    },
    /**
     * A file of yours opened in an app's editor alone (Nextcloud Text, for one), as the mobile apps do: a
     * page address that works once, without signing in. With `fileId`, the file is found by its id (`path`
     * a folder it's in, such as '/'), for one whose place in your files isn't known
     */
    async directEditing(path: string, editorId = 'text', fileId?: string): Promise<string> {
      const body = { path, editorId, ...(fileId ? { fileId: Number(fileId) } : {}) }
      const data = await call<{ url: string }>('POST', `${DIRECT_EDITING}/open`, { body })
      return data.url
    },
    /** The apps that open files in an editor alone (Direct Editing), by id, with the file types they open */
    async directEditors(): Promise<DirectEditor[]> {
      const data = await call<{ editors?: Record<string, DirectEditor> | [] }>('GET', DIRECT_EDITING)
      return Array.isArray(data.editors) ? [] : Object.values(data.editors ?? {})
    },
    /** The kinds of new files the server's apps offer */
    fileCreators: () => call<FileCreator[]>('GET', TEMPLATES),
    /** A new, empty file of one of those kinds at a path of yours; its file id */
    async createFile(filePath: string): Promise<{ fileid: number; basename: string; filename: string }> {
      return call('POST', `${TEMPLATES}/create`, {
        body: { filePath, templatePath: '', templateType: 'user' }
      })
    }
  }
}
