import { screen, type BrowserWindow, type BrowserWindowConstructorOptions } from 'electron'
import { keepOnScreen, secureCallWindow } from './calls'
import { mt } from './i18n'

// The incoming call window (components/calls/IncomingCallWindow.tsx): while a call rings and Hubbub's
// window isn't in front, the call shows in a small window over other apps with Join and Decline, until it's
// answered or ends. Like the Reminders window it is a child window the renderer draws into (frame name
// below), made to float over other apps, on every desktop, without taking the focus from the app you're in.

/** Frame name the renderer uses for the incoming call window */
export const INCOMING_CALL_WINDOW = 'hubbub-incoming-call'

export const INCOMING_WIDTH = 360

export function incomingCallWindowOptions(): BrowserWindowConstructorOptions {
  return {
    width: INCOMING_WIDTH,
    height: 146,
    title: mt('callsUx.incomingWindow'),
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    // macOS: a panel floats over other apps, also in full screen, and clicking it doesn't bring Hubbub's
    // other windows forward
    ...(process.platform === 'darwin' ? { type: 'panel' } : {})
  }
}

export function showIncomingCallWindow(win: BrowserWindow): void {
  secureCallWindow(win)
  // Who's calling stays out of your own screen share
  win.setContentProtection(true)
  // One level over the Reminders and mini call windows (macOS), so a ringing call is never under them
  win.setAlwaysOnTop(true, 'floating', 1)
  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
  }
  const bounds = win.getBounds()
  const at = keepOnScreen(bounds, screen.getDisplayMatching(bounds).workArea, 'top')
  if (at.x !== bounds.x || at.y !== bounds.y) win.setPosition(at.x, at.y)
  win.showInactive()
}
