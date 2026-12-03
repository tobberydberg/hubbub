import { BrowserWindow, session, type Session } from 'electron'
import { getAccount, getCredentials } from './accounts'
import { withCertificateTrust } from './certificates'
import { installContextMenu } from './context-menu'
import { isLogout, isServerPage } from './server-url'

// Nextcloud's own pages in a window of Hubbub's, so that a file opens right away in Nextcloud Text,
// Office or the viewer without signing in to Nextcloud in the browser. Each server's windows share a
// session of their own, kept in memory only and signed in with the account's app password: Hubbub adds
// it to the requests to that server alone, at the network level, so pages never see it. Pages
// elsewhere open in the browser.

const windows = new Map<string, BrowserWindow>()
const prepared = new Set<string>()

/** Permissions the pages may have: copying (the editors' copy buttons) and full screen */
const ALLOWED = new Set(['clipboard-sanitized-write', 'fullscreen'])

export const partition = (accountId: string): string => `hubbub-web-${accountId}`

export function webSession(accountId: string): Session {
  const s = withCertificateTrust(session.fromPartition(partition(accountId)))
  if (prepared.has(accountId)) return s
  prepared.add(accountId)
  s.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = details.requestHeaders
    const account = getAccount(accountId)
    // Signed in on every request, but a page's own sign-in stays (Whiteboard saves with a token of its own)
    const own = Object.keys(headers).some((h) => h.toLowerCase() === 'authorization')
    if (account && !own && isServerPage(account.serverUrl, details.url)) {
      try {
        const creds = getCredentials(accountId)
        const token = Buffer.from(`${creds.loginName}:${creds.appPassword}`).toString('base64')
        headers.Authorization = `Basic ${token}`
      } catch {
        // The account was removed: the page gets Nextcloud's sign-in page
      }
    }
    callback({ requestHeaders: headers })
  })
  s.setPermissionRequestHandler((_wc, permission, allow) => allow(ALLOWED.has(permission)))
  s.setPermissionCheckHandler((_wc, permission) => ALLOWED.has(permission))
  return s
}

/**
 * Opens a page of the account's server in a window (the one already showing it, if any); anything
 * else goes to `openOutside`
 */
export function openNextcloudWindow(
  accountId: string,
  url: string,
  openOutside: (url: string) => void,
  isSafeUrl: (url: string) => boolean
): void {
  const account = getAccount(accountId)
  const stays = (target: string): boolean =>
    !!account && isServerPage(account.serverUrl, target) && !isLogout(target)
  if (!stays(url)) return openOutside(url)
  const key = `${accountId} ${url}`
  const open = windows.get(key)
  if (open && !open.isDestroyed()) {
    if (open.isMinimized()) open.restore()
    open.focus()
    return
  }
  webSession(accountId)
  const win = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 480,
    minHeight: 360,
    title: account?.label,
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
    webPreferences: {
      partition: partition(accountId),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true
    }
  })
  windows.set(key, win)
  win.on('closed', () => windows.delete(key))
  installContextMenu(win, isSafeUrl)

  win.webContents.setWindowOpenHandler(({ url: target }) => {
    if (stays(target)) openNextcloudWindow(accountId, target, openOutside, isSafeUrl)
    else if (!isLogout(target)) openOutside(target)
    return { action: 'deny' }
  })
  const leave = (e: Electron.Event, target: string): void => {
    if (stays(target)) return
    e.preventDefault()
    // Signing out could also end the app password Hubbub signs in with: the window closes instead
    if (isLogout(target)) win.close()
    else openOutside(target)
  }
  win.webContents.on('will-navigate', leave)
  win.webContents.on('will-redirect', leave)
  void win.loadURL(url)
}

/** Closes a server's windows and forgets its session, when the server is removed */
export function closeNextcloudWindows(accountId: string): void {
  for (const [key, win] of windows) {
    if (key.startsWith(`${accountId} `) && !win.isDestroyed()) win.close()
  }
  if (prepared.has(accountId)) void session.fromPartition(partition(accountId)).clearStorageData()
}
