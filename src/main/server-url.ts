// Server addresses: as the user types them, and as a server's login flow hands them back. Kept apart from
// accounts.ts (which needs Electron) so that they can be tested.

/** Normalizes user input like "cloud.example.com/" or "https://example.com/nextcloud/index.php" */
export function normalizeServerUrl(input: string): string {
  let s = input.trim()
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`
  const url = new URL(s)
  let path = url.pathname.replace(/\/index\.php.*$/, '').replace(/\/(apps|login|call)\/.*$/, '')
  path = path.replace(/\/+$/, '')
  return `${url.protocol}//${url.host}${path}`
}

/**
 * An address from the login flow, if it is a web page on the server being added: never another kind of
 * link the system would hand to some other app, another site, or http for an https server.
 */
export function flowUrl(value: unknown, serverUrl: string, hosts: string[]): string {
  let url: URL
  try {
    url = new URL(String(value))
  } catch {
    throw new Error('The server’s answer to signing in isn’t valid.')
  }
  const secure = new URL(serverUrl).protocol === 'https:'
  if (url.protocol !== 'https:' && (secure || url.protocol !== 'http:')) {
    throw new Error(`The server asked to open a ${url.protocol} address to sign in, which Hubbub won’t do.`)
  }
  if (!hosts.includes(url.host)) {
    throw new Error(`The server asked to sign in on another site (${url.host}), which Hubbub won’t do.`)
  }
  return url.href
}

/** The server address the login flow reports, kept on https when it was added with https */
export function loginServerUrl(reported: string | undefined, serverUrl: string): string {
  if (!reported) return serverUrl
  const url = normalizeServerUrl(reported)
  // Behind a proxy that doesn't tell Nextcloud about https, it reports its own address as http
  return serverUrl.startsWith('https://') && url.startsWith('http://') ? `https://${url.slice(7)}` : url
}

/** Whether `url` is a page of the Nextcloud at `serverUrl` (same site, under its path) */
export function isServerPage(serverUrl: string, url: string): boolean {
  try {
    const base = new URL(serverUrl.replace(/\/*$/, '/'))
    const page = new URL(url)
    return page.origin === base.origin && `${page.pathname}/`.startsWith(base.pathname)
  } catch {
    return false
  }
}

/** Nextcloud's sign-out page */
export function isLogout(url: string): boolean {
  try {
    return /\/logout\/?$/.test(new URL(url).pathname)
  } catch {
    return false
  }
}

/** What is said when an address that isn't encrypted is given without the user having agreed to it */
export const NOT_ENCRYPTED =
  'This address isn’t encrypted (http, not https): your password and calendar can be read on the network. Tick “Use this address anyway” to go on.'

/**
 * Refuses an address that isn't encrypted (http) for something sent with a password, or that is itself the
 * secret (a calendar link), unless the user said to go on. https, and what becomes https, passes.
 */
export function requireEncrypted(url: URL | string, allowed: boolean | undefined): void {
  const protocol = typeof url === 'string' ? new URL(url).protocol : url.protocol
  if (protocol === 'http:' && allowed !== true) throw new Error(NOT_ENCRYPTED)
}
