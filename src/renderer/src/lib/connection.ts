// Why a server can't be reached, in words: the network errors come as Chromium's codes
// ("net::ERR_INTERNET_DISCONNECTED"), which are kept only as the details.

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
  if (OFFLINE.test(e)) return { kind: 'offline', text: 'You’re offline.', detail }
  if (NOT_FOUND.test(e))
    return { kind: 'not-found', text: 'The server wasn’t found. Check your internet connection.', detail }
  if (NOT_ANSWERING.test(e)) return { kind: 'not-answering', text: 'The server isn’t answering.', detail }
  if (status === 502 || status === 503 || status === 504)
    return {
      kind: 'unavailable',
      text: 'The server is unavailable for the moment, maybe for maintenance.',
      detail
    }
  if (status && status >= 500) return { kind: 'server-error', text: 'The server ran into a problem.', detail }
  // Anything else is said as it came (such as "Nextcloud Talk is not enabled on this server")
  return { kind: 'other', text: error || 'The server couldn’t be reached.' }
}
