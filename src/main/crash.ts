import { app, dialog, type BrowserWindow, type WebContents } from 'electron'
import { log } from './log'

// When something breaks that nobody caught, Hubbub writes it to its log and carries on where it can:
// an error in the main process doesn't take the app down, and a window whose page crashed is loaded again
// instead of staying blank.

/** A window that crashes this often in a minute isn't loaded again without asking */
const MAX_RELOADS = 2

export function containCrashes(getWindow: () => BrowserWindow | null, isQuitting: () => boolean): void {
  process.on('uncaughtException', (err) => {
    console.error('Uncaught error in the main process:', err)
  })
  process.on('unhandledRejection', (reason) => {
    console.error('Unhandled rejection in the main process:', reason)
  })

  const crashes: number[] = []
  app.on('render-process-gone', (_e, contents: WebContents, details) => {
    const win = getWindow()
    const isMain = !!win && !win.isDestroyed() && contents === win.webContents
    log('error', 'main', `A ${isMain ? 'window' : 'page inside the window'} stopped:`, {
      reason: details.reason,
      exitCode: details.exitCode
    })
    if (!isMain || isQuitting() || details.reason === 'clean-exit') return
    const now = Date.now()
    crashes.push(now)
    while (crashes.length && now - crashes[0] > 60_000) crashes.shift()
    if (crashes.length <= MAX_RELOADS) return win.webContents.reload()
    crashes.length = 0
    void dialog
      .showMessageBox(win, {
        type: 'error',
        message: 'Hubbub’s window keeps stopping',
        detail:
          'It was loaded again and stopped again. You can try once more, or quit. What happened is in the log (Settings → About → Open log folder).',
        buttons: ['Try again', 'Quit'],
        defaultId: 0,
        cancelId: 0
      })
      .then(({ response }) => {
        if (response === 1) app.quit()
        else if (!win.isDestroyed()) win.webContents.reload()
      })
  })
  app.on('child-process-gone', (_e, details) => {
    if (details.reason === 'clean-exit') return
    log('error', 'main', 'A helper process stopped:', {
      type: details.type,
      reason: details.reason,
      exitCode: details.exitCode,
      name: details.name ?? details.serviceName
    })
  })
}
