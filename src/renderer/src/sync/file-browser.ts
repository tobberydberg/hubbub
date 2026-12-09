import { t } from '@renderer/i18n'
import { media } from '@shared/ipc'
import { nextcloud, type FileShare } from '@renderer/api/nextcloud'
import { talk } from '@renderer/api/talk'
import { parseEntries, parseFolder } from '@renderer/lib/files'
import { newReferenceId } from '@renderer/lib/messages'
import { setApp, showToast, useApp } from '@renderer/store/app'
import { filesOf, samePlace, updateFiles, type FilesPlace, type FileRow } from '@renderer/store/files'
import { copyText } from './actions'
import { trackedUpload } from '@renderer/store/uploads'
import { fileLink, openInNextcloud } from './files'
import { isWhiteboard, openWhiteboard } from './whiteboard'
import { isOfficeDocument, openOfficeDocument } from './office'
import { openOnComputer } from './files-outside'
import { chosenApp, opensOutside } from '@renderer/lib/open-outside'
import { usePrefs } from '@renderer/store/prefs'

// Files in Hubbub: going to a folder or a list (Recent, Favorites, the shares, Whiteboards, a search),
// opening files, and organizing them. Everything is done in Nextcloud right away; the list is read again
// afterwards, so it shows what Nextcloud has.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

const userOf = (accountId: string): string => useApp.getState().accounts[accountId]?.info.userId ?? ''

/** The folder new files and folders go into: the one shown, or home */
export const currentFolder = (accountId: string): string | null => {
  const place = filesOf(accountId).place
  return place.kind === 'folder' ? place.path : null
}

export function openPlace(accountId: string, place: FilesPlace): void {
  updateFiles(accountId, (f) => {
    if (!samePlace(f.place, place)) f.entries = null
    f.place = place
    f.error = undefined
    f.selected = []
    f.sharing = null
  })
  void reloadFiles(accountId)
}

/** A share as a file in the list (where it is in your files, for one shared with you) */
function shareRow(s: FileShare, mine: boolean): FileRow {
  const path = (mine ? s.path : s.file_target) || s.path
  return {
    path,
    name: path.split('/').pop() || path,
    folder: s.item_type === 'folder',
    fileId: String(s.file_source ?? s.item_source),
    mime: s.item_type === 'folder' ? undefined : s.mimetype,
    size: s.item_size,
    modified: s.item_mtime ? s.item_mtime * 1000 : s.stime * 1000,
    hasPreview: !!s.has_preview,
    shareable: true,
    owner: mine ? undefined : { id: s.uid_owner, name: s.displayname_owner || s.uid_owner }
  }
}

/** What you shared, one row per file with everyone it's shared with */
function sharedByYou(shares: FileShare[]): FileRow[] {
  const rows = new Map<string, FileRow>()
  for (const s of shares) {
    const row = rows.get(s.path) ?? { ...shareRow(s, true), sharedWith: [] }
    const who =
      s.share_type === 3
        ? t('notices:files.aPublicLink')
        : s.share_with_displayname || s.share_with || t('notices:files.someone')
    if (!row.sharedWith!.includes(who)) row.sharedWith!.push(who)
    rows.set(s.path, row)
  }
  return [...rows.values()].sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0))
}

export async function reloadFiles(accountId: string): Promise<void> {
  const place = filesOf(accountId).place
  const userId = userOf(accountId)
  try {
    let entries: FileRow[]
    switch (place.kind) {
      case 'folder':
        entries = parseFolder(await window.hubbub.filesList(accountId, place.path), userId)
        break
      case 'recent':
        entries = parseEntries(await window.hubbub.recentFiles(accountId, 50), userId).filter(
          (f) => !f.folder
        )
        break
      case 'favorites':
        entries = parseEntries(await window.hubbub.filesFavorites(accountId), userId)
        break
      case 'whiteboards':
        entries = parseEntries(
          await window.hubbub.filesSearch(accountId, { mime: 'application/vnd.excalidraw+json' }),
          userId
        )
        break
      case 'search':
        entries = place.query.trim()
          ? parseEntries(await window.hubbub.filesSearch(accountId, { name: place.query.trim() }), userId)
          : []
        break
      case 'shared-with-you':
        entries = (await nextcloud(accountId).sharedWithMe())
          .map((s) => shareRow(s, false))
          .sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0))
        break
      case 'shared-by-you':
        entries = sharedByYou(await nextcloud(accountId).sharedByMe())
        break
    }
    // Only when it's still the place shown (a slower answer for one left meanwhile is dropped)
    updateFiles(accountId, (f) => {
      if (!samePlace(f.place, place)) return
      f.entries = entries
      f.error = undefined
      f.selected = f.selected.filter((p) => entries.some((e) => e.path === p))
    })
  } catch (err) {
    updateFiles(accountId, (f) => {
      if (!samePlace(f.place, place)) return
      f.error = errorText(err)
      if (place.kind === 'folder' && place.path !== '/') f.entries = f.entries ?? []
    })
  }
}

const isPicture = (f: FileRow): boolean => !!f.mime && /^image\/(png|jpe?g|gif|webp|heic|bmp)$/.test(f.mime)

/**
 * Opens a file: a folder in Files, a picture in the viewer, a whiteboard as one, an office document in the
 * server's office app, anything else in Nextcloud; or, for the kinds chosen in Settings (unless `here`), in
 * this computer's own app for it
 */
export function openFile(accountId: string, f: FileRow, opts: { here?: boolean } = {}): void {
  if (f.folder) return openPlace(accountId, { kind: 'folder', path: f.path })
  if (!opts.here && f.path && opensOutside(f.name, usePrefs.getState().filesOpenOutside))
    return void openOnComputer(accountId, f, chosenApp(f.name, usePrefs.getState().filesOpenWith))
  if (!f.fileId) return showToast(t('notices:files.cantOpen'), 'error')
  if (isWhiteboard(f)) return openWhiteboard(accountId, { fileId: f.fileId, name: f.name, path: f.path })
  if (isOfficeDocument(f))
    return openOfficeDocument(accountId, { fileId: f.fileId, name: f.name, path: f.path, mime: f.mime })
  if (isPicture(f) && f.hasPreview)
    return setApp({
      modal: {
        type: 'image',
        src: media.preview(accountId, f.fileId, 2048),
        name: f.name,
        link: fileLink(accountId, f.fileId)
      }
    })
  openInNextcloud(accountId, fileLink(accountId, f.fileId))
}

const join = (folder: string, name: string): string => `${folder.replace(/\/+$/, '')}/${name}`

/** A name a file or folder can have in Nextcloud */
function nameProblem(name: string): string | null {
  if (!name.trim() || name === '.' || name === '..') return t('notices:files.needsName')
  if (/[/\\]/.test(name)) return t('notices:files.badName')
  if (name.length > 250) return t('notices:files.nameTooLong')
  return null
}

async function change(
  accountId: string,
  c: Parameters<typeof window.hubbub.filesChange>[1]
): Promise<boolean> {
  try {
    await window.hubbub.filesChange(accountId, c)
    return true
  } catch (err) {
    showToast(errorText(err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'error')
    return false
  }
}

export function newFolder(accountId: string): void {
  const folder = currentFolder(accountId) ?? '/'
  setApp({
    modal: {
      type: 'ask-name',
      title: t('notices:files.newFolder'),
      placeholder: t('notices:files.folderName'),
      confirmLabel: t('common:actions.create'),
      onSubmit: async (name) => {
        const problem = nameProblem(name)
        if (problem) {
          showToast(problem, 'error')
          return false
        }
        if (!(await change(accountId, { kind: 'mkdir', path: join(folder, name) }))) return false
        void reloadFiles(accountId)
      }
    }
  })
}

export function renameFile(accountId: string, f: FileRow): void {
  const dot = f.folder ? -1 : f.name.lastIndexOf('.')
  setApp({
    modal: {
      type: 'ask-name',
      title: f.folder ? t('notices:files.renameFolder') : t('notices:files.renameFile'),
      placeholder: t('notices:files.name'),
      confirmLabel: t('notices:files.rename'),
      initial: f.name,
      selectTo: dot > 0 ? dot : f.name.length,
      onSubmit: async (name) => {
        if (name === f.name) return
        const problem = nameProblem(name)
        if (problem) {
          showToast(problem, 'error')
          return false
        }
        const folder = f.path.split('/').slice(0, -1).join('/') || '/'
        if (!(await change(accountId, { kind: 'move', path: f.path, to: join(folder, name) }))) return false
        void reloadFiles(accountId)
      }
    }
  })
}

/** Moves or copies files into a folder you choose, keeping their names */
export function moveFiles(accountId: string, files: FileRow[], copy: boolean): void {
  if (!files.length) return
  const one = files.length === 1 ? { name: files[0].name } : null
  setApp({
    modal: {
      type: 'pick-folder',
      accountId,
      title: copy
        ? one
          ? t('notices:files.copyTitle', one)
          : t('notices:files.copyTitleMany', { count: files.length })
        : one
          ? t('notices:files.moveTitle', one)
          : t('notices:files.moveTitleMany', { count: files.length }),
      confirmLabel: copy ? t('notices:files.copyHere') : t('notices:files.moveHere'),
      start: currentFolder(accountId) ?? '/',
      onPick: async (folder) => {
        let done = 0
        for (const f of files) {
          // Not into itself
          if (f.folder && (folder === f.path || folder.startsWith(`${f.path}/`))) {
            showToast(t('notices:files.intoItself', { name: f.name }), 'error')
            continue
          }
          if (
            await change(accountId, { kind: copy ? 'copy' : 'move', path: f.path, to: join(folder, f.name) })
          )
            done++
        }
        if (done)
          showToast(
            copy
              ? done === 1
                ? t('notices:files.copied', { name: files[0].name })
                : t('notices:files.copiedMany', { count: done })
              : done === 1
                ? t('notices:files.moved', { name: files[0].name })
                : t('notices:files.movedMany', { count: done })
          )
        void reloadFiles(accountId)
      }
    }
  })
}

export function deleteFiles(accountId: string, files: FileRow[]): void {
  if (!files.length) return
  setApp({
    modal: {
      type: 'confirm',
      title:
        files.length === 1
          ? t('notices:files.deleteTitle', { name: files[0].name })
          : t('notices:files.deleteTitleMany', { count: files.length }),
      body: t('notices:notes.deleteBody'),
      confirmLabel: t('common:actions.delete'),
      danger: true,
      onConfirm: () =>
        void (async () => {
          let done = 0
          for (const f of files) if (await change(accountId, { kind: 'delete', path: f.path })) done++
          if (done)
            showToast(
              done === 1
                ? t('notices:files.deleted', { name: files[0].name })
                : t('notices:files.deletedMany', { count: done })
            )
          void reloadFiles(accountId)
        })()
    }
  })
}

export async function setFavorite(accountId: string, f: FileRow, on: boolean): Promise<void> {
  if (!(await change(accountId, { kind: 'favorite', path: f.path, on }))) return
  void reloadFiles(accountId)
}

const MAX_UPLOAD = 1024 ** 3

/** Uploads files into the folder shown (home in the lists); a name that's taken gets a number */
export async function uploadFiles(accountId: string, files: File[]): Promise<void> {
  if (!files.length) return
  const folder = currentFolder(accountId) ?? '/'
  let done = 0
  for (const file of files) {
    // Read whole into memory on the way: very large files are for Nextcloud Files, which uploads in parts
    if (file.size > MAX_UPLOAD) {
      showToast(t('notices:files.tooBig', { name: file.name }), 'error')
      continue
    }
    try {
      // How far it is shows in Files' uploads panel
      const res = await trackedUpload(
        {
          accountId,
          remotePath: join(folder, file.name),
          data: await file.arrayBuffer(),
          contentType: file.type || undefined
        },
        { kind: 'files' },
        file.name
      )
      if (res.cancelled) continue
      if (!res.ok) throw new Error(res.error ?? `HTTP ${res.status}`)
      done++
    } catch (err) {
      showToast(t('notices:files.uploadFailed', { name: file.name, error: errorText(err) }), 'error')
    }
  }
  if (done)
    showToast(
      done === 1 && files.length === 1
        ? t('notices:files.uploaded', { name: files[0].name })
        : t('notices:files.uploadedMany', { count: done })
    )
  void reloadFiles(accountId)
}

/** Shares a file in a conversation you pick, as Talk's "Share from Files" does */
export function shareInConversation(accountId: string, f: FileRow): void {
  setApp({
    modal: {
      type: 'pick-conversation',
      accountId,
      title: t('notices:files.shareTitle', { name: f.name }),
      placeholder: t('notices:files.shareIn'),
      onPick: async (token, name) => {
        try {
          await talk(accountId).shareFile(token, f.path, newReferenceId(), {})
          showToast(t('notices:files.sharedIn', { name }))
        } catch (err) {
          showToast(t('notices:files.shareFailed', { name: f.name, error: errorText(err) }), 'error')
          return false
        }
      }
    }
  })
}

/** Opens the panel of who has a file, and what they may do with it */
export function openSharing(accountId: string, f: FileRow): void {
  updateFiles(accountId, (s) => {
    s.sharing = f
    s.selected = [f.path]
  })
}

export function copyFileLink(accountId: string, f: FileRow): void {
  if (f.fileId) void copyText(fileLink(accountId, f.fileId), t('notices:files.linkCopied'))
}
