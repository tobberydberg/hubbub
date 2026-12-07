import { app, Menu, shell, type BrowserWindow, type MenuItemConstructorOptions } from 'electron'
import type { MenuCommand } from '@shared/ipc'
import { mt, onLanguageChange } from './i18n'
import { checkForUpdates } from './updater'

export const ISSUES_URL = 'https://github.com/tobberydberg/hubbub/issues'
/** The user documentation (docs/, published to GitHub Pages) */
export const DOCS_URL = 'https://tobberydberg.github.io/hubbub/'

let rebuildOnLanguageChange: (() => void) | null = null

export function buildMenu(getWindow: () => BrowserWindow | null): void {
  // In the window's language; built again when it changes
  rebuildOnLanguageChange?.()
  rebuildOnLanguageChange = onLanguageChange(() => buildMenu(getWindow))
  const send = (cmd: MenuCommand) => (): void => {
    const win = getWindow()
    if (!win) return
    win.show()
    win.webContents.send('menu:command', cmd)
  }
  const isMac = process.platform === 'darwin'

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about', label: mt('menu.about', { app: app.name }) },
              { label: mt('menu.checkForUpdates'), click: () => checkForUpdates(true) },
              { type: 'separator' },
              { label: mt('menu.settings'), accelerator: 'Cmd+,', click: send({ type: 'open-settings' }) },
              { type: 'separator' },
              { role: 'services', label: mt('menu.services') },
              { type: 'separator' },
              { role: 'hide', label: mt('menu.hide', { app: app.name }) },
              { role: 'hideOthers', label: mt('menu.hideOthers') },
              { role: 'unhide', label: mt('menu.showAll') },
              { type: 'separator' },
              { role: 'quit', label: mt('menu.quit', { app: app.name }) }
            ]
          } satisfies MenuItemConstructorOptions
        ]
      : []),
    {
      label: mt('menu.file'),
      submenu: [
        {
          label: mt('menu.addServer'),
          accelerator: 'CmdOrCtrl+Shift+N',
          click: send({ type: 'add-server' })
        },
        {
          label: mt('menu.newConversation'),
          accelerator: 'CmdOrCtrl+N',
          click: send({ type: 'new-conversation' })
        },
        ...(isMac
          ? []
          : [
              { type: 'separator' as const },
              { label: mt('menu.settings'), accelerator: 'Ctrl+,', click: send({ type: 'open-settings' }) }
            ]),
        { type: 'separator' },
        isMac ? { role: 'close', label: mt('menu.closeWindow') } : { role: 'quit', label: mt('menu.exit') }
      ]
    },
    {
      label: mt('menu.edit'),
      submenu: [
        { role: 'undo', label: mt('menu.undo') },
        { role: 'redo', label: mt('menu.redo') },
        { type: 'separator' },
        { role: 'cut', label: mt('menu.cut') },
        { role: 'copy', label: mt('menu.copy') },
        { role: 'paste', label: mt('menu.paste') },
        ...(isMac ? [{ role: 'pasteAndMatchStyle' as const, label: mt('menu.pasteAndMatchStyle') }] : []),
        { role: 'delete', label: mt('menu.delete') },
        { role: 'selectAll', label: mt('menu.selectAll') }
      ]
    },
    {
      label: mt('menu.view'),
      submenu: [
        { label: mt('menu.findChannel'), accelerator: 'CmdOrCtrl+K', click: send({ type: 'find-channel' }) },
        {
          label: mt('menu.searchMessages'),
          accelerator: 'CmdOrCtrl+Shift+F',
          click: send({ type: 'focus-search' })
        },
        {
          label: mt('menu.toggleSidebar'),
          accelerator: 'CmdOrCtrl+Shift+D',
          click: send({ type: 'toggle-sidebar' })
        },
        { type: 'separator' },
        { role: 'reload', label: mt('menu.reload') },
        { role: 'toggleDevTools', label: mt('menu.toggleDevTools') },
        { type: 'separator' },
        { role: 'resetZoom', label: mt('menu.actualSize') },
        { role: 'zoomIn', label: mt('menu.zoomIn') },
        { role: 'zoomOut', label: mt('menu.zoomOut') },
        { type: 'separator' },
        { role: 'togglefullscreen', label: mt('menu.toggleFullScreen') }
      ]
    },
    {
      label: mt('menu.history'),
      submenu: [
        {
          label: mt('menu.previousChannel'),
          accelerator: 'Alt+Up',
          click: send({ type: 'navigate', direction: 'prev', unreadOnly: false })
        },
        {
          label: mt('menu.nextChannel'),
          accelerator: 'Alt+Down',
          click: send({ type: 'navigate', direction: 'next', unreadOnly: false })
        },
        {
          label: mt('menu.previousUnread'),
          accelerator: 'Alt+Shift+Up',
          click: send({ type: 'navigate', direction: 'prev', unreadOnly: true })
        },
        {
          label: mt('menu.nextUnread'),
          accelerator: 'Alt+Shift+Down',
          click: send({ type: 'navigate', direction: 'next', unreadOnly: true })
        }
      ]
    },
    {
      role: 'window',
      label: mt('menu.window'),
      submenu: [
        { role: 'minimize', label: mt('menu.minimize') },
        ...(isMac
          ? [
              { role: 'zoom' as const, label: mt('menu.zoom') },
              { type: 'separator' as const },
              { role: 'front' as const, label: mt('menu.bringAllToFront') }
            ]
          : [{ role: 'close' as const, label: mt('menu.closeWindow') }])
      ]
    },
    {
      role: 'help',
      label: mt('menu.help'),
      submenu: [
        { label: mt('menu.hubbubHelp'), click: () => shell.openExternal(DOCS_URL) },
        {
          label: mt('menu.keyboardShortcuts'),
          accelerator: 'CmdOrCtrl+/',
          click: send({ type: 'keyboard-shortcuts' })
        },
        { type: 'separator' },
        ...(isMac ? [] : [{ label: mt('menu.checkForUpdates'), click: () => checkForUpdates(true) }]),
        { label: mt('menu.reportIssue'), click: () => shell.openExternal(ISSUES_URL) }
      ]
    }
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
