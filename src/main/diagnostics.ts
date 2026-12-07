import { app, dialog, shell, type BrowserWindow } from 'electron'
import { writeFile } from 'node:fs/promises'
import { hostname, release, userInfo } from 'node:os'
import type { DiagnosticsOptions } from '@shared/ipc'
import { getCredentials, listAccounts } from './accounts'
import { buildReport, serverSummary, type DiagnosticsServer } from './diagnostics-report'
import { ocsRequest } from './http'
import { getImapSettings } from './imap'
import { logDir, recentLog } from './log'
import { mt } from './i18n'

// Settings → About: "Export diagnostics…" saves one text file to send along with a problem report, and
// "Open log folder" shows where the log is. Nothing is sent anywhere by Hubbub itself.

const hostOf = (url: string): string => {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

async function serverOf(account: ReturnType<typeof listAccounts>[number]): Promise<DiagnosticsServer> {
  let summary = { version: 'no answer', apps: [] as string[] }
  try {
    const res = await ocsRequest(getCredentials(account.id), {
      accountId: account.id,
      method: 'GET',
      path: '/ocs/v2.php/cloud/capabilities',
      timeoutMs: 8000
    })
    summary = res.ok
      ? serverSummary(res.data)
      : { version: `no answer (${res.error ?? res.status})`, apps: [] }
  } catch {
    // Not signed in any more, or not reachable: said as "no answer"
  }
  const hasMailApp = summary.apps.some((a) => a.split(' ')[0] === 'mail')
  return {
    address: account.serverUrl,
    loginName: account.loginName,
    ...summary,
    mail: getImapSettings(account.id) ? 'a mail server' : hasMailApp ? 'Nextcloud Mail' : 'none'
  }
}

/** Names that say whose computer and servers these are, to take out of a log handed on without them */
function names(): string[] {
  const out: string[] = [hostname(), hostname().split('.')[0]]
  try {
    out.push(userInfo().username)
  } catch {
    // No such user (a container)
  }
  for (const a of listAccounts()) {
    out.push(
      hostOf(a.serverUrl),
      hostOf(a.serverUrl).split(':')[0],
      a.loginName,
      a.userId,
      a.displayName,
      a.label
    )
    const imap = getImapSettings(a.id) as Record<string, unknown> | null
    for (const key of ['host', 'user', 'username', 'email', 'smtpHost', 'smtpUser']) {
      const v = imap?.[key]
      if (typeof v === 'string') out.push(v)
    }
  }
  return out.filter(Boolean)
}

/** Development aid: where to save without asking (never in an installed Hubbub) */
const testFile = (): string | undefined =>
  app.isPackaged ? undefined : process.env.HUBBUB_DIAGNOSTICS_FILE || undefined

/** Asks where to save the diagnostics and writes them; the path, or null when cancelled */
export async function exportDiagnostics(
  window: BrowserWindow | null,
  options: DiagnosticsOptions,
  keychain?: string
): Promise<string | null> {
  const includeAddresses = options?.includeAddresses === true
  const features: Record<string, boolean> = {}
  for (const [k, v] of Object.entries(options?.features ?? {}).slice(0, 60)) {
    if (/^[\w-]{1,40}$/.test(k)) features[k] = v === true
  }
  const servers = await Promise.all(listAccounts().map(serverOf))
  const when = new Date()
  const text = buildReport(
    {
      when,
      app: { version: app.getVersion(), packaged: app.isPackaged },
      system: { platform: process.platform, release: release(), arch: process.arch, locale: app.getLocale() },
      versions: {
        electron: process.versions.electron,
        chrome: process.versions.chrome,
        node: process.versions.node
      },
      keychain,
      features,
      servers,
      names: names(),
      log: recentLog()
    },
    includeAddresses
  )
  let path = testFile()
  if (!path) {
    const stamp = when.toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-')
    const dialogOptions = {
      title: mt('dialogs.exportDiagnostics'),
      defaultPath: `hubbub-diagnostics-${stamp}.txt`,
      filters: [{ name: mt('dialogs.textFiles'), extensions: ['txt'] }]
    }
    const res = window
      ? await dialog.showSaveDialog(window, dialogOptions)
      : await dialog.showSaveDialog(dialogOptions)
    if (res.canceled || !res.filePath) return null
    path = res.filePath
  }
  await writeFile(path, text, { encoding: 'utf8', mode: 0o600 })
  return path
}

export function openLogFolder(): void {
  void shell.openPath(logDir())
}
