import { WebContentsView, type BrowserWindow } from 'electron'
import type { EmbedBounds } from '@shared/ipc'
import { getAccount } from './accounts'
import { isLogout, isServerPage } from './server-url'
import { partition, webSession } from './nextcloud-window'

// A page of the account's server inside Hubbub's own window, for whiteboards: in the middle of the window
// or as a call's stage. It is a view of its own laid over the window where the app keeps room for it,
// signed in like Hubbub's Nextcloud windows, and kept to the server: links elsewhere open in the browser.

let view: WebContentsView | null = null
let shown: { accountId: string; url: string } | null = null

/** Shows the page (the same one again keeps its state) where the app makes room for it */
export function showEmbed(
  win: BrowserWindow,
  accountId: string,
  url: string,
  bounds: EmbedBounds,
  openOutside: (url: string) => void
): void {
  const account = getAccount(accountId)
  if (!account || !isServerPage(account.serverUrl, url) || isLogout(url))
    throw new Error('Not a page of the server')
  if (view && shown && (shown.accountId !== accountId || shown.url !== url)) closeEmbed(win)
  if (!view) {
    webSession(accountId)
    view = new WebContentsView({
      webPreferences: {
        partition: partition(accountId),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: true
      }
    })
    view.setBackgroundColor('#ffffff')
    const stays = (target: string): boolean => isServerPage(account.serverUrl, target) && !isLogout(target)
    const wc = view.webContents
    wc.setWindowOpenHandler(({ url: target }) => {
      if (!isLogout(target)) openOutside(target)
      return { action: 'deny' }
    })
    const leave = (e: Electron.Event, target: string): void => {
      if (stays(target)) return
      e.preventDefault()
      if (!isLogout(target)) openOutside(target)
    }
    wc.on('will-navigate', leave)
    wc.on('will-redirect', leave)
    win.contentView.addChildView(view)
    shown = { accountId, url }
    void wc.loadURL(url)
  }
  placeEmbed(win, bounds)
}

/** Follows the room the app keeps for the page (it moves and resizes with the layout) */
export function placeEmbed(win: BrowserWindow, bounds: EmbedBounds): void {
  if (!view) return
  // The app's layout is in its own (zoomable) pixels; the view is placed in the window's
  const zoom = win.webContents.getZoomFactor()
  view.setBounds({
    x: Math.round(bounds.x * zoom),
    y: Math.round(bounds.y * zoom),
    width: Math.max(0, Math.round(bounds.width * zoom)),
    height: Math.max(0, Math.round(bounds.height * zoom))
  })
  view.setVisible(bounds.width > 0 && bounds.height > 0)
}

/** Hides the page for a moment (a dialog or menu of the app is over it), keeping it as it is */
export function hideEmbed(): void {
  view?.setVisible(false)
}

/** The page shown inside the window, if any (for the development screenshots) */
export const embeddedContents = (): Electron.WebContents | null => view?.webContents ?? null

export function reloadEmbed(): void {
  view?.webContents.reload()
}

export function closeEmbed(win: BrowserWindow): void {
  if (!view) return
  win.contentView.removeChildView(view)
  view.webContents.close()
  view = null
  shown = null
}
