import { app, type BrowserWindow } from 'electron'
import { incomingLinkIn, isHubbubLink, isMailtoLink, LINK_SCHEME } from '@shared/deep-link'

// Hubbub links (hubbub://…) and email links (mailto:, when Hubbub is the mail app or one is clicked in
// Hubbub) from other apps. macOS hands them over in "open-url", Windows and Linux on
// the command line: of this start, or of a second start that the running Hubbub is told about. They
// wait here until the window asks for them, so a link that starts Hubbub is opened once it has loaded.

const waiting: string[] = []
let getWindow: () => BrowserWindow | null = () => null

/** Takes a link from outside: brings the window up and tells it there is a link to open */
export function receiveLink(link: string): void {
  if (!isHubbubLink(link) && !isMailtoLink(link)) return
  // A few at a time is plenty; a flood of links is not something to open
  if (waiting.length >= 5) waiting.shift()
  waiting.push(link)
  const win = getWindow()
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  win.webContents.send('app:deepLink')
}

/** The links waiting to be opened, now handed to the window */
export function takeLinks(): string[] {
  return waiting.splice(0)
}

/** Listens for links; called before the app is ready, so the link that starts Hubbub on macOS isn't lost */
export function listenForLinks(window: () => BrowserWindow | null): void {
  getWindow = window
  app.on('open-url', (e, url) => {
    e.preventDefault()
    receiveLink(url)
  })
  const link = incomingLinkIn(process.argv)
  if (link) receiveLink(link)
  // A developer's way to try a link without registering the scheme (see CONTRIBUTING.md)
  if (!app.isPackaged && process.env.HUBBUB_OPEN_LINK) receiveLink(process.env.HUBBUB_OPEN_LINK)
}

/**
 * Makes Hubbub the app for hubbub:// links. The installed app only: a development build doing so
 * would take the links from the installed Hubbub. On macOS the app's Info.plist already says so.
 */
export function registerLinkScheme(): void {
  if (app.isPackaged && process.platform !== 'darwin') app.setAsDefaultProtocolClient(LINK_SCHEME)
}
