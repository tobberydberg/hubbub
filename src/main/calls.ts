import {
  app,
  desktopCapturer,
  powerSaveBlocker,
  screen,
  shell,
  systemPreferences,
  type BrowserWindow,
  type BrowserWindowConstructorOptions,
  type DesktopCapturerSource,
  type Session
} from 'electron'
import type { ScreenSource } from '@shared/ipc'
import { mt } from './i18n'

// Main-process side of calls: operating system permissions, staying awake, and hanging up before
// the app quits (otherwise the others see us in the call until the server times us out).

const HANGUP_TIMEOUT = 3000

let blocker: number | null = null
let active = false
let hangingUp = false

/** Development aid: fake camera and microphone, so calls can be tested without devices or prompts. */
export function useFakeMediaForTests(): void {
  if (app.isPackaged || !process.env.HUBBUB_FAKE_MEDIA) return
  app.commandLine.appendSwitch('use-fake-device-for-media-stream')
  app.commandLine.appendSwitch('use-fake-ui-for-media-stream')
  // A .y4m or .mjpeg video as the camera, instead of the test pattern
  if (process.env.HUBBUB_FAKE_VIDEO) {
    app.commandLine.appendSwitch('use-file-for-fake-video-capture', process.env.HUBBUB_FAKE_VIDEO)
  }
}

export async function mediaAccess(kind: 'microphone' | 'camera'): Promise<boolean> {
  if (process.platform !== 'darwin') return true
  if (systemPreferences.getMediaAccessStatus(kind) === 'granted') return true
  return systemPreferences.askForMediaAccess(kind)
}

/** Frame name the renderer uses for the popped-out call window */
export const CALL_WINDOW = 'hubbub-call'

/**
 * The popped-out call is a child window of the main renderer (opened with window.open), so it
 * shares the running call: the renderer draws into it, and media never has to move between processes.
 */
export function callWindowOptions(): BrowserWindowConstructorOptions {
  return {
    width: 960,
    height: 640,
    minWidth: 420,
    minHeight: 320,
    title: mt('dialogs.callWindow'),
    backgroundColor: '#111317',
    autoHideMenuBar: true
  }
}

export function secureCallWindow(win: BrowserWindow): void {
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
}

// --- The mini call window ----------------------------------------------------------
// While Hubbub's window with the call is not in front, a small window on top of other apps shows who is
// talking and the main call buttons. Like the popped-out call it is a child window the renderer draws into
// (frame name below), so it shows the call's video without moving any media; the renderer opens it at the
// place it was last left (window.open's left/top) and closes it when the call is in front again.

/** Frame name the renderer uses for the mini call window */
export const CALL_MINI_WINDOW = 'hubbub-call-mini'

export const MINI_WIDTH = 320
export const MINI_HEIGHT = 228

export function miniWindowOptions(): BrowserWindowConstructorOptions {
  return {
    width: MINI_WIDTH,
    height: MINI_HEIGHT,
    title: mt('callsUx.miniWindow'),
    backgroundColor: '#111317',
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    // Shown without taking the focus from the app in front (see showMiniWindow)
    show: false,
    // macOS: a panel floats over other apps, also in full screen, and clicking it doesn't bring Hubbub's
    // other windows forward
    ...(process.platform === 'darwin' ? { type: 'panel' } : {})
  }
}

/**
 * Keeps a window of `size` at `at` on a screen: inside `area` (a display's work area), else in its bottom
 * (or top) right corner
 */
export function keepOnScreen(
  at: { x: number; y: number; width: number; height: number },
  area: { x: number; y: number; width: number; height: number },
  corner: 'bottom' | 'top' = 'bottom'
): { x: number; y: number } {
  const inside =
    at.x >= area.x - at.width / 2 &&
    at.y >= area.y &&
    at.x + at.width / 2 <= area.x + area.width &&
    at.y + at.height / 2 <= area.y + area.height
  if (inside) return { x: at.x, y: at.y }
  const x = area.x + area.width - at.width - 24
  return { x, y: corner === 'top' ? area.y + 24 : area.y + area.height - at.height - 24 }
}

export function showMiniWindow(win: BrowserWindow): void {
  secureCallWindow(win)
  // Not in your own screen share, where the system lets an app say so (macOS, Windows 10 2004 and later)
  win.setContentProtection(true)
  // Over other apps' windows; on macOS on every desktop (Space), also over an app in full screen
  win.setAlwaysOnTop(true, 'floating')
  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
  }
  // A place remembered on a screen that's no longer there
  const bounds = win.getBounds()
  const area = screen.getDisplayMatching(bounds).workArea
  const at = keepOnScreen(bounds, area)
  if (at.x !== bounds.x || at.y !== bounds.y) win.setPosition(at.x, at.y)
  win.showInactive()
}

export function setCallActive(value: boolean, getWindow: () => BrowserWindow | null): void {
  active = value
  // Keep timers (speaking detection, signaling retries) running at full speed while the main window
  // is hidden, e.g. when only the popped-out call is visible
  getWindow()?.webContents.setBackgroundThrottling(!value)
  if (value && blocker === null) blocker = powerSaveBlocker.start('prevent-app-suspension')
  if (!value && blocker !== null) {
    powerSaveBlocker.stop(blocker)
    blocker = null
  }
  if (!value && hangingUp) app.quit()
}

/** Call from before-quit: returns true if quitting must wait for the call to end. */
export function hangUpBeforeQuit(getWindow: () => BrowserWindow | null): boolean {
  const win = getWindow()
  if (!active || hangingUp || !win) return false
  hangingUp = true
  win.webContents.send('calls:hangup')
  setTimeout(() => {
    active = false
    app.quit()
  }, HANGUP_TIMEOUT)
  return true
}

// --- Screen sharing ---------------------------------------------------------------
// Hubbub shows its own picker: the renderer lists the sources, the user picks one, and the
// renderer's getDisplayMedia() call is then answered with that source.

let sources = new Map<string, DesktopCapturerSource>()
let chosen: string | null = null

export async function screenSources(): Promise<ScreenSource[]> {
  // Test aid (see useFakeMediaForTests): a fake source that shares the requesting page itself.
  // Listing real sources would make macOS ask for the Screen Recording permission.
  if (!app.isPackaged && process.env.HUBBUB_FAKE_MEDIA) {
    return [{ id: TEST_SOURCE, name: 'Test screen', kind: 'screen', thumbnail: '' }]
  }
  const list = await desktopCapturer.getSources({
    types: ['screen', 'window'],
    thumbnailSize: { width: 320, height: 180 },
    fetchWindowIcons: true
  })
  sources = new Map(list.map((s) => [s.id, s]))
  return list
    .filter((s) => !s.thumbnail.isEmpty())
    .map((s) => ({
      id: s.id,
      name: s.name,
      kind: s.id.startsWith('screen:') ? 'screen' : 'window',
      thumbnail: s.thumbnail.toDataURL(),
      icon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : undefined
    }))
}

const TEST_SOURCE = 'test:frame'

export function chooseScreenSource(id: string | null): void {
  chosen = id
}

/** macOS needs the Screen Recording permission; elsewhere sharing just works. */
export function screenAccess(): 'granted' | 'denied' | 'unknown' {
  if (process.platform !== 'darwin') return 'granted'
  const status = systemPreferences.getMediaAccessStatus('screen')
  return status === 'granted'
    ? 'granted'
    : status === 'denied' || status === 'restricted'
      ? 'denied'
      : 'unknown'
}

export function openScreenSettings(): void {
  if (process.platform === 'darwin') {
    void shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture')
  }
}

export function handleDisplayMedia(s: Session): void {
  s.setDisplayMediaRequestHandler((request, callback) => {
    if (chosen === TEST_SOURCE && request.frame) {
      chosen = null
      callback({ video: request.frame })
      return
    }
    const source = chosen ? sources.get(chosen) : undefined
    chosen = null
    // An empty answer rejects the renderer's request
    callback(source ? { video: source } : {})
  })
}
