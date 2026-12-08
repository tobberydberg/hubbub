// How sending a message failed, which decides what happens to it next: nothing was handed to the server
// (it can wait and be tried again by itself), the server refused it (the user has to do something), or
// the connection was lost just as the whole message had been handed over (it may have gone out: sending
// it again by itself could deliver it twice). Nothing here touches the network.
import en from '../renderer/src/locales/en/main.json'
import sv from '../renderer/src/locales/sv/main.json'

export type SendFailure = 'not-sent' | 'maybe-sent' | 'refused'

/**
 * Said to the user (in the window's language, see i18n.ts), and known again by these words in either
 * language, here and in the window (errors cross to it as text only)
 */
export const MAYBE_SENT = en.polish2.mail.maybeSent
const MAYBE_SENT_SAID = [en.polish2.mail.maybeSent, sv.polish2.mail.maybeSent]

export class SendError extends Error {
  constructor(
    message: string,
    readonly failure: SendFailure
  ) {
    super(message)
  }
}

interface SmtpError {
  code?: string
  responseCode?: number
  message?: string
}

const CONNECTION =
  /^(ECONNECTION|ETIMEDOUT|ESOCKET|EDNS|ENOTFOUND|ECONNREFUSED|ECONNRESET|EPIPE|EHOSTUNREACH|ENETUNREACH|ENETDOWN|EAI_AGAIN|CONNECT_TIMEOUT|ETIMEOUT)$/
const CERTIFICATE = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS|ETLS/

/**
 * What a failed SMTP delivery means. `handedOver`: the whole message had been given to the connection,
 * so only the server's answer was missing.
 */
export function smtpFailure(err: unknown, handedOver: boolean): SendFailure {
  const e = (err ?? {}) as SmtpError
  const code = e.code ?? ''
  // The server answered: it has the last word
  if (typeof e.responseCode === 'number' && e.responseCode >= 400) {
    // "Try again later" (421, 450, 451, 452, 454): the message wasn't taken
    return e.responseCode < 500 ? 'not-sent' : 'refused'
  }
  if (CERTIFICATE.test(code)) return 'refused'
  if (code === 'EAUTH' || code === 'EENVELOPE' || code === 'EMESSAGE') return 'refused'
  if (CONNECTION.test(code) || /timeout|timed out|closed|socket|greeting/i.test(e.message ?? ''))
    return handedOver ? 'maybe-sent' : 'not-sent'
  return handedOver ? 'maybe-sent' : 'refused'
}

/** Words for a server that couldn't be reached, as the errors of the other parts of sending come (see describeImapError) */
const UNREACHABLE =
  /The server (for sending )?(wasn’t found|refused the connection|didn’t answer|stopped answering)|Servern (för utgående e-post )?(hittades inte|vägrade anslutningen|svarade inte|slutade svara)|\b(ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|ENETDOWN|ENOTFOUND|EAI_AGAIN|EPIPE)\b|Connection not available|Unexpected close|Connection closed unexpectedly|Socket closed|fetch failed|net::ERR_(INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|CONNECTION_|TIMED_OUT|NETWORK_|ADDRESS_UNREACHABLE)|HTTP (502|503|504)\b/

/** What any failure while sending means (putting the message together, or handing it over) */
export function sendFailure(err: unknown): SendFailure {
  if (err instanceof SendError) return err.failure
  const message = err instanceof Error ? err.message : String(err)
  if (MAYBE_SENT_SAID.some((said) => message.includes(said))) return 'maybe-sent'
  return UNREACHABLE.test(message) ? 'not-sent' : 'refused'
}

/** Minutes until the next try, after this many failed ones */
const WAITS = [1, 2, 5, 10, 15]

/** When a message that couldn't be handed over is tried again: soon at first, then every quarter of an hour */
export const retryDelay = (attempts: number): number =>
  WAITS[Math.min(Math.max(attempts, 1), WAITS.length) - 1] * 60_000
