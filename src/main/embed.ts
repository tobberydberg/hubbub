import { join } from 'node:path'
import { ipcMain, WebContentsView, type BrowserWindow } from 'electron'
import type { EmbedBounds } from '@shared/ipc'
import { getAccount } from './accounts'
import { isLogout, isServerPage } from './server-url'
import { partition, webSession } from './nextcloud-window'

// A page of the account's server inside Hubbub's own window, for whiteboards: in the middle of the window
// or as a call's stage. It is a view of its own laid over the window where the app keeps room for it,
// signed in like Hubbub's Nextcloud windows, and kept to the server: links elsewhere open in the browser.
// Notes are shown in Nextcloud Text's editor alone, as the mobile apps open it: closing it asks the editor
// to save and end its session first, which lets go of the file (Text holds it while it's open).

let view: WebContentsView | null = null
let shown: { accountId: string; url: string } | null = null

/** Pages closing (saving and ending their session), and how to tell each it has */
const closing = new Map<number, () => void>()
let pagesClosing: Promise<void>[] = []

/** What the editor says (see preload/embed.ts) */
ipcMain.on('embed:message', (e, message: string) => {
  if (message === 'close') closing.get(e.sender.id)?.()
})

/** Text's buttons for the mobile apps (share, close): Hubbub has its own */
const TEXT_CSS = '#direct-editor .icon-share, #direct-editor .icon-close { display: none !important; }'

/**
 * Shows the page (the same one again keeps its state) where the app makes room for it; done when it has
 * loaded, an error when it couldn't be (the server answered with an error, or wasn't reached)
 */
export async function showEmbed(
  win: BrowserWindow,
  accountId: string,
  url: string,
  bounds: EmbedBounds,
  openOutside: (url: string) => void
): Promise<void> {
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
        spellcheck: true,
        preload: join(__dirname, '../preload/embed.js')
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
    // Closing it lets the page save first (Nextcloud Text does, as it's closed), without asking
    wc.on('will-prevent-unload', (e) => e.preventDefault())
    wc.on('dom-ready', () => void wc.insertCSS(TEXT_CSS).catch(() => undefined))
    win.contentView.addChildView(view)
    shown = { accountId, url }
    let status = 0
    wc.once('did-navigate', (_e, _url, code) => (status = code))
    placeEmbed(win, bounds)
    await wc.loadURL(url)
    if (status >= 400) throw new Error(`The page couldn’t be opened (HTTP ${status})`)
    return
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

/** Takes the page away; it closes in the background, once Nextcloud Text has saved and let go of the file */
export function closeEmbed(win: BrowserWindow): void {
  if (!view) return
  win.contentView.removeChildView(view)
  const wc = view.webContents
  view = null
  shown = null
  const done = new Promise<void>((resolve) => {
    const timer = setTimeout(finish, 4000)
    function finish(): void {
      clearTimeout(timer)
      closing.delete(wc.id)
      if (!wc.isDestroyed()) wc.close({ waitForBeforeUnload: true })
      resolve()
    }
    closing.set(wc.id, finish)
    // Text's own close (its hidden button): it saves, ends the session and says so; other pages just close
    wc.executeJavaScript(
      `(() => { const b = document.querySelector('#direct-editor .icon-close'); if (b) b.click(); return !!b })()`
    )
      .then((text) => !text && finish())
      .catch(finish)
  })
  pagesClosing.push(done)
  void done.then(() => (pagesClosing = pagesClosing.filter((p) => p !== done)))
}

/** Pages taken away and still closing (Hubbub waits for them before it quits) */
export const embedsClosing = (): Promise<void> | null =>
  pagesClosing.length ? Promise.all(pagesClosing).then(() => undefined) : null
