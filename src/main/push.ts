import type { BrowserWindow } from 'electron'
import { getAccount, getCredentials } from './accounts'

// Live updates from Nextcloud's push server (the notify_push app), when the server has one: it tells
// connected clients right away when there is a new notification, activity (calendar and file changes)
// or a changed file, so Hubbub checks then instead of waiting for its next round. The app password is
// sent only to the push server of the account's own server.

export type PushEvent = 'notification' | 'activity' | 'file'

interface Connection {
  url: string
  socket: WebSocket | null
  retry: ReturnType<typeof setTimeout> | null
  delay: number
  stopped: boolean
  authenticated: boolean
}

const connections = new Map<string, Connection>()

const EVENTS: Record<string, PushEvent> = {
  notify_notification: 'notification',
  notify_activity: 'activity',
  notify_file: 'file'
}

/**
 * Only the push server on the same host as the account's server gets the credentials, and unencrypted
 * only when the server itself is
 */
function allowed(accountId: string, url: string): boolean {
  const account = getAccount(accountId)
  if (!account) return false
  try {
    const push = new URL(url)
    const server = new URL(account.serverUrl)
    const secure = server.protocol === 'https:'
    return (
      (push.protocol === 'wss:' || (!secure && push.protocol === 'ws:')) && push.hostname === server.hostname
    )
  } catch {
    return false
  }
}

function open(accountId: string, c: Connection, getWindow: () => BrowserWindow | null): void {
  if (c.stopped) return
  const send = (type: PushEvent | 'connected' | 'disconnected'): void =>
    getWindow()?.webContents.send('push:event', accountId, type)
  let socket: WebSocket
  try {
    socket = new WebSocket(c.url)
  } catch {
    return schedule(accountId, c, getWindow)
  }
  c.socket = socket
  c.authenticated = false
  socket.addEventListener('open', () => {
    const creds = getCredentials(accountId)
    socket.send(creds.loginName)
    socket.send(creds.appPassword)
  })
  socket.addEventListener('message', (e) => {
    const data = typeof e.data === 'string' ? e.data : ''
    if (data === 'authenticated') {
      c.authenticated = true
      c.delay = 5_000
      send('connected')
      return
    }
    if (data.startsWith('err')) {
      // Wrong credentials won't get better by asking again soon
      c.delay = 30 * 60_000
      socket.close()
      return
    }
    const type = EVENTS[data.split(' ')[0]]
    if (type) send(type)
  })
  socket.addEventListener('close', () => {
    if (c.socket !== socket) return
    c.socket = null
    if (c.authenticated) send('disconnected')
    schedule(accountId, c, getWindow)
  })
  socket.addEventListener('error', () => socket.close())
}

function schedule(accountId: string, c: Connection, getWindow: () => BrowserWindow | null): void {
  if (c.stopped || c.retry) return
  c.retry = setTimeout(() => {
    c.retry = null
    open(accountId, c, getWindow)
  }, c.delay)
  c.delay = Math.min(c.delay * 2, 5 * 60_000)
}

/** Connects an account to its push server (again, if the address changed); false when not allowed */
export function startPush(accountId: string, url: string, getWindow: () => BrowserWindow | null): boolean {
  if (!allowed(accountId, url)) return false
  const existing = connections.get(accountId)
  if (existing && existing.url === url && !existing.stopped) {
    // The window started again (reloaded) and doesn't know yet that it is connected
    if (existing.authenticated && existing.socket)
      getWindow()?.webContents.send('push:event', accountId, 'connected')
    return true
  }
  stopPush(accountId)
  const c: Connection = { url, socket: null, retry: null, delay: 5_000, stopped: false, authenticated: false }
  connections.set(accountId, c)
  open(accountId, c, getWindow)
  return true
}

export function stopPush(accountId: string): void {
  const c = connections.get(accountId)
  if (!c) return
  c.stopped = true
  if (c.retry) clearTimeout(c.retry)
  c.socket?.close()
  connections.delete(accountId)
}
