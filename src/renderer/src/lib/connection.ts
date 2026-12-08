// Why a server can't be reached, in words: the network errors come as Chromium's codes
// ("net::ERR_INTERNET_DISCONNECTED"), which are kept only as the details.
import { t } from '@renderer/i18n'

export type ProblemKind = 'offline' | 'not-found' | 'not-answering' | 'unavailable' | 'server-error' | 'other'

export interface ConnectionProblem {
  kind: ProblemKind
  /** A sentence for people */
  text: string
  /** The error as it came, for the curious (a tooltip) */
  detail?: string
}

const OFFLINE = /ERR_INTERNET_DISCONNECTED|ERR_NETWORK_IO_SUSPENDED/
const NOT_FOUND = /ERR_NAME_NOT_RESOLVED|ERR_NAME_RESOLUTION_FAILED|ENOTFOUND/
const NOT_ANSWERING =
  /ERR_CONNECTION_(TIMED_OUT|REFUSED|RESET|CLOSED|FAILED|ABORTED)|ERR_TIMED_OUT|ERR_ADDRESS_UNREACHABLE|ERR_NETWORK_CHANGED|ERR_EMPTY_RESPONSE|^aborted$/

/** The problem behind a failed connection: its error message and, when the server answered, its HTTP status */
export function connectionProblem(error: string | undefined, status?: number): ConnectionProblem {
  const detail = error || (status ? `HTTP ${status}` : undefined)
  const e = error ?? ''
  if (OFFLINE.test(e)) return { kind: 'offline', text: t('connection.offline'), detail }
  if (NOT_FOUND.test(e)) return { kind: 'not-found', text: t('connection.notFound'), detail }
  if (NOT_ANSWERING.test(e)) return { kind: 'not-answering', text: t('connection.notAnswering'), detail }
  if (status === 502 || status === 503 || status === 504)
    return { kind: 'unavailable', text: t('connection.unavailable'), detail }
  if (status && status >= 500) return { kind: 'server-error', text: t('connection.serverError'), detail }
  // Anything else is said as it came (such as "Nextcloud Talk is not enabled on this server")
  return { kind: 'other', text: error || t('connection.unreachable') }
}

// Mail servers are reached by the main process: their errors come in words (see describeImapError) or as
// Node's codes
const MAIL_SERVER =
  /The server (for sending )?(wasn’t found|refused the connection|didn’t answer|stopped answering)|Servern (för utgående e-post )?(hittades inte|vägrade anslutningen|svarade inte|slutade svara)|\b(ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|ENETDOWN|ENOTFOUND|EAI_AGAIN|EPIPE)\b|Connection not available|Unexpected close|Connection closed unexpectedly|Socket closed/

/**
 * Whether a request failed for want of a connection (the computer is offline, the server can't be reached
 * or is down for a moment), rather than the server refusing it: then it can wait and be tried again
 */
export function isConnectionError(err: unknown): boolean {
  const e = err as { message?: unknown; status?: unknown } | null
  const message = typeof e?.message === 'string' ? e.message : typeof err === 'string' ? err : ''
  const status = typeof e?.status === 'number' ? e.status : undefined
  if (status === 502 || status === 503 || status === 504) return true
  if (OFFLINE.test(message) || NOT_FOUND.test(message) || NOT_ANSWERING.test(message)) return true
  if (MAIL_SERVER.test(message)) return true
  return /\bHTTP (502|503|504)\b/.test(message)
}

/** An error in words, saying so plainly when it was for want of a connection */
export const errorText = (err: unknown): string =>
  isConnectionError(err) ? t('connection.errorText') : err instanceof Error ? err.message : String(err)
