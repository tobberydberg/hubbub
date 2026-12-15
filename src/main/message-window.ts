import { BrowserWindow, screen, type BrowserWindowConstructorOptions } from 'electron'
import { secureCallWindow } from './calls'
import { composeWindowBounds } from './compose-window'
import { mt } from './i18n'
import { readJson, writeJson } from './storage'

// A message read in a window of its own (components/mail/MessageWindow.tsx): a child window the renderer
// draws into, one per message, like a message being written (compose-window.ts). It opens where the last
// one was left and as large, a little further down and right when one is there already.

/** The start of the frame names the renderer gives message windows ("hubbub-message-<id>") */
export const MESSAGE_WINDOW = 'hubbub-message-'

const FILE = 'message-window.json'
const messageWindows = new WeakSet<BrowserWindow>()

interface Bounds {
  x?: number
  y?: number
  width: number
  height: number
}

export const isMessageWindow = (frameName: string): boolean =>
  frameName.startsWith(MESSAGE_WINDOW) && frameName.length > MESSAGE_WINDOW.length

export function messageWindowOptions(): BrowserWindowConstructorOptions {
  const saved = readJson<Bounds | null>(FILE, null)
  const open = BrowserWindow.getAllWindows().filter((w) => messageWindows.has(w)).length
  const area =
    saved?.x !== undefined && saved.y !== undefined
      ? screen.getDisplayMatching({ x: saved.x, y: saved.y, width: saved.width, height: saved.height })
          .workArea
      : screen.getPrimaryDisplay().workArea
  return {
    ...composeWindowBounds(saved ?? { width: 860, height: 760 }, open, area),
    minWidth: 420,
    minHeight: 360,
    title: mt('dialogs.messageWindow'),
    autoHideMenuBar: true,
    resizable: true
  }
}

/** A message window opened: kept from navigating, and where it's moved to and how large is remembered */
export function trackMessageWindow(win: BrowserWindow): void {
  secureCallWindow(win)
  messageWindows.add(win)
  const save = (): void => {
    if (win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return
    writeJson(FILE, win.getNormalBounds())
  }
  win.on('resized', save)
  win.on('moved', save)
  win.on('close', save)
}
