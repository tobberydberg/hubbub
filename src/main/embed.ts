import { join } from 'node:path'
import { ipcMain, WebContentsView, type BrowserWindow } from 'electron'
import type { EmbedBounds, EmbedTheme } from '@shared/ipc'
import { getAccount } from './accounts'
import { isLogout, isServerPage } from './server-url'
import { partition, webSession } from './nextcloud-window'
import { mt } from './i18n'

// Pages of the account's server inside Hubbub's windows: whiteboards and office documents in the middle of
// the window, a whiteboard on a call's stage (in the popped-out call's window too). Each is a view of its own
// laid over its window where the app keeps room for it, by an id the app gives it, so several can be open at
// once. They are signed in like Hubbub's Nextcloud windows, and kept to the server: links elsewhere open in
// the browser. Editors opened alone, as the mobile apps open them (Nextcloud Text, Nextcloud Office), are
// asked to save and end their session before they close, which lets go of the file.
//
// A page can be shown in light or dark colors, as the app asks (a note's paper, a whiteboard), whatever the
// user chose on the server: the page is told it's in Nextcloud's light or dark theme (see preload/embed.ts),
// and that the system is light or dark (what Nextcloud's "as the system" theme and Whiteboard follow).

interface Embed {
  view: WebContentsView
  win: BrowserWindow
  accountId: string
  url: string
  theme?: EmbedTheme
}

const embeds = new Map<string, Embed>()

/** Pages closing (saving and ending their session), and how to tell each it has */
const closing = new Map<number, () => void>()
let pagesClosing: Promise<void>[] = []

/** Told when an editor closes itself (its own close button), with the page's id */
let pageClosed: (id: string) => void = () => undefined

export function onPageClosed(fn: (id: string) => void): void {
  pageClosed = fn
}

/** Told when F6 (or Shift+F6) is pressed in a page: the keyboard goes back to the app */
let pageLeft: (id: string, back: boolean) => void = () => undefined

export function onPageLeft(fn: (id: string, back: boolean) => void): void {
  pageLeft = fn
}

/** What an editor says (see preload/embed.ts) */
/** The colors a page asks for as it loads (preload/embed.ts), before the page's own scripts run */
ipcMain.on('embed:theme', (e) => {
  e.returnValue =
    [...embeds.values()].find((embed) => embed.view.webContents.id === e.sender.id)?.theme ?? null
})

/** The light or dark the page's system says it is (its prefers-color-scheme) */
function emulateTheme(wc: Electron.WebContents, theme: EmbedTheme): void {
  try {
    if (!wc.debugger.isAttached()) wc.debugger.attach('1.3')
    void wc.debugger
      .sendCommand('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-color-scheme', value: theme }]
      })
      .catch(() => undefined)
  } catch {
    // Being looked at with the developer tools: as the system is
  }
}

const BACKGROUND: Record<EmbedTheme, string> = { light: '#ffffff', dark: '#171717' }

/** Shows a page in light or dark colors from now on */
export function setEmbedTheme(id: string, theme: EmbedTheme): void {
  const embed = embeds.get(id)
  if (!embed || embed.theme === theme) return
  embed.theme = theme
  const wc = embed.view.webContents
  embed.view.setBackgroundColor(BACKGROUND[theme])
  // The page's theme first, so that what follows the system reads it as it changes
  wc.send('embed:theme', theme)
  emulateTheme(wc, theme)
}

ipcMain.on('embed:message', (e, message: string) => {
  if (message !== 'close') return
  const done = closing.get(e.sender.id)
  if (done) return done()
  // Its own close button (Nextcloud Office's): the app closes the page
  for (const [id, embed] of embeds) if (embed.view.webContents.id === e.sender.id) pageClosed(id)
})

/** Text's buttons for the mobile apps (share, close): Hubbub has its own */
const TEXT_CSS = '#direct-editor .icon-share, #direct-editor .icon-close { display: none !important; }'

/**
 * Shows page `id` in a window (the same page again keeps its state, another one there replaces it) where
 * the app makes room for it; done when it has loaded, an error when it couldn't be (the server answered
 * with an error, or wasn't reached)
 */
export async function showEmbed(
  win: BrowserWindow,
  id: string,
  accountId: string,
  url: string,
  bounds: EmbedBounds,
  openOutside: (url: string) => void,
  theme?: EmbedTheme
): Promise<void> {
  const account = getAccount(accountId)
  if (!account || !isServerPage(account.serverUrl, url) || isLogout(url))
    throw new Error(mt('polish2.files.notServerPage'))
  const shown = embeds.get(id)
  if (shown && shown.accountId === accountId && shown.url === url && shown.win === win) {
    placeEmbed(id, bounds)
    if (theme) setEmbedTheme(id, theme)
    return
  }
  if (shown) closeEmbed(id)
  webSession(accountId)
  const view = new WebContentsView({
    webPreferences: {
      partition: partition(accountId),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true,
      preload: join(__dirname, '../preload/embed.js')
    }
  })
  view.setBackgroundColor(BACKGROUND[theme ?? 'light'])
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
  // Tab goes round inside the page; F6 and Shift+F6 leave it for the app's next or previous part
  wc.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown' || input.key !== 'F6' || input.control || input.meta || input.alt) return
    e.preventDefault()
    if (!win.isDestroyed()) win.webContents.focus()
    pageLeft(id, input.shift)
  })
  win.contentView.addChildView(view)
  embeds.set(id, { view, win, accountId, url, theme })
  if (theme) emulateTheme(wc, theme)
  let status = 0
  wc.once('did-navigate', (_e, _url, code) => (status = code))
  placeEmbed(id, bounds)
  await wc.loadURL(url)
  if (status >= 400) throw new Error(mt('polish2.files.pageNotOpened', { status }))
}

/** Gives the page the keyboard */
export function focusEmbed(id: string): void {
  const embed = embeds.get(id)
  if (embed && !embed.view.webContents.isDestroyed()) embed.view.webContents.focus()
}

/** Follows the room the app keeps for the page (it moves and resizes with the layout) */
export function placeEmbed(id: string, bounds: EmbedBounds): void {
  const embed = embeds.get(id)
  if (!embed || embed.win.isDestroyed()) return
  // The app's layout is in its own (zoomable) pixels; the view is placed in the window's
  const zoom = embed.win.webContents.getZoomFactor()
  embed.view.setBounds({
    x: Math.round(bounds.x * zoom),
    y: Math.round(bounds.y * zoom),
    width: Math.max(0, Math.round(bounds.width * zoom)),
    height: Math.max(0, Math.round(bounds.height * zoom))
  })
  embed.view.setVisible(bounds.width > 0 && bounds.height > 0)
}

/** The pages shown inside the windows (for the development screenshots) */
export const embeddedContents = (): Electron.WebContents[] =>
  [...embeds.values()].map((e) => e.view.webContents)

/** A still image of a page as it shows now (for its place while something of the app is over it) */
export async function snapshotEmbed(id: string): Promise<string | null> {
  const embed = embeds.get(id)
  if (!embed || embed.view.webContents.isDestroyed()) return null
  const image = await embed.view.webContents.capturePage()
  return image.isEmpty() ? null : `data:image/jpeg;base64,${image.toJPEG(90).toString('base64')}`
}

export function reloadEmbed(id: string): void {
  embeds.get(id)?.view.webContents.reload()
}

/** Closes all the pages in a window (it closes), or everywhere */
export function closeEmbeds(win?: BrowserWindow): void {
  for (const [id, embed] of embeds) if (!win || embed.win === win) closeEmbed(id)
}

/**
 * Takes a page away; it closes in the background, once an editor opened alone (Nextcloud Text, Nextcloud
 * Office) has saved and let go of the file
 */
export function closeEmbed(id: string): void {
  const embed = embeds.get(id)
  if (!embed) return
  embeds.delete(id)
  if (!embed.win.isDestroyed()) embed.win.contentView.removeChildView(embed.view)
  const wc = embed.view.webContents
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
      .then((editor) => !editor && finish())
      .catch(finish)
  })
  pagesClosing.push(done)
  void done.then(() => (pagesClosing = pagesClosing.filter((p) => p !== done)))
}

/** Pages taken away and still closing (Hubbub waits for them before it quits) */
export const embedsClosing = (): Promise<void> | null =>
  pagesClosing.length ? Promise.all(pagesClosing).then(() => undefined) : null
