import { app, Menu, nativeImage, session, Tray, type BrowserWindow } from 'electron'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { DesktopSettings, MenuBarAction, MenuBarState } from '@shared/ipc'
import { readJson, writeJson } from './storage'
import { mt, setMainLanguage, type MainKey } from './i18n'

// Desktop integration: settings that matter without the window (background mode, login item,
// spell checking), the tray icon on Windows and Linux, and the menu bar icon (macOS; the same tray
// elsewhere) with the next meeting, the rest of today, what's unread and your status.

const FILE = 'desktop-settings.json'
const isMac = process.platform === 'darwin'

let settings: DesktopSettings | null = null

export function getSettings(): DesktopSettings {
  settings ??= {
    // Mattermost's default: keep running in the notification area on Windows and Linux
    runInBackground: !isMac,
    openAtLogin: false,
    spellcheck: true,
    ...readJson<Partial<DesktopSettings>>(FILE, {})
  }
  return settings
}

export function setSettings(
  patch: Partial<DesktopSettings>,
  getWindow: () => BrowserWindow | null
): DesktopSettings {
  const next = { ...getSettings() }
  for (const key of ['runInBackground', 'openAtLogin', 'spellcheck'] as const) {
    if (typeof patch[key] === 'boolean') next[key] = patch[key]
  }
  if (patch.language === 'en' || patch.language === 'sv') next.language = patch.language
  settings = next
  writeJson(FILE, next)
  // Menus and the tray in the window's language
  if (next.language) setMainLanguage(next.language)
  applySettings(getWindow)
  return next
}

export function applySettings(getWindow: () => BrowserWindow | null): void {
  const s = getSettings()
  setOpenAtLogin(s.openAtLogin)
  session.defaultSession.setSpellCheckerEnabled(s.spellcheck)
  if (s.spellcheck) setSpellCheckerLanguages()
  trayWindow = getWindow
  refreshTray()
}

/** macOS uses the system spell checker; elsewhere pick the dictionaries for the user's languages. */
function setSpellCheckerLanguages(): void {
  if (isMac) return
  const ses = session.defaultSession
  const available = ses.availableSpellCheckerLanguages
  const wanted = new Set<string>()
  for (const lang of app.getPreferredSystemLanguages()) {
    const exact = available.find((a) => a.toLowerCase() === lang.toLowerCase())
    const base = available.find((a) => a.split('-')[0] === lang.split('-')[0])
    const pick = exact ?? base
    if (pick) wanted.add(pick)
  }
  if (!wanted.size && available.includes('en-US')) wanted.add('en-US')
  ses.setSpellCheckerLanguages([...wanted].slice(0, 3))
}

/** Launched by the login item: start in the background instead of popping up a window. */
export function launchedAtLogin(): boolean {
  if (process.argv.includes('--hidden')) return true
  return isMac && app.getLoginItemSettings().wasOpenedAtLogin
}

function setOpenAtLogin(enabled: boolean): void {
  if (!app.isPackaged) return // a dev build would register the Electron binary
  if (process.platform === 'linux') {
    // Electron has no login item API on Linux; use the XDG autostart directory
    const dir = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'autostart')
    const file = join(dir, 'hubbub.desktop')
    if (!enabled) return void rmSync(file, { force: true })
    const exec = process.env.APPIMAGE || process.execPath
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      file,
      `[Desktop Entry]\nType=Application\nName=Hubbub\nExec="${exec}" --hidden\nX-GNOME-Autostart-enabled=true\n`
    )
    return
  }
  app.setLoginItemSettings({ openAtLogin: enabled, args: enabled && !isMac ? ['--hidden'] : [] })
}

// --- Tray ------------------------------------------------------------------------

let tray: Tray | null = null
let unread = false

// resources/ is packaged inside app.asar, which nativeImage can read from
const resource = (name: string): string => join(__dirname, '../../resources', name)

function trayImage(): Electron.NativeImage {
  // The menu bar's template image: macOS colors it for light and dark menu bars
  if (isMac) {
    const image = nativeImage.createFromPath(resource('trayTemplate.png'))
    image.setTemplateImage(true)
    return image
  }
  return nativeImage.createFromPath(resource(unread ? 'tray-unread.png' : 'tray.png'))
}

export function showWindow(getWindow: () => BrowserWindow | null): void {
  const win = getWindow()
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

let trayWindow: () => BrowserWindow | null = () => null
/** What the menu bar icon shows; null while it's switched off */
let menuBar: MenuBarState | null = null

/** The tray as things are: there with the menu bar's menu, there as the background-mode icon, or gone */
function refreshTray(): void {
  const wanted = !!menuBar || (!isMac && getSettings().runInBackground)
  if (!wanted) return destroyTray()
  if (!tray) {
    tray = new Tray(trayImage())
    tray.setToolTip('Hubbub')
    // On Windows and Linux a click opens the window; macOS opens the menu
    if (!isMac) tray.on('click', () => showWindow(trayWindow))
  }
  if (isMac) tray.setTitle(menuBar?.title ? ` ${menuBar.title}` : '')
  tray.setContextMenu(Menu.buildFromTemplate(trayMenu()))
}

/** Tells the window what was chosen, and shows it */
function act(action: MenuBarAction): void {
  showWindow(trayWindow)
  trayWindow()?.webContents.send('menuBar:action', action)
}

const STATUSES: { status: string; label: MainKey }[] = [
  { status: 'online', label: 'tray.online' },
  { status: 'away', label: 'tray.away' },
  { status: 'dnd', label: 'tray.dnd' },
  { status: 'invisible', label: 'tray.invisible' }
]

function trayMenu(): Electron.MenuItemConstructorOptions[] {
  const m = menuBar
  const items: Electron.MenuItemConstructorOptions[] = []
  if (m?.next) {
    const n = m.next
    items.push(
      { label: n.when, enabled: false },
      { label: n.title, click: () => act({ kind: 'hub', accountId: n.accountId, eventId: n.eventId }) },
      ...(n.sub ? [{ label: n.sub, enabled: false }] : []),
      ...(n.joinable
        ? [
            {
              label: mt('tray.joinCall'),
              click: () => act({ kind: 'join', accountId: n.accountId, eventId: n.eventId })
            }
          ]
        : []),
      {
        label: mt('tray.openHub'),
        click: () => act({ kind: 'hub', accountId: n.accountId, eventId: n.eventId })
      },
      { type: 'separator' }
    )
  } else if (m) items.push({ label: mt('tray.noMoreMeetings'), enabled: false }, { type: 'separator' })
  if (m?.later.length) {
    items.push(
      { label: mt('tray.laterToday'), enabled: false },
      ...m.later.map((e) => ({
        label: `${e.time}  ${e.title}`,
        click: () => act({ kind: 'hub', accountId: e.accountId, eventId: e.eventId })
      })),
      { type: 'separator' }
    )
  }
  if (m?.chat || m?.mail) {
    if (m.chat) {
      const c = m.chat
      items.push({
        label: c.unread ? mt('tray.chatUnread', { count: c.unread }) : mt('tray.chat'),
        click: () => act({ kind: 'chat', accountId: c.accountId })
      })
    }
    if (m.mail) {
      const mail = m.mail
      items.push({
        label: mail.unread ? mt('tray.mailUnread', { count: mail.unread }) : mt('tray.mail'),
        click: () => act({ kind: 'mail', accountId: mail.accountId })
      })
    }
    items.push({ type: 'separator' })
  }
  if (m?.status) {
    const st = m.status
    items.push(
      {
        label: mt('tray.statusChange', { status: st.label }),
        submenu: STATUSES.map((s) => ({
          label: mt(s.label),
          type: 'radio' as const,
          checked: s.status === st.status,
          click: () => act({ kind: 'status', accountId: st.accountId, status: s.status })
        }))
      },
      { type: 'separator' }
    )
  }
  items.push(
    { label: mt('tray.open'), click: () => showWindow(trayWindow) },
    { type: 'separator' },
    { label: mt('tray.quit'), click: () => app.quit() }
  )
  return items
}

/** The window's view of the day for the menu bar icon; null puts it away */
export function setMenuBar(state: MenuBarState | null, getWindow: () => BrowserWindow | null): void {
  trayWindow = getWindow
  menuBar = state
  refreshTray()
  // Automated checks of a development build read the menu from the log
  if (!app.isPackaged && process.env.HUBBUB_SCREENSHOT)
    console.log(
      '[menubar]',
      JSON.stringify({
        title: state?.title ?? null,
        tray: !!tray,
        menu: trayMenu().map((i) =>
          i.type === 'separator' ? '---' : `${i.label}${i.enabled === false ? ' (label)' : ''}`
        )
      })
    )
}

function destroyTray(): void {
  tray?.destroy()
  tray = null
}

/** Shows a dot on the tray icon while there are unread messages. */
export function setTrayUnread(count: number, mention: boolean): void {
  const next = count > 0 || mention
  if (next === unread) return
  unread = next
  if (!isMac) tray?.setImage(trayImage())
  tray?.setToolTip(
    next ? (count > 0 ? mt('tray.tooltipUnread', { count }) : mt('tray.tooltipUnreadMessages')) : 'Hubbub'
  )
}

/** Whether closing the window should only hide it. */
export function keepRunningOnClose(): boolean {
  return isMac || (getSettings().runInBackground && tray !== null)
}
