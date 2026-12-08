import { app, Notification, shell, type BrowserWindow } from 'electron'
import type { NotifyOptions, NotifyResult } from '@shared/ipc'
import { mt } from './i18n'

// Desktop notifications, shown from the main process: here the operating system says when it refuses
// one (macOS: notifications turned off for Hubbub, or an unsigned development build), which the
// renderer's own notifications keep quiet about. Clicks go back to the renderer by id.

/** Shown notifications, so they aren't garbage collected (and their clicks lost) while on screen */
const live = new Map<string, Notification>()
/** By tag: a newer notification with the same tag replaces the older one */
const tagged = new Map<string, string>()

function forget(id: string): void {
  live.delete(id)
  for (const [tag, other] of tagged) if (other === id) tagged.delete(tag)
}

function refusal(message: string): string {
  // UNErrorDomain error 1: UNErrorCodeNotificationsNotAllowed
  if (process.platform === 'darwin' && /UNErrorDomain error 1\b/.test(message)) {
    return app.isPackaged
      ? 'macOS doesn’t allow Hubbub to show notifications. Turn them on in System Settings → Notifications → Hubbub.'
      : 'macOS doesn’t allow notifications from development builds (the Electron app isn’t signed). The installed Hubbub can show them.'
  }
  return message
}

export function showNotification(
  id: string,
  opts: NotifyOptions,
  getWindow: () => BrowserWindow | null
): Promise<NotifyResult> {
  if (!Notification.isSupported()) {
    return Promise.resolve({ shown: false, reason: mt('polish2.update.noNotifications') })
  }
  if (opts.tag) {
    const older = tagged.get(opts.tag)
    if (older) live.get(older)?.close()
    tagged.set(opts.tag, id)
  }
  const n = new Notification({ title: opts.title, body: opts.body ?? '', silent: !!opts.silent })
  live.set(id, n)
  n.on('click', () => {
    getWindow()?.webContents.send('notify:click', id)
    forget(id)
  })
  n.on('close', () => forget(id))
  return new Promise((resolve) => {
    // Not every system says when a notification is on screen
    const timer = setTimeout(() => resolve({ shown: true }), 5_000)
    n.on('show', () => {
      clearTimeout(timer)
      resolve({ shown: true })
    })
    n.on('failed', (_e, error) => {
      clearTimeout(timer)
      forget(id)
      resolve({ shown: false, reason: refusal(String(error)) })
    })
    n.show()
  })
}

/** The system's notification settings */
export function openNotificationSettings(): void {
  if (process.platform === 'darwin') {
    void shell.openExternal('x-apple.systempreferences:com.apple.Notifications-Settings.extension')
  } else if (process.platform === 'win32') {
    void shell.openExternal('ms-settings:notifications')
  }
}
