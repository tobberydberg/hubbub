import { app, dialog, shell, type BrowserWindow, type MessageBoxOptions } from 'electron'
import electronUpdater, { type UpdateInfo } from 'electron-updater'
import { spawnSync } from 'node:child_process'
import { readFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import type { UpdateOffer, UpdateStatus } from '@shared/ipc'
import { testUpdateFeed } from './dev-env'
import {
  cleanUpAfterUpdate,
  downloadMacUpdate,
  installMacUpdate,
  releaseBaseUrl,
  selfUpdateBlocked
} from './mac-update'
import { reportsOverReady, type CheckEvent } from './update-ready'
import { mt } from './i18n'
import { includedVersions, releaseNotes } from './release-notes'

// Updates from GitHub Releases. Each release has update manifests (latest*.yml) listing its files
// with checksums; electron-updater reads them from the GitHub release. It offers the newest release at once,
// however many versions behind Hubbub is, with the notes of each version in between (see release-notes.ts).

const { autoUpdater } = electronUpdater
const RELEASES_URL = 'https://github.com/tobberydberg/hubbub/releases'
const FIRST_CHECK = 15_000
const CHECK_EVERY = 6 * 60 * 60_000

/**
 * How this installation updates:
 * - auto: electron-updater downloads and installs (Windows, Linux AppImage, deb and rpm, signed macOS)
 * - replace: unsigned macOS, where Hubbub replaces its own app bundle (see mac-update.ts)
 * - manual: Hubbub only says that a new version is out, and links to it
 */
type Mode =
  | { kind: 'auto' | 'replace' }
  | { kind: 'manual'; note: string }
  | { kind: 'unsupported'; reason: string }
  /** A build that isn't installed, trying the messages with a local feed: says it downloads, installs nothing */
  | { kind: 'pretend' }

let getWindow: () => BrowserWindow | null = () => null
let lastStatus: UpdateStatus = { state: 'idle' }
let mode: Mode = { kind: 'unsupported', reason: 'Not started' }
/** A check from the menu answers in a dialog, as the app's window may show nothing about it */
let answerInDialog = false
/** Unsigned macOS: the downloaded app, swapped in when Hubbub quits */
let pendingMacApp: string | null = null
let macDownload: Promise<void> | null = null
/** The update offered, with what's new since the version running */
let offer: UpdateOffer | null = null
/** HUBBUB_TEST_UPDATE_FEED (see dev-env.ts) */
const testFeed = testUpdateFeed(process.env, app.isPackaged)

/** The version downloaded and ready to install, if one is */
const readyVersion = (): string | null => (lastStatus.state === 'downloaded' ? lastStatus.version : null)

/** Whether what a check found is shown: with an update ready, only a newer version takes its place */
const shown = (event: CheckEvent): boolean => {
  const show = reportsOverReady(readyVersion(), event)
  if (!show) console.log('[updates] still ready:', readyVersion(), event.kind)
  return show
}

function offerOf(info: UpdateInfo): UpdateOffer {
  if (offer?.version === info.version) return offer
  const from = app.getVersion()
  return (offer = { version: info.version, from, notes: releaseNotes(info.releaseNotes, from, info.version) })
}

function send(status: UpdateStatus): void {
  if (status.state !== 'downloading') {
    // The notes' versions, not their text
    const logged = 'notes' in status ? { ...status, notes: status.notes.map((n) => n.version) } : status
    console.log('[updates]', JSON.stringify(logged))
  }
  lastStatus = status
  getWindow()?.webContents.send('updates:status', status)
  if (answerInDialog && status.state !== 'checking' && status.state !== 'idle') {
    answerInDialog = false
    void showAnswer(status)
  }
}

async function showAnswer(status: UpdateStatus): Promise<void> {
  const current = app.getVersion()
  // When it brings more than one version, which, and where their notes are
  const span = 'notes' in status ? includedVersions(status) : ''
  const withSpan = (detail: string): string =>
    span ? `${span} ${detail}`.trim() + `\n\n${mt('updates.notesInSettings')}` : detail
  let options: MessageBoxOptions
  switch (status.state) {
    case 'not-available':
      options = { message: mt('updates.upToDate'), detail: mt('updates.newest', { version: current }) }
      break
    case 'available':
      options = status.downloadUrl
        ? {
            message: mt('updates.available', { version: status.version }),
            detail: withSpan(
              span
                ? (status.note ?? '')
                : `${mt('updates.youHave', { version: current })} ${status.note ?? ''}`.trim()
            ),
            buttons: [mt('updates.download'), mt('updates.later')],
            defaultId: 0,
            cancelId: 1
          }
        : {
            message: mt('updates.available', { version: status.version }),
            detail: withSpan(mt('updates.downloadingNow'))
          }
      break
    case 'downloading':
      options = {
        message: mt('updates.downloading'),
        detail: withSpan(mt('updates.offerRestart'))
      }
      break
    case 'downloaded':
      options = {
        message: mt('updates.ready', { version: status.version }),
        detail: withSpan(status.note ?? mt('updates.restartToUse')),
        buttons: [mt('updates.restartNow'), mt('updates.later')],
        defaultId: 0,
        cancelId: 1
      }
      break
    case 'error':
      options = { type: 'warning', message: mt('updates.couldNotCheck'), detail: status.message }
      break
    case 'unsupported':
      options = { message: mt('updates.unavailable'), detail: status.reason }
      break
    default:
      return
  }
  const window = getWindow()
  const { response } = window
    ? await dialog.showMessageBox(window, options)
    : await dialog.showMessageBox(options)
  if (response !== 0) return
  if (status.state === 'available' && status.downloadUrl) void shell.openExternal(status.downloadUrl)
  if (status.state === 'downloaded' && (options.buttons?.length ?? 0) > 1) installUpdate()
}

/** 'deb' or 'rpm' when installed from those packages (electron-builder writes this file) */
function linuxPackage(): string | null {
  try {
    return readFileSync(join(process.resourcesPath, 'package-type'), 'utf8').trim()
  } catch {
    return null
  }
}

/** macOS's own updater only accepts apps signed with a Developer ID */
function isDeveloperIdSigned(): boolean {
  const bundle = resolve(process.execPath, '../../..')
  const res = spawnSync('codesign', ['-dv', '--verbose=2', bundle], { encoding: 'utf8', timeout: 5000 })
  return /Authority=Developer ID Application/.test(res.stderr ?? '')
}

function detectMode(): Mode {
  if (!app.isPackaged) {
    if (testFeed) return testFeed.download ? { kind: 'pretend' } : { kind: 'manual', note: '' }
    return { kind: 'unsupported', reason: mt('polish2.update.devBuild') }
  }
  if (process.platform === 'linux') {
    const pkg = linuxPackage()
    if (process.env.APPIMAGE || pkg === 'deb' || pkg === 'rpm') return { kind: 'auto' }
    return { kind: 'manual', note: mt('polish2.update.manual') }
  }
  if (process.platform === 'darwin' && !isDeveloperIdSigned()) {
    const blocked = selfUpdateBlocked()
    return blocked ? { kind: 'manual', note: `${blocked}.` } : { kind: 'replace' }
  }
  return { kind: 'auto' }
}

const notesUrl = (version: string): string => `${RELEASES_URL}/tag/v${version}`

export function initUpdater(windowGetter: () => BrowserWindow | null): void {
  getWindow = windowGetter
  cleanUpAfterUpdate()
  mode = detectMode()
  if (mode.kind === 'unsupported') {
    lastStatus = { state: 'unsupported', reason: mode.reason }
    return
  }

  // With fullChangelog, info.releaseNotes holds the notes of every version newer than this one
  autoUpdater.fullChangelog = true
  if (testFeed) {
    autoUpdater.forceDevUpdateConfig = true
    autoUpdater.setFeedURL({ provider: 'generic', url: testFeed.url })
  }

  // deb and rpm ask for the administrator password, so they install on "Restart now", not silently on quit
  const passwordToInstall = process.platform === 'linux' && !process.env.APPIMAGE
  autoUpdater.autoDownload = mode.kind === 'auto'
  autoUpdater.autoInstallOnAppQuit = mode.kind === 'auto' && !passwordToInstall
  autoUpdater.on('checking-for-update', () => {
    if (shown({ kind: 'checking' })) send({ state: 'checking' })
  })
  autoUpdater.on('update-available', (info) => {
    if (!shown({ kind: 'available', version: info.version })) return
    const o = offerOf(info)
    if (mode.kind === 'replace') void downloadForMac(info)
    else if (mode.kind === 'pretend') pretendDownload(o)
    else if (mode.kind === 'manual') {
      send({ state: 'available', ...o, downloadUrl: notesUrl(info.version), note: mode.note || undefined })
    } else send({ state: 'available', ...o })
  })
  autoUpdater.on('update-not-available', () => {
    if (shown({ kind: 'not-available' })) send({ state: 'not-available' })
  })
  autoUpdater.on('download-progress', (p) => {
    if (offer) send({ state: 'downloading', ...offer, percent: Math.round(p.percent) })
  })
  autoUpdater.on('update-downloaded', (info) =>
    send({
      state: 'downloaded',
      ...offerOf(info),
      note: passwordToInstall ? 'You will be asked for your password to install it.' : undefined
    })
  )
  autoUpdater.on('error', (err) => {
    if (shown({ kind: 'error' })) send({ state: 'error', message: err?.message ?? String(err) })
  })

  // Unsigned macOS: a downloaded update is installed when Hubbub quits, like on the other platforms
  app.on('will-quit', () => {
    if (!pendingMacApp) return
    installMacUpdate(pendingMacApp, false)
    pendingMacApp = null
  })

  setTimeout(() => checkForUpdates(), FIRST_CHECK)
  setInterval(() => checkForUpdates(), CHECK_EVERY)
}

/** Mode 'pretend': the update is "downloaded" at once, for trying the messages */
function pretendDownload(o: UpdateOffer): void {
  send({ state: 'downloading', ...o, percent: 50 })
  setTimeout(() => send({ state: 'downloaded', ...o }), 1000)
}

function downloadForMac(info: UpdateInfo): Promise<void> {
  if (pendingMacApp && lastStatus.state === 'downloaded' && lastStatus.version === info.version) {
    return Promise.resolve()
  }
  const o = offerOf(info)
  // A newer version than the one ready: that one stays ready until the newer one is
  const before = pendingMacApp && lastStatus.state === 'downloaded' ? lastStatus : null
  macDownload ??= (async () => {
    let lastPercent = -1
    try {
      send({ state: 'downloading', ...o, percent: 0 })
      const newApp = await downloadMacUpdate(info.files, releaseBaseUrl(info.version, RELEASES_URL), (f) => {
        const percent = Math.floor(f * 100)
        if (percent !== lastPercent) send({ state: 'downloading', ...o, percent: (lastPercent = percent) })
      })
      if (before && pendingMacApp) rmSync(dirname(pendingMacApp), { recursive: true, force: true })
      pendingMacApp = newApp
      send({ state: 'downloaded', ...o })
    } catch (err) {
      if (before) {
        console.log('[updates] newer version not downloaded, keeping', before.version, String(err))
        send(before)
      } else send({ state: 'error', message: err instanceof Error ? err.message : String(err) })
    } finally {
      macDownload = null
    }
  })()
  return macDownload
}

/** `fromMenu`: the user asked, so the answer is shown in a dialog. */
export function checkForUpdates(fromMenu = false): void {
  answerInDialog ||= fromMenu
  if (mode.kind === 'unsupported') {
    send(lastStatus)
    return
  }
  // One being downloaded finishes first
  if (lastStatus.state === 'downloading') {
    send(lastStatus)
    return
  }
  // One downloaded stays ready, but is still checked against what's newer (see update-ready.ts); asked from
  // the menu, the answer is that it's ready
  if (lastStatus.state === 'downloaded' && fromMenu) send(lastStatus)
  autoUpdater.checkForUpdates().catch((err) => {
    if (shown({ kind: 'error' })) send({ state: 'error', message: String(err) })
  })
}

/** "Restart now": installs the downloaded update and starts the new version. */
export function installUpdate(): void {
  if (lastStatus.state !== 'downloaded') return
  if (mode.kind === 'pretend') {
    console.log('[updates] would install', lastStatus.version, '(a test feed: nothing to install)')
    return
  }
  if (mode.kind === 'replace' && pendingMacApp) {
    installMacUpdate(pendingMacApp, true)
    pendingMacApp = null
    app.quit()
    return
  }
  autoUpdater.quitAndInstall()
}
