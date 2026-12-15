import { t } from '@renderer/i18n'
import { defaultIcon, shortcutKey, type RailShortcut, type ShortcutTarget } from '@renderer/lib/rail'
import { placeRhsIn, setApp, showToast, useApp, type AccountState } from '@renderer/store/app'
import { filesOf } from '@renderer/store/files'
import { notesOf } from '@renderer/store/notes'
import { usePrefs } from '@renderer/store/prefs'
import { openRoom, selectAccount, showView } from './actions'
import { openFile, openPlace } from './file-browser'
import { openInNextcloud } from './files'
import { openNote } from './notes'
import { openPlace as openMailPlace, showMail } from './mail'
import { mailOf } from '@renderer/store/mail'
import { openWhiteboard } from './whiteboard'

// Your shortcuts in the left bar: a folder in Files, a file, a whiteboard, a note, a conversation, a mail
// folder, or a page (of the server, shown inside Hubbub or in a window; elsewhere, in the browser). Kept per server.

export const shortcutsOf = (accountId: string): RailShortcut[] =>
  usePrefs.getState().railShortcuts[accountId] ?? []

function setShortcuts(accountId: string, list: RailShortcut[]): void {
  const prefs = usePrefs.getState()
  prefs.set({ railShortcuts: { ...prefs.railShortcuts, [accountId]: list } })
}

/** Asks for a new shortcut's name and icon, then puts it at the end of the bar */
export function addShortcut(accountId: string, target: ShortcutTarget, name: string): void {
  setApp({
    modal: {
      type: 'shortcut',
      accountId,
      isNew: true,
      shortcut: { id: crypto.randomUUID().slice(0, 8), name, icon: defaultIcon(target), target }
    }
  })
}

export function editShortcut(accountId: string, id: string): void {
  const shortcut = shortcutsOf(accountId).find((s) => s.id === id)
  if (shortcut) setApp({ modal: { type: 'shortcut', accountId, isNew: false, shortcut } })
}

export function saveShortcut(accountId: string, shortcut: RailShortcut): void {
  const list = shortcutsOf(accountId)
  const known = list.some((s) => s.id === shortcut.id)
  setShortcuts(
    accountId,
    known ? list.map((s) => (s.id === shortcut.id ? shortcut : s)) : [...list, shortcut]
  )
  if (!known) showToast(t('notices:shortcuts.added', { name: shortcut.name }))
}

export function removeShortcut(accountId: string, id: string): void {
  setShortcuts(
    accountId,
    shortcutsOf(accountId).filter((s) => s.id !== id)
  )
  const prefs = usePrefs.getState()
  prefs.set({
    railOrder: prefs.railOrder.filter((k) => k !== shortcutKey(id)),
    railMore: prefs.railMore.filter((k) => k !== shortcutKey(id))
  })
}

const server = (accountId: string): string =>
  useApp.getState().accounts[accountId]?.info.serverUrl.replace(/\/+$/, '') ?? ''

/** Whether a link is a page of the server (shown inside Hubbub or in its windows) */
export function onServer(accountId: string, url: string): boolean {
  try {
    const base = new URL(server(accountId))
    const u = new URL(url)
    return u.origin === base.origin && u.pathname.startsWith(base.pathname.replace(/\/?$/, '/'))
  } catch {
    return false
  }
}

/** A page of the server in the middle of Hubbub's window */
export function openPage(accountId: string, page: { url: string; title: string }): void {
  setApp((s) => {
    const a = s.accounts[accountId]
    if (!a) return
    s.activeAccountId = accountId
    a.page = page
    a.view = 'page'
    placeRhsIn(s)
    s.rhs = null
  })
}

export function openShortcut(accountId: string, s: RailShortcut): void {
  const target = s.target
  switch (target.kind) {
    case 'folder':
      showView(accountId, 'files')
      return openPlace(accountId, { kind: 'folder', path: target.path })
    case 'files-list':
      showView(accountId, 'files')
      return openPlace(accountId, { kind: target.list })
    case 'file':
      return openFile(accountId, {
        path: target.path,
        name: target.path.split('/').pop() || s.name,
        folder: false,
        fileId: target.fileId,
        mime: target.mime,
        hasPreview: true,
        shareable: true
      })
    case 'whiteboard':
      return openWhiteboard(accountId, { fileId: target.fileId, name: s.name, path: target.path })
    case 'note':
      showView(accountId, 'notes')
      return void openNote(accountId, target.noteId)
    case 'conversation': {
      if (!useApp.getState().accounts[accountId]?.rooms[target.token]) {
        showToast(t('notices:shortcuts.notInConversation', { name: s.name }), 'error')
        return
      }
      selectAccount(accountId)
      return openRoom(accountId, target.token)
    }
    case 'mailbox':
      showMail(accountId)
      return void openMailPlace(accountId, { kind: 'folder', account: target.account, folder: target.folder })
    case 'link':
      if (!onServer(accountId, target.url)) return void window.hubbub.app.openExternal(target.url)
      if (target.inside) return openPage(accountId, { url: target.url, title: s.name })
      return openInNextcloud(accountId, target.url)
  }
}

/** Whether a shortcut is what the server shows now */
export function shortcutShown(a: AccountState, s: RailShortcut): boolean {
  const t = s.target
  switch (t.kind) {
    case 'folder': {
      const place = filesOf(a.info.id).place
      return a.view === 'files' && place.kind === 'folder' && place.path === t.path
    }
    case 'files-list':
      return a.view === 'files' && filesOf(a.info.id).place.kind === t.list
    case 'whiteboard':
      return a.view === 'whiteboard' && a.whiteboard?.fileId === t.fileId
    case 'note':
      return a.view === 'notes' && notesOf(a.info.id).open?.id === t.noteId
    case 'conversation':
      return a.view === 'room' && a.activeToken === t.token
    case 'link':
      return a.view === 'page' && a.page?.url === t.url
    case 'mailbox': {
      const place = mailOf(a.info.id)?.place
      return (
        a.view === 'mail' &&
        place?.kind === 'folder' &&
        place.folder === t.folder &&
        place.account === t.account
      )
    }
    default:
      return false
  }
}
