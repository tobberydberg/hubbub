import { BrowserWindow, screen, type BrowserWindowConstructorOptions } from 'electron'
import { keepOnScreen, secureCallWindow } from './calls'
import { mt } from './i18n'
import { readJson, writeJson } from './storage'

// A message being written in a window of its own (components/mail/ComposeWindow.tsx): like the popped-out
// call it is a child window the renderer draws into, one per message (frame names below). It opens where
// the last one was left and as large, a little further down and right when one is there already.

/** The start of the frame names the renderer gives message windows ("hubbub-compose-<id>") */
export const COMPOSE_WINDOW = 'hubbub-compose-'

const FILE = 'compose-window.json'
const composeWindows = new WeakSet<BrowserWindow>()
const MIN = { width: 480, height: 420 }

interface Bounds {
  x?: number
  y?: number
  width: number
  height: number
}

export const isComposeWindow = (frameName: string): boolean =>
  frameName.startsWith(COMPOSE_WINDOW) && frameName.length > COMPOSE_WINDOW.length

/** Where a new message window goes: where the last one was left (on a screen that's there), cascaded */
export function composeWindowBounds(
  saved: Bounds | null,
  open: number,
  area: Bounds & { x: number; y: number }
): Bounds {
  const width = Math.max(MIN.width, Math.min(saved?.width ?? 760, area.width))
  const height = Math.max(MIN.height, Math.min(saved?.height ?? 700, area.height))
  if (saved?.x === undefined || saved.y === undefined) return { width, height }
  const step = 28 * open
  const at = keepOnScreen({ x: saved.x + step, y: saved.y + step, width, height }, area)
  // Its title bar on the screen
  const y = Math.max(area.y, Math.min(at.y, area.y + area.height - height))
  return { x: Math.max(area.x, at.x), y, width, height }
}

export function composeWindowOptions(): BrowserWindowConstructorOptions {
  const saved = readJson<Bounds | null>(FILE, null)
  const open = BrowserWindow.getAllWindows().filter((w) => composeWindows.has(w)).length
  const area =
    saved?.x !== undefined && saved.y !== undefined
      ? screen.getDisplayMatching({ x: saved.x, y: saved.y, width: saved.width, height: saved.height })
          .workArea
      : screen.getPrimaryDisplay().workArea
  return {
    ...composeWindowBounds(saved, open, area),
    minWidth: MIN.width,
    minHeight: MIN.height,
    title: mt('dialogs.composeWindow'),
    autoHideMenuBar: true,
    resizable: true
  }
}

/**
 * A message window opened: kept from navigating, and where it's moved to and how large is remembered.
 * Closed with something unsaved in it, the window asks first (its page holds the close back); quitting
 * Hubbub never waits for that, the message is kept as it is.
 */
export function trackComposeWindow(win: BrowserWindow, quitting: () => boolean): void {
  secureCallWindow(win)
  composeWindows.add(win)
  win.webContents.on('will-prevent-unload', (e) => {
    if (quitting()) e.preventDefault()
  })
  const save = (): void => {
    if (win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return
    writeJson(FILE, win.getNormalBounds())
  }
  win.on('resized', save)
  win.on('moved', save)
  win.on('close', save)
}
