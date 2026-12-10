import { screen, type BrowserWindow, type BrowserWindowConstructorOptions } from 'electron'
import { keepOnScreen, secureCallWindow } from './calls'
import { mt } from './i18n'

// The Reminders window (components/reminders/RemindersWindow.tsx): event reminders that stay until you
// snooze or dismiss them, like Outlook's and macOS Calendar's. Like the mini call window it is a child
// window the renderer draws into (frame name below); here it is made to float over other apps, on every
// desktop, and to show without taking the focus from the app you're in.

/** Frame name the renderer uses for the Reminders window */
export const REMINDERS_WINDOW = 'hubbub-reminders'

export const REMINDERS_WIDTH = 360

export function remindersWindowOptions(): BrowserWindowConstructorOptions {
  return {
    width: REMINDERS_WIDTH,
    height: 160,
    title: mt('notify.remindersWindow'),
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

export function showRemindersWindow(win: BrowserWindow): void {
  secureCallWindow(win)
  // What's on your calendar stays out of your own screen share
  win.setContentProtection(true)
  win.setAlwaysOnTop(true, 'floating')
  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
  }
  const bounds = win.getBounds()
  const at = keepOnScreen(bounds, screen.getDisplayMatching(bounds).workArea)
  if (at.x !== bounds.x || at.y !== bounds.y) win.setPosition(at.x, at.y)
  win.showInactive()
}
