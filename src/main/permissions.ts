import { app, session, type Session, type WebContents } from 'electron'
import { isAppUrl } from './app-protocol'

// What web pages may ask of the computer (camera, microphone, screen, location, notifications, the
// clipboard, USB …) is refused unless it's on a list here. Electron's default is to allow everything, to
// every page in every session.
//
// - Hubbub's own windows (the main window, and the popped-out call it draws) get what Hubbub uses: camera
//   and microphone for calls, sharing the screen, choosing the speaker, copying, and full screen (a
//   shared screen or a video).
// - Pages of a server shown inside Hubbub (a whiteboard, a document) have a session of their own, with
//   their own short list (see nextcloud-window.ts).
// - Every other session only makes requests and shows nothing: everything is refused.

/** What Hubbub's own windows may do */
export const OWN_PERMISSIONS: ReadonlySet<string> = new Set([
  // Camera and microphone (calls, voice messages), and telling the devices apart by name
  'media',
  // Sharing the screen or a window in a call (Hubbub's own picker chooses what)
  'display-capture',
  // Sending the call's sound to the chosen speaker or headset
  'speaker-selection',
  // Copy buttons
  'clipboard-sanitized-write',
  // A shared screen, a video or a picture across the whole screen
  'fullscreen'
])

export interface Asking {
  permission: string
  /** One of Hubbub's own windows asks (not a page of a server shown inside it) */
  ownWindow: boolean
  /** The window's own page asks, not a frame inside it (a mail's content is shown in one) */
  mainFrame: boolean
}

/** Whether a permission is given, in the session of Hubbub's own windows */
export function allowsPermission({ permission, ownWindow, mainFrame }: Asking): boolean {
  return ownWindow && mainFrame && OWN_PERMISSIONS.has(permission)
}

/**
 * Whether an address is Hubbub's own page: on app://hubbub/, or the development server's. `legacyPage` is
 * the window's file:// page, for a start where the stored data couldn't be moved to app://hubbub/ (see
 * origin-migration.ts) and the window was loaded the old way.
 */
export function isOwnPage(url: string | undefined, devUrl: string | undefined, legacyPage?: string): boolean {
  if (!url) return false
  try {
    const page = new URL(url)
    if (isAppUrl(page)) return true
    if (legacyPage && page.protocol === 'file:') return page.href.replace(/[?#].*$/, '') === legacyPage
    return !!devUrl && page.origin === new URL(devUrl).origin
  } catch {
    return false
  }
}

const devUrl = (): string | undefined => (app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL'])
let legacyPage: string | undefined
/** This start, the window is on its file:// page (the stored data couldn't be moved) */
export function useLegacyPage(page: string): void {
  legacyPage = page
}
/** Whether an address is Hubbub's own page, in this start */
export const ownPage = (url: string | undefined): boolean => isOwnPage(url, devUrl(), legacyPage)

const refused = new Set<string>()
/** Said once per kind: something asking for what it doesn't get is worth knowing when a feature fails */
function note(permission: string, where: string): void {
  const key = `${permission}/${where}`
  if (refused.has(key)) return
  refused.add(key)
  console.warn(`Refused the permission "${permission}" (${where})`)
}

/**
 * Refuses by default, in every session there is and will be. `isOwnWindow` tells Hubbub's own windows
 * (the main window and the popped-out call) from anything else that might load in the default session.
 */
export function installPermissionHandlers(isOwnWindow: (contents: WebContents) => boolean): void {
  const own = (s: Session): void => {
    s.setPermissionRequestHandler((contents, permission, callback, details) => {
      const ok = allowsPermission({
        permission,
        ownWindow: !!contents && isOwnWindow(contents),
        mainFrame: details.isMainFrame
      })
      if (!ok) note(permission, 'asked in a Hubbub window')
      callback(ok)
    })
    s.setPermissionCheckHandler((contents, permission, origin, details) => {
      // Some checks come without the window (asked for the page's address only)
      const ownWindow = contents ? isOwnWindow(contents) : ownPage(details.requestingUrl ?? origin)
      const ok = allowsPermission({ permission, ownWindow, mainFrame: details.isMainFrame !== false })
      if (!ok) note(permission, 'checked in a Hubbub window')
      return ok
    })
    // USB, serial ports, HID and Bluetooth devices: never
    s.setDevicePermissionHandler(() => false)
  }
  const none = (s: Session): void => {
    // A session that shows pages of a server puts its own list in place of this (nextcloud-window.ts)
    s.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
    s.setPermissionCheckHandler(() => false)
    s.setDevicePermissionHandler(() => false)
  }
  app.on('session-created', (s) => (s === session.defaultSession ? own(s) : none(s)))
  void app.whenReady().then(() => own(session.defaultSession))
}
