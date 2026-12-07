import { anonymize } from './log-redact'

// The text of a diagnostics export: what Hubbub and the computer are, which parts are on, what each
// server runs, and the recent log. Servers are "Server 1", "Server 2" …; their addresses and the names
// signed in with are only there when the user asked for them, and are taken out of the log otherwise.

export interface DiagnosticsServer {
  /** The server's address and the name signed in with; left out of the export unless asked for */
  address: string
  loginName: string
  /** Nextcloud's version, or why it couldn't be asked */
  version: string
  /** The server's apps Hubbub works with, and their versions where the server tells */
  apps: string[]
  mail: 'Nextcloud Mail' | 'a mail server' | 'none'
}

export interface DiagnosticsInfo {
  when: Date
  app: { version: string; packaged: boolean }
  system: { platform: string; release: string; arch: string; locale: string }
  versions: { electron: string; chrome: string; node: string }
  /** How passwords are kept on this computer */
  keychain?: string
  features: Record<string, boolean>
  servers: DiagnosticsServer[]
  /** Names to take out of the log when addresses aren't included: other hosts, sign-in names, the computer's */
  names: string[]
  log: string
}

const hostOf = (url: string): string => {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

export function buildReport(info: DiagnosticsInfo, includeAddresses: boolean): string {
  const on = Object.entries(info.features)
    .filter(([, v]) => v)
    .map(([k]) => k)
  const off = Object.entries(info.features)
    .filter(([, v]) => !v)
    .map(([k]) => k)
  const lines = [
    'Hubbub diagnostics',
    `Made: ${info.when.toISOString()}`,
    includeAddresses
      ? 'Includes server addresses and sign-in names. No passwords, messages or mail.'
      : 'Without server addresses, sign-in names or mail addresses. No passwords, messages or mail.',
    '',
    '== Hubbub ==',
    `Version: ${info.app.version}${info.app.packaged ? '' : ' (development build)'}`,
    `Electron: ${info.versions.electron} (Chromium ${info.versions.chrome}, Node ${info.versions.node})`,
    `System: ${info.system.platform} ${info.system.release} (${info.system.arch}), language ${info.system.locale}`,
    ...(info.keychain ? [`Passwords: ${info.keychain}`] : []),
    '',
    '== Features ==',
    `On: ${on.join(', ') || 'none'}`,
    `Off: ${off.join(', ') || 'none'}`,
    '',
    `== Servers (${info.servers.length}) ==`
  ]
  info.servers.forEach((s, i) => {
    lines.push(`Server ${i + 1}: Nextcloud ${s.version}`)
    if (includeAddresses) lines.push(`  Address: ${s.address}`, `  Signed in as: ${s.loginName}`)
    lines.push(`  Mail: ${s.mail}`)
    if (s.apps.length) lines.push(`  Apps: ${s.apps.join(', ')}`)
  })
  const hosts = info.servers.map((s) => hostOf(s.address))
  const log = includeAddresses ? info.log : anonymize(info.log, info.names, hosts)
  lines.push('', '== Recent log ==', log.trimEnd() || '(empty)', '')
  return lines.join('\n')
}

/** What a server's answer about itself (its capabilities) says of its version and apps */
export function serverSummary(data: unknown): { version: string; apps: string[] } {
  const d = (data ?? {}) as {
    version?: { string?: unknown }
    capabilities?: Record<string, unknown>
  }
  const version = typeof d.version?.string === 'string' ? d.version.string : 'unknown version'
  const caps = d.capabilities && typeof d.capabilities === 'object' ? d.capabilities : {}
  const apps = Object.keys(caps)
    .filter((name) => /^[\w.-]{1,40}$/.test(name))
    .sort()
    .map((name) => {
      const v = (caps[name] as { version?: unknown } | null)?.version
      return typeof v === 'string' && /^[\w.+-]{1,30}$/.test(v) ? `${name} ${v}` : name
    })
  return { version, apps }
}
