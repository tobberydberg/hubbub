import { startPush, stopPush } from './push'
import { openNotificationSettings, showNotification } from './notify'
import { app, BrowserWindow, ipcMain, powerMonitor, session, shell, type IpcMainInvokeEvent } from 'electron'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { hubbubLinkIn, isHubbubLink } from '@shared/deep-link'
import type {
  CalendarSourceInput,
  DesktopSettings,
  ImapSettings,
  NotifyOptions,
  OcsRequest,
  UploadRequest,
  UploadResult
} from '@shared/ipc'
import {
  addWithAppPassword,
  cancelLogin,
  completeLogin,
  getAccount,
  getCredentials,
  listAccounts,
  loadAccounts,
  removeAccount,
  reorderAccounts,
  startLogin,
  updateAccount
} from './accounts'
import {
  listTrustedCertificates,
  rejectedCertificate,
  removeTrustedCertificate,
  trustCertificate,
  withCertificateTrust
} from './certificates'
import {
  CALL_WINDOW,
  callWindowOptions,
  chooseScreenSource,
  handleDisplayMedia,
  hangUpBeforeQuit,
  mediaAccess,
  openScreenSettings,
  screenAccess,
  screenSources,
  secureCallWindow,
  setCallActive,
  useFakeMediaForTests
} from './calls'
import { installContextMenu } from './context-menu'
import { closeNextcloudWindows, openNextcloudWindow } from './nextcloud-window'
import { downloadFile, showDownloaded } from './downloads'
import {
  applySettings,
  getSettings,
  keepRunningOnClose,
  launchedAtLogin,
  setSettings,
  setTrayUnread,
  showWindow
} from './desktop'
import {
  abortRequest,
  addAccountEmail,
  davAddressBooks,
  davBookingPage,
  roomAvatarUpload,
  mailInvitationAttachment,
  davCalendarColor,
  davCalendars,
  davContacts,
  davExportCalendar,
  davFolder,
  davEvents,
  davTasks,
  davFreeBusy,
  davRooms,
  davMakeTaskList,
  davRecentFiles,
  davMkcol,
  davObject,
  davFindByUid,
  davPrincipalAddresses,
  davUpload,
  ocsRequest
} from './http'
import { openIcs, saveIcs } from './ics-files'
import {
  listSources,
  removeSource,
  removeSourcesOf,
  saveSource,
  sourceCalendars,
  sourceEvents,
  sourceFeed,
  testSource
} from './calendar-sources'
import { getImapSettings, imapInvitations, removeImapSettings, setImapSettings, testImap } from './imap'
import { handleMediaProtocol, registerMediaScheme } from './media'
import { listenForLinks, receiveLink, registerLinkScheme, takeLinks } from './deep-link'
import { buildMenu } from './menu'
import { readJson, writeJson } from './storage'
import { checkForUpdates, initUpdater, installUpdate } from './updater'

const APP_ID = 'io.github.tobberydberg.hubbub'

// Development aids: a separate profile directory, and automated screenshots (see CONTRIBUTING.md)
if (process.env.HUBBUB_USER_DATA) app.setPath('userData', process.env.HUBBUB_USER_DATA)
if (!app.isPackaged && process.env.HUBBUB_DOWNLOADS) app.setPath('downloads', process.env.HUBBUB_DOWNLOADS)
useFakeMediaForTests()

interface WindowState {
  x?: number
  y?: number
  width: number
  height: number
  maximized?: boolean
}

let mainWindow: BrowserWindow | null = null
let quitting = false

registerMediaScheme()

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', (_e, argv) => {
    showWindow(() => mainWindow)
    const link = hubbubLinkIn(argv)
    if (link) receiveLink(link)
  })
  listenForLinks(() => mainWindow)
}

function isSafeExternalUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url)
    return protocol === 'https:' || protocol === 'http:' || protocol === 'mailto:'
  } catch {
    return false
  }
}

function openOutside(url: string): void {
  if (isSafeExternalUrl(url)) void shell.openExternal(url)
}

function createWindow(): void {
  const state = readJson<WindowState>('window-state.json', { width: 1280, height: 820 })
  const isMac = process.platform === 'darwin'

  mainWindow = new BrowserWindow({
    x: state.x,
    y: state.y,
    width: state.width,
    height: state.height,
    minWidth: 760,
    minHeight: 480,
    show: false,
    title: 'Hubbub',
    backgroundColor: '#1e325c',
    autoHideMenuBar: !isMac,
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    trafficLightPosition: isMac ? { x: 14, y: 12 } : undefined,
    icon: isMac ? undefined : join(__dirname, '../../resources/icon.png'),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true
    }
  })

  if (state.maximized) mainWindow.maximize()
  mainWindow.once('ready-to-show', () => {
    if (!app.isPackaged && process.env.HUBBUB_SCREENSHOT) {
      // Automated screenshots must not steal focus from whatever the developer is doing
      mainWindow?.showInactive()
      void captureScreenshot(process.env.HUBBUB_SCREENSHOT)
    } else if (!(launchedAtLogin() && keepRunningOnClose())) {
      mainWindow?.show()
    }
  })

  const saveState = (): void => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    const b = mainWindow.getNormalBounds()
    writeJson('window-state.json', { ...b, maximized: mainWindow.isMaximized() } satisfies WindowState)
  }
  mainWindow.on('resized', saveState)
  mainWindow.on('moved', saveState)
  mainWindow.on('maximize', saveState)
  mainWindow.on('unmaximize', saveState)

  mainWindow.on('close', (e) => {
    saveState()
    // macOS convention, and the tray on Windows/Linux: closing the window keeps the app running
    if (!quitting && keepRunningOnClose()) {
      e.preventDefault()
      mainWindow?.hide()
    }
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })
  mainWindow.on('focus', () => mainWindow?.flashFrame(false))

  installContextMenu(mainWindow, isSafeExternalUrl)

  // Never open new Electron windows, except the popped-out call; send links to the default browser
  mainWindow.webContents.setWindowOpenHandler(({ url, frameName }) => {
    if (url === 'about:blank' && frameName === CALL_WINDOW) {
      return { action: 'allow', overrideBrowserWindowOptions: callWindowOptions() }
    }
    // A Hubbub link in a message opens in Hubbub, like one from another app
    if (isHubbubLink(url)) receiveLink(url)
    else if (isSafeExternalUrl(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('did-create-window', (child, { frameName }) => {
    if (frameName === CALL_WINDOW) secureCallWindow(child)
    else child.close()
  })
  mainWindow.webContents.on('will-navigate', (e, url) => {
    const devUrl = process.env['ELECTRON_RENDERER_URL']
    if (devUrl && url.startsWith(devUrl)) return
    e.preventDefault()
    if (isHubbubLink(url)) receiveLink(url)
    else if (isSafeExternalUrl(url)) shell.openExternal(url)
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devUrl) {
    mainWindow.loadURL(devUrl)
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

async function captureScreenshot(file: string): Promise<void> {
  const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
  await wait(Number(process.env.HUBBUB_SCREENSHOT_DELAY ?? 4000))
  if (process.env.HUBBUB_SCREENSHOT_JS) {
    const result = await mainWindow?.webContents.executeJavaScript(process.env.HUBBUB_SCREENSHOT_JS)
    if (result !== undefined) console.log('[screenshot-js]', JSON.stringify(result))
    await wait(2500)
  }
  const image = await mainWindow?.webContents.capturePage()
  if (image) writeFileSync(file, image.toPNG())
  // Other windows (the popped-out call) next to it, as name-2.png, …
  const others = BrowserWindow.getAllWindows().filter((w) => w !== mainWindow)
  for (const [i, win] of others.entries()) {
    writeFileSync(file.replace(/(\.png)?$/, `-${i + 2}.png`), (await win.webContents.capturePage()).toPNG())
  }
  app.quit()
}

/** Only accept IPC from our own renderer. */
function trusted(event: IpcMainInvokeEvent): boolean {
  return !!mainWindow && event.sender === mainWindow.webContents
}

function handle<A extends unknown[], R>(channel: string, fn: (...args: A) => R | Promise<R>): void {
  ipcMain.handle(channel, (event, ...args) => {
    if (!trusted(event)) throw new Error('Untrusted sender')
    return fn(...(args as A))
  })
}

function registerIpc(): void {
  handle('accounts:list', () => listAccounts())
  handle('accounts:startLogin', (serverUrl: string) => startLogin(serverUrl))
  handle('accounts:completeLogin', (flowId: string, label: string) => completeLogin(flowId, label))
  handle('accounts:cancelLogin', (flowId: string) => cancelLogin(flowId))
  handle('accounts:addWithAppPassword', (url: string, login: string, pw: string, label: string) =>
    addWithAppPassword(url, login, pw, label)
  )
  handle('accounts:update', (id: string, patch: { label?: string; color?: string }) =>
    updateAccount(id, patch)
  )
  handle('accounts:reorder', (ids: string[]) => reorderAccounts(ids))
  handle('accounts:addEmail', (id: string, email: string, password?: string) => {
    const account = getAccount(id)
    if (!account) throw new Error('Unknown account')
    return addAccountEmail(getCredentials(id), account.userId, email, password)
  })
  handle('accounts:remove', (id: string) => {
    stopPush(id)
    closeNextcloudWindows(id)
    removeImapSettings(id)
    removeSourcesOf(id)
    return removeAccount(id)
  })

  handle('ocs:request', (req: OcsRequest) => ocsRequest(getCredentials(req.accountId), req))
  handle('ocs:abort', (requestId: string) => abortRequest(requestId))
  handle('talk:roomAvatar', (accountId: string, token: string, data: Uint8Array, type: string) =>
    roomAvatarUpload(getCredentials(accountId), token, data, type)
  )
  handle('mail:invitationAttachment', (accountId: string, ics: string) =>
    mailInvitationAttachment(getCredentials(accountId), String(ics))
  )

  handle('dav:calendars', (accountId: string) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return davCalendars(getCredentials(accountId), account.userId)
  })
  handle('dav:calendarColor', (accountId: string, href: string, color: string) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return davCalendarColor(getCredentials(accountId), account.userId, href, color)
  })
  handle('dav:bookingPage', (accountId: string, token: string) =>
    davBookingPage(getCredentials(accountId), token)
  )
  handle('sources:list', () => listSources())
  handle('sources:test', (input: CalendarSourceInput) => testSource(input))
  handle('sources:save', (input: CalendarSourceInput) => {
    if (!getAccount(input.accountId)) throw new Error('Unknown account')
    return saveSource(input)
  })
  handle('sources:remove', (id: string) => removeSource(id))
  handle('sources:feed', (id: string, tag?: string) => sourceFeed(id, tag))
  handle('sources:calendars', (id: string) => sourceCalendars(id))
  handle('sources:events', (id: string, href: string, start: string, end: string) =>
    sourceEvents(id, href, start, end)
  )
  handle('imap:get', (accountId: string) => getImapSettings(accountId))
  handle('imap:set', (accountId: string, settings: ImapSettings, password?: string) => {
    if (!getAccount(accountId)) throw new Error('Unknown account')
    setImapSettings(accountId, settings, password)
  })
  handle('imap:remove', (accountId: string) => removeImapSettings(accountId))
  handle('imap:test', (accountId: string, settings: ImapSettings, password?: string) =>
    testImap(accountId, settings, password)
  )
  handle('imap:invitations', (accountId: string, opts: { sinceDays: number; skip: string[] }) =>
    imapInvitations(accountId, opts)
  )
  handle('dav:export', async (accountId: string, href: string, name: string) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    const text = await davExportCalendar(getCredentials(accountId), account.userId, href)
    return saveIcs(mainWindow, name, text)
  })
  handle('files:openIcs', () => openIcs(mainWindow))
  handle('dav:folder', (accountId: string, path: string) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return davFolder(getCredentials(accountId), account.userId, path)
  })
  handle('dav:addressbooks', (accountId: string) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return davAddressBooks(getCredentials(accountId), account.userId)
  })
  handle('dav:contacts', (accountId: string, href: string) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return davContacts(getCredentials(accountId), account.userId, href)
  })
  handle('dav:object', (accountId: string, req: Parameters<typeof davObject>[2]) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return davObject(getCredentials(accountId), account.userId, req)
  })
  handle('dav:addresses', (accountId: string, userId: string) =>
    davPrincipalAddresses(getCredentials(accountId), userId)
  )
  handle(
    'dav:events',
    (accountId: string, href: string, start: string, end: string, unanswered?: boolean) => {
      const account = getAccount(accountId)
      if (!account) throw new Error('Unknown account')
      return davEvents(getCredentials(accountId), account.userId, href, start, end, !!unanswered)
    }
  )
  handle(
    'dav:freebusy',
    (accountId: string, organizer: string, attendees: string[], start: string, end: string) => {
      const account = getAccount(accountId)
      if (!account) throw new Error('Unknown account')
      return davFreeBusy(getCredentials(accountId), account.userId, organizer, attendees, start, end)
    }
  )
  handle('notify:show', (id: string, opts: NotifyOptions) => showNotification(id, opts, () => mainWindow))
  handle('notify:openSettings', () => openNotificationSettings())
  handle('push:start', (accountId: string, url: string) => startPush(accountId, url, () => mainWindow))
  handle('push:stop', (accountId: string) => stopPush(accountId))
  handle('dav:rooms', (accountId: string) => {
    if (!getAccount(accountId)) throw new Error('Unknown account')
    return davRooms(getCredentials(accountId))
  })
  handle('dav:makeTaskList', (accountId: string, name: string) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return davMakeTaskList(getCredentials(accountId), account.userId, name)
  })
  handle('dav:recent', (accountId: string, limit: number) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return davRecentFiles(getCredentials(accountId), account.userId, limit)
  })
  handle('dav:tasks', (accountId: string, href: string) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return davTasks(getCredentials(accountId), account.userId, href)
  })
  handle('dav:findByUid', (accountId: string, calendarHref: string, uid: string) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return davFindByUid(getCredentials(accountId), account.userId, calendarHref, uid)
  })
  handle('files:download', (accountId: string, remotePath: string, name: string) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return downloadFile(getCredentials(accountId), account.userId, String(remotePath), String(name))
  })
  handle('files:showDownloaded', (path: string) => showDownloaded(String(path)))
  handle('dav:upload', async (req: UploadRequest): Promise<UploadResult> => {
    const account = getAccount(req.accountId)
    if (!account) return { ok: false, status: 0, path: req.remotePath, error: 'Unknown account' }
    const creds = getCredentials(req.accountId)
    const dir = req.remotePath.split('/').slice(0, -1).join('/')
    const name = req.remotePath.split('/').pop() ?? 'file'
    const dot = name.lastIndexOf('.')
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']

    let createdDir = false
    for (let attempt = 0; attempt < 50; attempt++) {
      const path = `${dir}/${attempt === 0 ? name : `${stem} (${attempt})${ext}`}`
      const res = await davUpload(creds, account.userId, path, req.data, req.contentType)
      if (res.status === 412) continue // name taken, try the next suffix
      if (res.status === 409 && !createdDir) {
        // Parent folder is missing: create it and retry the same name
        createdDir = true
        await davMkcol(creds, account.userId, dir)
        attempt--
        continue
      }
      return { ...res, path }
    }
    return { ok: false, status: 412, path: req.remotePath, error: 'Could not find a free file name' }
  })

  handle('app:version', () => app.getVersion())
  handle('app:openExternal', (url: string) => {
    if (isHubbubLink(url)) return receiveLink(url)
    if (isSafeExternalUrl(url)) return shell.openExternal(url)
  })
  handle('app:openNextcloud', (accountId: string, url: string) =>
    openNextcloudWindow(accountId, url, openOutside, isSafeExternalUrl)
  )
  handle('app:focusWindow', () => showWindow(() => mainWindow))
  handle('app:idleSeconds', () => powerMonitor.getSystemIdleTime())
  handle('app:takeDeepLinks', () => takeLinks())
  handle('app:getSettings', () => getSettings())
  handle('app:setSettings', (patch: Partial<DesktopSettings>) => setSettings(patch, () => mainWindow))
  handle('certs:rejected', (url: string) => rejectedCertificate(url))
  handle('certs:trust', (host: string, fingerprint: string) => trustCertificate(host, fingerprint))
  handle('certs:list', () => listTrustedCertificates())
  handle('certs:remove', (host: string) => removeTrustedCertificate(host))
  handle('app:setBadge', (count: number, mention: boolean) => {
    setTrayUnread(count, mention)
    if (process.platform === 'darwin') {
      app.dock?.setBadge(count > 0 ? String(count) : mention ? '•' : '')
    } else if (process.platform === 'linux') {
      app.setBadgeCount(count)
    } else if (count > 0 && mainWindow && !mainWindow.isFocused()) {
      mainWindow.flashFrame(true)
    }
  })

  handle('calls:mediaAccess', (kind: 'microphone' | 'camera') => mediaAccess(kind))
  handle('calls:setActive', (active: boolean) => setCallActive(active, () => mainWindow))
  handle('calls:screenSources', () => screenSources())
  handle('calls:chooseScreen', (id: string | null) => chooseScreenSource(id))
  handle('calls:screenAccess', () => screenAccess())
  handle('calls:openScreenSettings', () => openScreenSettings())
  handle('updates:check', () => checkForUpdates())
  handle('updates:install', () => installUpdate())
}

app.whenReady().then(() => {
  if (process.platform === 'win32') app.setAppUserModelId(APP_ID)
  withCertificateTrust(session.defaultSession)
  handleDisplayMedia(session.defaultSession)
  loadAccounts()
  handleMediaProtocol()
  registerIpc()
  registerLinkScheme()
  buildMenu(() => mainWindow)
  createWindow()
  applySettings(() => mainWindow)
  initUpdater(() => mainWindow)

  app.on('activate', () => {
    if (mainWindow) mainWindow.show()
    else createWindow()
  })
})

app.on('before-quit', (e) => {
  quitting = true
  if (hangUpBeforeQuit(() => mainWindow)) e.preventDefault()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
