import type { GraphRequest, MsAccountInfo, MsPart } from '@shared/microsoft'
import { useApp } from '@renderer/store/app'
import { useMicrosoft } from '@renderer/store/microsoft'

// Microsoft accounts in the window: which show where, Graph requests, and the hub. An account shown
// "integrated" adds its mail, calendars and contacts to one server's parts; one shown as its own hub has an
// entry of its own in the left bar, and while it's chosen the server's parts show only the account's.

const errorText = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

export class GraphError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Throttled: the seconds Graph asks to wait */
    readonly retryAfter?: number,
    /** Graph's error code (ErrorItemNotFound, ErrorInvalidRequest, …) */
    readonly code?: string
  ) {
    super(message)
  }
}

/** A Graph failure as Graph said it (its code, message and status), so a report tells what happened */
export function graphErrorDetail(err: unknown): string {
  if (!(err instanceof GraphError)) return errorText(err)
  const said = [err.code, err.message].filter(Boolean).join(': ')
  return err.message === `HTTP ${err.status}` && !err.code ? said : `${said} (HTTP ${err.status})`
}

/** A Graph request as the account; its answer, or a GraphError */
export async function graph<T>(ms: string, req: GraphRequest): Promise<T> {
  let res
  try {
    res = await window.hubbub.microsoft.graph<T>(ms, req)
  } catch (err) {
    throw new Error(errorText(err))
  }
  if (!res.ok) throw new GraphError(res.error || `HTTP ${res.status}`, res.status, res.retryAfter, res.code)
  return res.data as T
}

export const graphGet = <T>(
  ms: string,
  path: string,
  query?: GraphRequest['query'],
  headers?: Record<string, string>
): Promise<T> =>
  graph<T>(ms, { method: 'GET', path, ...(query ? { query } : {}), ...(headers ? { headers } : {}) })

/** All pages of a list (up to `max` items), following Graph's next links */
export async function graphAll<T>(
  ms: string,
  path: string,
  query?: GraphRequest['query'],
  max = 5000,
  headers?: Record<string, string>
): Promise<T[]> {
  const out: T[] = []
  let page = await graphGet<{ value?: T[]; '@odata.nextLink'?: string }>(ms, path, query, headers)
  for (;;) {
    out.push(...(page.value ?? []))
    const next = page['@odata.nextLink']
    if (!next || out.length >= max) return out
    page = await graphGet(ms, next, undefined, headers)
  }
}

/** Loads the accounts and follows their changes (once) */
let watching = false
export async function loadMicrosoft(): Promise<void> {
  const list = await window.hubbub.microsoft.list().catch(() => [] as MsAccountInfo[])
  setAccounts(list)
  if (watching) return
  watching = true
  window.hubbub.microsoft.onChanged(setAccounts)
  // Choosing anything else in the left bar leaves the hub
  let last = ''
  useApp.subscribe((s) => {
    const a = s.activeAccountId ? s.accounts[s.activeAccountId] : undefined
    const now = `${s.activeAccountId}|${a?.view}`
    if (now === last) return
    last = now
    if (!entering && useMicrosoft.getState().hub) useMicrosoft.setState({ hub: null })
  })
}

export function setAccounts(list: MsAccountInfo[]): void {
  useMicrosoft.setState((s) => {
    s.accounts = list
    if (s.hub && !list.some((a) => a.id === s.hub && a.mode === 'hub')) s.hub = null
  })
}

let entering = false

/** Shows a Microsoft account's hub, in one of its parts (shown with its server's views) */
export function enterHub(ms: string, show: () => void): void {
  entering = true
  try {
    useMicrosoft.setState({ hub: ms })
    show()
  } finally {
    entering = false
  }
}

/** The company directory also needs a work account that agreed to its permissions (signed in again) */
const usable = (a: MsAccountInfo, part: MsPart): boolean =>
  !!a.parts[part] && !a.needsSignIn && (part !== 'directory' || (a.personal === false && !a.missingScopes))

/** The Microsoft accounts read with a server for a part (integrated, and hubs kept with it) */
export function msAccountsOf(serverId: string, part: MsPart): MsAccountInfo[] {
  return useMicrosoft.getState().accounts.filter((a) => a.serverId === serverId && usable(a, part))
}

/** The hub shown, when it's this server's */
export function hubOf(serverId: string): MsAccountInfo | undefined {
  const s = useMicrosoft.getState()
  return s.hub ? s.accounts.find((a) => a.id === s.hub && a.serverId === serverId) : undefined
}

/**
 * Which Microsoft accounts a server's part shows now: in a hub only that account (and nothing of the
 * server's own); otherwise the ones integrated into the server
 */
export function msShown(serverId: string, part: MsPart): { accounts: string[]; onlyMs: boolean } {
  const hub = hubOf(serverId)
  if (hub) return { accounts: usable(hub, part) ? [hub.id] : [], onlyMs: true }
  return {
    accounts: msAccountsOf(serverId, part)
      .filter((a) => a.mode === 'integrated')
      .map((a) => a.id),
    onlyMs: false
  }
}

/** The same, as a hook */
export function useMsShown(serverId: string, part: MsPart): { accounts: string[]; onlyMs: boolean } {
  const hub = useMicrosoft((s) => s.hub)
  const accounts = useMicrosoft((s) => s.accounts)
  void hub
  void accounts
  return msShown(serverId, part)
}

/**
 * Signs a Microsoft account in again, as it is (the same parts, server and way of showing), so it's asked
 * for what Hubbub asks for now; null once done (or cancelled), else what went wrong
 */
export async function signInAgain(a: MsAccountInfo): Promise<string | null> {
  try {
    const r = await window.hubbub.microsoft.signIn({
      clientId: a.clientId,
      tenant: a.tenant,
      mode: a.mode,
      serverId: a.serverId,
      parts: a.parts,
      replaces: a.id
    })
    if (r.ok) setAccounts(await window.hubbub.microsoft.list())
    return r.ok || r.error === 'cancelled' ? null : r.error
  } catch (err) {
    return errorText(err)
  }
}

export function msAccount(ms: string): MsAccountInfo | undefined {
  return useMicrosoft.getState().accounts.find((a) => a.id === ms)
}

export function setMsError(key: string, error: string | undefined): void {
  useMicrosoft.setState((s) => {
    s.errors[key] = error
  })
}

export { errorText as msErrorText }
