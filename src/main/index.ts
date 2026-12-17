import { startPush, stopPush } from './push'
import { clearOpenedAttachments, registerMailIpc } from './mail'
import { registerPreviewIpc } from './file-preview'
import { registerPlacesIpc } from './places'
import { microsoftSecrets, removeMicrosoftOf } from './microsoft'
import { registerMicrosoftIpc } from './microsoft-ipc'
import {
  forgetMeetingPasswordsOf,
  meetingPasswordSecrets,
  registerMeetingPasswordIpc
} from './meeting-passwords'
import { mailtoState, setMailtoHandler } from './mailto'
import { startMailLater } from './mail-later'
import { closeNotification, openNotificationSettings, showNotification } from './notify'
import { REMINDERS_WINDOW, remindersWindowOptions, showRemindersWindow } from './reminders-window'
import { composeWindowOptions, isComposeWindow, trackComposeWindow } from './compose-window'
import { isMessageWindow, messageWindowOptions, trackMessageWindow } from './message-window'
import {
  INCOMING_CALL_WINDOW,
  incomingCallWindowOptions,
  showIncomingCallWindow
} from './incoming-call-window'
import {
  app,
  BrowserWindow,
  clipboard,
  ipcMain,
  powerMonitor,
  session,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent
} from 'electron'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { incomingLinkIn, isHubbubLink, isMailtoLink } from '@shared/deep-link'
import { isAddedMail } from '@shared/mail'
import type {
  CalendarSourceInput,
  DesktopSettings,
  DiagnosticsOptions,
  EmbedBounds,
  EmbedTheme,
  EmbedWindow,
  FileChange,
  ImapSettings,
  MenuBarState,
  NotifyOptions,
  OcsRequest,
  SystemResumeReason,
  UploadRequest,
  UploadResult
} from '@shared/ipc'
import {
  accountSecrets,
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
  CALL_MINI_WINDOW,
  callWindowOptions,
  miniWindowOptions,
  showMiniWindow,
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
import { initTaskProgress, setTaskProgress } from './task-progress'
import {
  cancelDownload,
  downloadFile,
  forgetDownloads,
  initDownloads,
  listDownloads,
  openDownload,
  openDownloadsFolder,
  showDownload,
  showDownloaded
} from './downloads'
import {
  applySettings,
  getSettings,
  keepRunningOnClose,
  launchedAtLogin,
  setSettings,
  setMenuBar,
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
  davMakeCalendar,
  davMakeTaskList,
  davRenameCalendar,
  davDeleteCalendar,
  davShareCalendar,
  davPublishCalendar,
  davRecentFiles,
  davMkcol,
  davCard,
  davObject,
  davTrashed,
  davFindByUid,
  davPrincipalAddresses,
  davUpload,
  installRequestTimeouts,
  ocsRequest
} from './http'
import { filesChange, filesFavorites, filesList, filesSearch, filesText } from './files'
import {
  defaultAppName,
  discardOutside,
  initFilesOutside,
  listOutside,
  openOutside as openFileOutside,
  quitFilesOutside,
  saveOutside
} from './files-outside'
import { appsFor, refreshApps } from './open-with'
import { saveSieveScript, sieveScripts } from './sieve'
import {
  closeEmbed,
  closeEmbeds,
  embeddedContents,
  embedsClosing,
  placeEmbed,
  setEmbedTheme,
  reloadEmbed,
  onPageClosed,
  onPageLeft,
  focusEmbed,
  showEmbed,
  snapshotEmbed
} from './embed'
import { openIcs, saveIcs } from './ics-files'
import {
  calendarSourceSecrets,
  listSources,
  removeSource,
  removeSourcesOf,
  saveSource,
  sourceCalendars,
  sourceEvents,
  sourceFeed,
  testSource
} from './calendar-sources'
import {
  getImapSettings,
  imapInvitations,
  imapSecrets,
  imapSenders,
  removeImapSettings,
  addedMailKeys,
  setImapSettings,
  testImap
} from './imap'
import { handleMediaProtocol, MEDIA_SCHEME_ENTRY } from './media'
import { APP_PAGE, APP_ORIGIN, handleAppProtocol, registerSchemes, rendererFolder } from './app-protocol'
import { isMigrationWindow, migrateStorage } from './origin-migration'
import { listenForLinks, receiveLink, registerLinkScheme, takeLinks } from './deep-link'
import { buildMenu } from './menu'
import {
  offlineClear,
  offlineClearKinds,
  offlineClearOthers,
  offlineFind,
  offlineFlush,
  offlineGet,
  offlineKeys,
  offlinePrune,
  offlinePut,
  offlineRemove,
  offlineSetLimits,
  offlineUsage
} from './offline'
import { clearCopies, clearOtherCopies, dropCopy, keepCopy, keepOnlyCopies, readCopy } from './chat-outbox'
import { containCrashes } from './crash'
import { profileOverride } from './dev-env'
import { installPermissionHandlers, ownPage } from './permissions'
import { exportDiagnostics, openLogFolder } from './diagnostics'
import { initLog, logFromWindow } from './log'
import { readJson, secretProtection, unlockSecrets, writeJson } from './storage'
import { mailKeySecrets } from './mail-keys'
import { checkForUpdates, initUpdater, installUpdate } from './updater'
import { mt } from './i18n'
import { deckAttachmentDownload, deckAttachmentUpload, type DeckCardRef } from './deck-attachments'

const APP_ID = 'io.github.tobberydberg.hubbub'

// Development aids: a separate profile directory, and automated screenshots (see CONTRIBUTING.md)
// (an installed Hubbub only takes another profile with HUBBUB_DEV=1; see dev-env.ts)
const profile = profileOverride(process.env, app.isPackaged)
if (profile) app.setPath('userData', profile)
if (!app.isPackaged && process.env.HUBBUB_DOWNLOADS) app.setPath('downloads', process.env.HUBBUB_DOWNLOADS)
// From here on what is printed is kept in the log too, and what nobody caught is written there
initLog()
useFakeMediaForTests()
installRequestTimeouts()

interface WindowState {
  x?: number
  y?: number
  width: number
  height: number
  maximized?: boolean
}

let mainWindow: BrowserWindow | null = null
/** The popped-out call, while it is */
let callWindow: BrowserWindow | null = null
/** Uploads under way, by the id the window gave them, to cancel them */
const uploads = new Map<string, AbortController>()
let quitting = false

// The window's page on app://hubbub/ (see app-protocol.ts), and pictures that need the server's sign-in
registerSchemes(MEDIA_SCHEME_ENTRY)
// Camera, microphone, screen, clipboard …: only what Hubbub uses, and only for its own windows (and the
// hidden one moving the stored data over, which may ask for the devices' names)
installPermissionHandlers(
  (contents) =>
    (!!mainWindow && !mainWindow.isDestroyed() && contents === mainWindow.webContents) ||
    (!!callWindow && !callWindow.isDestroyed() && contents === callWindow.webContents) ||
    isMigrationWindow(contents)
)
containCrashes(
  () => mainWindow,
  () => quitting
)

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', (_e, argv) => {
    showWindow(() => mainWindow)
    const link = incomingLinkIn(argv)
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
    } else if (mainWindow) {
      // A page inside (Nextcloud Text) saves and lets go of its file first
      closeEmbeds()
      const pending = embedsClosing()
      if (pending) {
        e.preventDefault()
        // Stopping the close stops quitting too: quit again, or close
        void pending.then(() => (quitting ? app.quit() : mainWindow?.close()))
      }
    }
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })
  mainWindow.on('focus', () => mainWindow?.flashFrame(false))

  installContextMenu(mainWindow, isSafeExternalUrl)

  // Never open new Electron windows, except Hubbub's own (the call's, Reminders, the incoming call, a
  // message being written or read); send links to the default browser
  mainWindow.webContents.setWindowOpenHandler(({ url, frameName }) => {
    if (url === 'about:blank' && frameName === CALL_WINDOW) {
      return { action: 'allow', overrideBrowserWindowOptions: callWindowOptions() }
    }
    if (url === 'about:blank' && frameName === CALL_MINI_WINDOW) {
      return { action: 'allow', overrideBrowserWindowOptions: miniWindowOptions() }
    }
    if (url === 'about:blank' && frameName === REMINDERS_WINDOW) {
      return { action: 'allow', overrideBrowserWindowOptions: remindersWindowOptions() }
    }
    if (url === 'about:blank' && frameName === INCOMING_CALL_WINDOW) {
      return { action: 'allow', overrideBrowserWindowOptions: incomingCallWindowOptions() }
    }
    if (url === 'about:blank' && isComposeWindow(frameName)) {
      return { action: 'allow', overrideBrowserWindowOptions: composeWindowOptions() }
    }
    if (url === 'about:blank' && isMessageWindow(frameName)) {
      return { action: 'allow', overrideBrowserWindowOptions: messageWindowOptions() }
    }
    // A Hubbub link in a message opens in Hubbub, like one from another app; an email link in Mail when
    // it's on (the window decides, and hands it to the system's mail app otherwise)
    if (isHubbubLink(url) || isMailtoLink(url)) receiveLink(url)
    else if (isSafeExternalUrl(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('did-create-window', (child, { frameName }) => {
    if (frameName === CALL_WINDOW) {
      secureCallWindow(child)
      callWindow = child
      // A whiteboard on the call's stage there closes with it
      child.on('close', () => closeEmbeds(child))
      child.on('closed', () => callWindow === child && (callWindow = null))
    } else if (frameName === CALL_MINI_WINDOW) showMiniWindow(child)
    else if (frameName === REMINDERS_WINDOW) showRemindersWindow(child)
    else if (frameName === INCOMING_CALL_WINDOW) showIncomingCallWindow(child)
    else if (isComposeWindow(frameName)) {
      trackComposeWindow(child, () => quitting)
      // Spelling suggestions, cut, copy and paste, as in the main window
      installContextMenu(child, isSafeExternalUrl)
    } else if (isMessageWindow(frameName)) {
      trackMessageWindow(child)
      installContextMenu(child, isSafeExternalUrl)
    } else child.close()
  })
  mainWindow.webContents.on('will-navigate', (e, url) => {
    const devUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL']
    if (devUrl && url.startsWith(devUrl)) return
    e.preventDefault()
    if (isHubbubLink(url) || isMailtoLink(url)) receiveLink(url)
    else if (isSafeExternalUrl(url)) shell.openExternal(url)
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devUrl) {
    mainWindow.loadURL(devUrl)
  } else {
    mainWindow.loadURL(APP_PAGE)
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
  // A page shown inside the window (a whiteboard) is a view of its own: next to it, as name-embed.png
  for (const [i, embedded] of embeddedContents().entries()) {
    const name = i ? `-embed-${i + 1}.png` : '-embed.png'
    writeFileSync(file.replace(/(\.png)?$/, name), (await embedded.capturePage()).toPNG())
  }
  // Other windows (the popped-out call) next to it, as name-2.png, …
  const others = BrowserWindow.getAllWindows().filter((w) => w !== mainWindow)
  for (const [i, win] of others.entries()) {
    writeFileSync(file.replace(/(\.png)?$/, `-${i + 2}.png`), (await win.webContents.capturePage()).toPNG())
  }
  app.quit()
}

/** How passwords are kept, as a diagnostics export says it */
const KEYCHAIN_NAMES = {
  keychain: 'protected by the system keychain',
  weak: 'NOT protected: no system keyring (Chromium basic_text)',
  none: 'NOT protected: no system keychain, stored unencrypted'
} as const

/** Only accept IPC from our own renderer, */
function trusted(event: IpcMainInvokeEvent | IpcMainEvent): boolean {
  if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) return false
  // … from the window's own page, not from a frame inside it (a mail's content, a preview), …
  const frame = event.senderFrame
  if (!frame || frame !== mainWindow.webContents.mainFrame) return false
  // … while it shows Hubbub's own page
  return ownPage(frame.url)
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
    offlineClear(id)
    clearCopies(id)
    stopPush(id)
    closeNextcloudWindows(id)
    removeImapSettings(id)
    removeSourcesOf(id)
    removeMicrosoftOf(id)
    forgetMeetingPasswordsOf(id)
    return removeAccount(id)
  })

  handle('offline:get', (accountId: string, bucket: string, key: string) =>
    offlineGet(accountId, bucket, String(key))
  )
  handle('offline:put', (accountId: string, bucket: string, key: string, value: unknown, date?: number) =>
    getAccount(accountId)
      ? offlinePut(accountId, bucket, String(key), value, Number(date) || undefined)
      : false
  )
  handle('offline:keys', (accountId: string, bucket: string) => offlineKeys(accountId, bucket))
  handle('offline:remove', (accountId: string, bucket: string, key: string) =>
    offlineRemove(accountId, bucket, String(key))
  )
  handle('offline:prune', (accountId: string, bucket: string, before: number, strict?: boolean) =>
    offlinePrune(accountId, bucket, Number(before), !!strict)
  )
  handle('offline:usage', (accountId: string) => offlineUsage(accountId))
  handle('offline:limits', (limits: Record<string, number>) =>
    offlineSetLimits(
      limits,
      listAccounts().map((a) => a.id)
    )
  )
  handle('offline:clearKinds', (accountId: string, buckets: string[]) =>
    offlineClearKinds(accountId, Array.isArray(buckets) ? buckets.map(String) : [])
  )
  handle(
    'offline:find',
    (accountId: string, bucket: string, keys: string[], words: string[], field: string) =>
      offlineFind(
        accountId,
        bucket,
        Array.isArray(keys) ? keys.map(String) : [],
        Array.isArray(words) ? words.map(String) : [],
        String(field)
      )
  )
  handle('ocs:request', (req: OcsRequest) => ocsRequest(getCredentials(req.accountId), req))
  handle('ocs:abort', (requestId: string) => abortRequest(requestId))
  handle('talk:roomAvatar', (accountId: string, token: string, data: Uint8Array, type: string) =>
    roomAvatarUpload(getCredentials(accountId), token, data, type)
  )
  handle('mail:invitationAttachment', (accountId: string, ics: string) =>
    mailInvitationAttachment(getCredentials(accountId), String(ics))
  )
  handle(
    'deck:attachmentUpload',
    (accountId: string, card: DeckCardRef, name: string, data: Uint8Array, type: string) =>
      deckAttachmentUpload(getCredentials(accountId), card, String(name), data, String(type ?? ''))
  )
  handle(
    'deck:attachmentDownload',
    (accountId: string, card: DeckCardRef, type: string, id: number, name: string) =>
      deckAttachmentDownload(getCredentials(accountId), card, String(type), Number(id), String(name))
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
  handle(
    'imap:set',
    (accountId: string, settings: ImapSettings, password?: string, smtpPassword?: string) => {
      // A server's own mail server, or a mail account added in Hubbub (kept under its own id)
      if (!getAccount(accountId) && !isAddedMail(accountId)) throw new Error('Unknown account')
      return setImapSettings(accountId, settings, password, smtpPassword)
    }
  )
  handle('imap:remove', (accountId: string) => removeImapSettings(accountId))
  handle('imap:test', (accountId: string, settings: ImapSettings, password?: string) =>
    testImap(accountId, settings, password)
  )
  handle('imap:invitations', (accountId: string, opts: { sinceDays: number; skip: string[] }) =>
    imapInvitations(accountId, opts)
  )
  handle('sieve:get', (accountId: string, server?: { host?: string; port?: number }) =>
    sieveScripts(accountId, server)
  )
  handle('sieve:put', (accountId: string, script: string, server?: { host?: string; port?: number }) => {
    if (typeof script !== 'string' || script.length > 512 * 1024) throw new Error('Invalid script')
    return saveSieveScript(accountId, script, server)
  })
  handle('imap:senders', (accountId: string, opts: { sinceDays: number; limit?: number }) =>
    imapSenders(accountId, opts)
  )
  registerMailIpc(handle)
  registerPreviewIpc(handle)
  registerPlacesIpc(handle)
  registerMicrosoftIpc(handle, () => mainWindow)
  registerMeetingPasswordIpc(handle)
  handle('mailto:get', () => mailtoState())
  handle('mailto:set', (on: boolean) => setMailtoHandler(!!on))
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
  handle('dav:contacts', (accountId: string, href: string, uid?: string, listOnly?: boolean) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return davContacts(
      getCredentials(accountId),
      account.userId,
      href,
      typeof uid === 'string' && uid ? uid.slice(0, 256) : undefined,
      listOnly === true
    )
  })
  handle('dav:card', (accountId: string, req: Parameters<typeof davCard>[2]) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return davCard(getCredentials(accountId), account.userId, req)
  })
  handle('dav:object', (accountId: string, req: Parameters<typeof davObject>[2]) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return davObject(getCredentials(accountId), account.userId, req)
  })
  handle('dav:trashed', (accountId: string, uid: string) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    if (typeof uid !== 'string' || !uid) throw new Error('No UID')
    return davTrashed(getCredentials(accountId), account.userId, uid.slice(0, 1024))
  })
  handle('dav:addresses', (accountId: string, userId: string) =>
    davPrincipalAddresses(getCredentials(accountId), userId)
  )
  handle('dav:events', (accountId: string, href: string, start: string, end: string, meetings?: boolean) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return davEvents(getCredentials(accountId), account.userId, href, start, end, !!meetings)
  })
  handle(
    'dav:freebusy',
    (accountId: string, organizer: string, attendees: string[], start: string, end: string) => {
      const account = getAccount(accountId)
      if (!account) throw new Error('Unknown account')
      return davFreeBusy(getCredentials(accountId), account.userId, organizer, attendees, start, end)
    }
  )
  handle('notify:show', (id: string, opts: NotifyOptions) => showNotification(id, opts, () => mainWindow))
  handle('notify:close', (tag: string) => closeNotification(tag))
  handle('notify:openSettings', () => openNotificationSettings())
  handle('push:start', (accountId: string, url: string) => startPush(accountId, url, () => mainWindow))
  handle('push:stop', (accountId: string) => stopPush(accountId))
  handle('dav:rooms', (accountId: string) => {
    if (!getAccount(accountId)) throw new Error('Unknown account')
    return davRooms(getCredentials(accountId))
  })
  handle('dav:makeTaskList', (accountId: string, name: string, color?: string) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return davMakeTaskList(
      getCredentials(accountId),
      account.userId,
      String(name),
      color ? String(color) : undefined
    )
  })
  handle('dav:makeCalendar', (accountId: string, name: string, color?: string) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return davMakeCalendar(
      getCredentials(accountId),
      account.userId,
      String(name),
      color ? String(color) : undefined
    )
  })
  handle('dav:renameCalendar', (accountId: string, href: string, name: string) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return davRenameCalendar(getCredentials(accountId), account.userId, String(href), String(name))
  })
  handle('dav:deleteCalendar', (accountId: string, href: string) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return davDeleteCalendar(getCredentials(accountId), account.userId, String(href))
  })
  handle(
    'dav:shareCalendar',
    (accountId: string, href: string, change: Parameters<typeof davShareCalendar>[3]) => {
      const account = getAccount(accountId)
      if (!account) throw new Error('Unknown account')
      return davShareCalendar(getCredentials(accountId), account.userId, String(href), {
        set: Array.isArray(change?.set)
          ? change.set.map((s) => ({ principal: s?.principal, readOnly: s?.readOnly !== false }))
          : undefined,
        remove: Array.isArray(change?.remove) ? change.remove : undefined
      })
    }
  )
  handle('dav:publishCalendar', (accountId: string, href: string, publish: boolean) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return davPublishCalendar(getCredentials(accountId), account.userId, String(href), !!publish)
  })
  handle('files:list', (accountId: string, path: string) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return filesList(getCredentials(accountId), account.userId, path)
  })
  handle('files:favorites', (accountId: string) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return filesFavorites(getCredentials(accountId), account.userId)
  })
  handle('files:search', (accountId: string, query: { name?: string; mime?: string; limit?: number }) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return filesSearch(getCredentials(accountId), account.userId, query)
  })
  handle('files:change', (accountId: string, change: FileChange) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return filesChange(getCredentials(accountId), account.userId, change)
  })
  handle(
    'files:text',
    (
      accountId: string,
      req: { method: 'GET' | 'PUT'; path: string; body?: string; etag?: string | null }
    ) => {
      const account = getAccount(accountId)
      if (!account) throw new Error('Unknown account')
      if (req?.method !== 'GET' && req?.method !== 'PUT') throw new Error('Invalid request')
      return filesText(getCredentials(accountId), account.userId, req)
    }
  )
  handle('dav:recent', (accountId: string, limit: number) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return davRecentFiles(getCredentials(accountId), account.userId, limit)
  })
  handle('dav:tasks', (accountId: string, href: string, withDone?: boolean) => {
    const account = getAccount(accountId)
    if (!account) throw new Error('Unknown account')
    return davTasks(getCredentials(accountId), account.userId, href, !!withDone)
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
  handle('downloads:list', () => listDownloads())
  handle('downloads:cancel', (id: string) => cancelDownload(String(id)))
  handle('downloads:forget', (ids?: string[]) =>
    forgetDownloads(Array.isArray(ids) ? ids.map(String) : undefined)
  )
  handle('downloads:open', (id: string) => openDownload(String(id)))
  handle('downloads:show', (id: string) => showDownload(String(id)))
  handle('downloads:openFolder', () => openDownloadsFolder())
  handle(
    'filesOutside:open',
    (accountId: string, remotePath: string, name: string, mime?: string, appId?: string) =>
      openFileOutside(String(accountId), String(remotePath), String(name), mime, appId)
  )
  handle('filesOutside:list', () => listOutside())
  handle('filesOutside:save', (id: string, asCopy?: boolean) => saveOutside(String(id), asCopy === true))
  handle('filesOutside:discard', (id: string) => discardOutside(String(id)))
  handle('filesOutside:appName', (ext: string) => defaultAppName(String(ext)))
  handle('filesOutside:apps', (ext: string) => appsFor(String(ext)))
  handle('filesOutside:refreshApps', () => refreshApps())
  handle('dav:upload', async (req: UploadRequest): Promise<UploadResult> => {
    const account = getAccount(req.accountId)
    if (!account) return { ok: false, status: 0, path: req.remotePath, error: 'Unknown account' }
    const creds = getCredentials(req.accountId)
    // In the form Nextcloud keeps names in (NFC), so the path told back is the one the server lists
    const remotePath = String(req.remotePath).normalize('NFC')
    const dir = remotePath.split('/').slice(0, -1).join('/')
    const name = remotePath.split('/').pop() ?? 'file'
    const dot = name.lastIndexOf('.')
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']

    // A file kept for a chat message written offline is read here, not sent over from the page
    let data = req.data
    if (!data && req.copy) {
      const kept = readCopy(req.accountId, String(req.copy.id), String(req.copy.name))
      if (!kept) return { ok: false, status: 404, path: remotePath, error: mt('chatOutbox.copyGone') }
      data = kept.buffer.slice(kept.byteOffset, kept.byteOffset + kept.byteLength) as ArrayBuffer
    }
    if (!data) return { ok: false, status: 400, path: remotePath, error: 'Nothing to upload' }

    const id = typeof req.uploadId === 'string' ? req.uploadId : null
    const controller = new AbortController()
    if (id) uploads.set(id, controller)
    const progress = (sent: number, total: number): void => {
      if (id) mainWindow?.webContents.send('upload:progress', { id, sent, total })
      setTaskProgress(`upload:${id ?? ''}`, sent, total)
    }
    try {
      let createdDir = false
      for (let attempt = 0; attempt < 50; attempt++) {
        const path = `${dir}/${attempt === 0 ? name : `${stem} (${attempt})${ext}`}`
        const res = await davUpload(creds, account.userId, path, data, req.contentType, {
          onProgress: progress,
          signal: controller.signal
        })
        if (res.status === 412) continue // name taken, try the next suffix
        if ((res.status === 409 || res.status === 404) && !createdDir) {
          // Parent folder is missing (409; 404 for a large file sent in chunks): create it and retry
          createdDir = true
          await davMkcol(creds, account.userId, dir)
          attempt--
          continue
        }
        return { ...res, path }
      }
      return {
        ok: false,
        status: 412,
        path: remotePath,
        error: mt('polish2.dav.noFreeFileName')
      }
    } finally {
      if (id) uploads.delete(id)
      setTaskProgress(`upload:${id ?? ''}`, null)
    }
  })
  handle('upload:cancel', (id: string) => uploads.get(String(id))?.abort())
  handle('chatOutbox:keep', (accountId: string, id: string, name: string, data: ArrayBuffer) => {
    if (!getAccount(String(accountId))) throw new Error('Unknown account')
    if (!(data instanceof ArrayBuffer) && !ArrayBuffer.isView(data)) throw new Error('Nothing to keep')
    return keepCopy(String(accountId), String(id), String(name), data as ArrayBuffer | Uint8Array)
  })
  handle('chatOutbox:read', (accountId: string, id: string, name: string) => {
    const kept = readCopy(String(accountId), String(id), String(name))
    return kept ? new Uint8Array(kept.buffer, kept.byteOffset, kept.byteLength) : null
  })
  handle('chatOutbox:drop', (accountId: string, id: string) => dropCopy(String(accountId), String(id)))
  handle('chatOutbox:keepOnly', (accountId: string, ids: string[]) =>
    keepOnlyCopies(String(accountId), Array.isArray(ids) ? ids.map(String) : [])
  )

  handle('app:version', () => app.getVersion())
  // Copying for a window that hasn't the focus (the call's own window shares the main window's page,
  // whose clipboard Chromium refuses while that window has it)
  handle('app:copyText', (text: string) => clipboard.writeText(String(text)))
  // ⌘⇧V in a message being written (in Hubbub's window or a message's own): the text only
  handle('app:pastePlain', () =>
    (BrowserWindow.getFocusedWindow() ?? mainWindow)?.webContents.pasteAndMatchStyle()
  )
  handle('app:openExternal', (url: string) => {
    if (isHubbubLink(url)) return receiveLink(url)
    if (isSafeExternalUrl(url)) return shell.openExternal(url)
  })
  handle('app:openNextcloud', (accountId: string, url: string) =>
    openNextcloudWindow(accountId, url, openOutside, isSafeExternalUrl)
  )
  handle(
    'embed:show',
    (
      id: string,
      accountId: string,
      url: string,
      bounds: EmbedBounds,
      where?: EmbedWindow,
      theme?: EmbedTheme
    ) => {
      const win = where === 'call' ? callWindow : mainWindow
      if (win && !win.isDestroyed()) return showEmbed(win, id, accountId, url, bounds, openOutside, theme)
    }
  )
  handle('embed:place', (id: string, bounds: EmbedBounds) => placeEmbed(id, bounds))
  handle('embed:theme', (id: string, theme: EmbedTheme) => setEmbedTheme(id, theme))
  handle('embed:reload', (id: string) => reloadEmbed(id))
  handle('embed:snapshot', (id: string) => snapshotEmbed(id))
  onPageClosed((id) => mainWindow?.webContents.send('embed:closed', id))
  handle('embed:close', (id?: string) => (id ? closeEmbed(id) : closeEmbeds()))
  handle('embed:focus', (id: string) => focusEmbed(id))
  onPageLeft((id, back) => mainWindow?.webContents.send('embed:left', id, back))
  handle('app:focusWindow', (where?: 'call') =>
    showWindow(() => (where === 'call' && callWindow && !callWindow.isDestroyed() ? callWindow : mainWindow))
  )
  handle('app:idleSeconds', () => powerMonitor.getSystemIdleTime())
  handle('app:takeDeepLinks', () => takeLinks())
  handle('app:getSettings', () => getSettings())
  handle('app:setSettings', (patch: Partial<DesktopSettings>) => setSettings(patch, () => mainWindow))
  handle('certs:rejected', (url: string) => rejectedCertificate(url))
  handle('certs:trust', (host: string, fingerprint: string) => trustCertificate(host, fingerprint))
  handle('certs:list', () => listTrustedCertificates())
  handle('certs:remove', (host: string) => removeTrustedCertificate(host))
  handle('app:setMenuBar', (state: MenuBarState | null) => setMenuBar(state, () => mainWindow))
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
  // What the window reports for the log: one way, nothing comes back
  ipcMain.on('log:write', (event, level: unknown, text: unknown) => {
    if (trusted(event)) logFromWindow(level, text)
  })
  handle('diagnostics:export', (options: DiagnosticsOptions) =>
    exportDiagnostics(mainWindow, options, KEYCHAIN_NAMES[secretProtection()])
  )
  handle('diagnostics:secretProtection', () => secretProtection())
  handle('diagnostics:openLogs', () => openLogFolder())
  handle('updates:check', () => checkForUpdates())
  handle('updates:install', () => installUpdate())
}

app.whenReady().then(async () => {
  if (process.platform === 'win32') app.setAppUserModelId(APP_ID)
  withCertificateTrust(session.defaultSession)
  handleDisplayMedia(session.defaultSession)
  loadAccounts()
  // The passwords are read from the keychain once, before anything needs one
  await unlockSecrets([
    accountSecrets,
    imapSecrets,
    calendarSourceSecrets,
    microsoftSecrets,
    mailKeySecrets,
    meetingPasswordSecrets
  ])
  // Not from a second copy on its way out: the copies are the running one's
  if (app.hasSingleInstanceLock()) clearOpenedAttachments()
  // What was kept offline for servers no longer added goes (not when the list couldn't be read)
  const added = listAccounts().map((a) => a.id)
  // (an added mail account's Outbox is kept under its own id)
  if (added.length) offlineClearOthers([...added, ...addedMailKeys()])
  // … and the copies of files for chat messages written offline
  if (added.length) clearOtherCopies(added)
  handleMediaProtocol()
  handleAppProtocol(rendererFolder(__dirname))
  registerIpc()
  registerLinkScheme()
  buildMenu(() => mainWindow)
  // What the window kept on file:// is moved to app://hubbub/ once, before the window reads it
  const devUrl = !app.isPackaged && process.env['ELECTRON_RENDERER_URL']
  const migration = devUrl ? null : await migrateStorage(`${APP_ORIGIN}/blank.html`)
  createWindow()
  migration?.release()
  applySettings(() => mainWindow)
  initUpdater(() => mainWindow)
  initDownloads(() => mainWindow)
  void initFilesOutside(
    () => mainWindow,
    (accountId) => {
      const account = getAccount(accountId)
      return account ? { creds: getCredentials(accountId), userId: account.userId } : null
    }
  )
  startMailLater(() => mainWindow)
  initTaskProgress(() => mainWindow)
  // The computer woke up, or was unlocked: the window is told, to catch up (app.onSystemResume)
  const resumed = (reason: SystemResumeReason) => (): void => {
    console.log(`System ${reason === 'resume' ? 'woke from sleep' : 'was unlocked'}`)
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('system:resume', reason)
  }
  powerMonitor.on('resume', resumed('resume'))
  powerMonitor.on('unlock-screen', resumed('unlock'))
  // For the automated checks, which can't put the computer to sleep
  if (!app.isPackaged && process.env.HUBBUB_TEST_RESUME) {
    setTimeout(resumed('resume'), Number(process.env.HUBBUB_TEST_RESUME) || 3000)
  }

  app.on('activate', () => {
    if (mainWindow) mainWindow.show()
    else createWindow()
  })
})

app.on('before-quit', (e) => {
  quitting = true
  offlineFlush()
  if (hangUpBeforeQuit(() => mainWindow)) e.preventDefault()
})

// Copies of mail attachments opened in other apps don't outlive Hubbub
app.on('will-quit', () => {
  if (app.hasSingleInstanceLock()) clearOpenedAttachments()
  // Files opened in other apps: those with changes not saved to Nextcloud are kept for next time
  if (app.hasSingleInstanceLock()) quitFilesOutside()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
