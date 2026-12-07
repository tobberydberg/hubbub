// What is taken out of everything before it reaches the log file. The log is there to find out why Hubbub
// misbehaved, and people send it to others: it must never hold a password, a token, a sign-in header, a
// cookie, a key, or what someone wrote (a message, a mail). Two steps:
//
// - `describe` turns what was logged into text, and already leaves out the fields of an object that hold
//   secrets or written text, by their names;
// - `redact` goes over the text for what still looks like a secret: sign-in headers and tokens, the
//   name and password in an address, everything after an address's "?", key blocks, and the user's own
//   folder name.
//
// `anonymize` goes further for a log that is handed on without server addresses.

const REDACTED = '<redacted>'

/** Names of fields and settings that hold a secret */
const SECRET_NAME =
  'pass(?:word|phrase|wd|code)?|pwd|secret|token|authori[sz]ation|cookie|api[-_ ]?key|credentials?|' +
  'private[-_ ]?key|session[-_ ]?id|signature|ticket|otp'
const SECRET_KEY = new RegExp(SECRET_NAME, 'i')

/** Fields that hold what someone wrote, or a file's content: only their size is logged */
const TEXT_KEY =
  /^(body|html|text|plain|message|messages|subject|content|contents|snippet|preview|raw|source|comment|description|summary|note|notes|data|value|draft|reply|quote|title|payload|ics|vcard)$/i

const MAX_DEPTH = 4
const MAX_ITEMS = 20

function plain(value: unknown, depth: number, seen: Set<object>): unknown {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'string')
      return value.length > 500 ? `${value.slice(0, 500)}… (${value.length})` : value
    if (typeof value === 'bigint' || typeof value === 'symbol') return String(value)
    if (typeof value === 'function') return '<function>'
    return value
  }
  if (value instanceof Error) return errorText(value)
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return `<${value.byteLength} bytes>`
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString()
  if (seen.has(value)) return '<circular>'
  if (depth >= MAX_DEPTH) return Array.isArray(value) ? `<${value.length} items>` : '<object>'
  seen.add(value)
  if (Array.isArray(value)) {
    const out = value.slice(0, MAX_ITEMS).map((v) => plain(v, depth + 1, seen))
    if (value.length > MAX_ITEMS) out.push(`… ${value.length - MAX_ITEMS} more`)
    return out
  }
  const out: Record<string, unknown> = {}
  for (const [key, v] of Object.entries(value as Record<string, unknown>).slice(0, 2 * MAX_ITEMS)) {
    if (SECRET_KEY.test(key)) out[key] = REDACTED
    else if (
      TEXT_KEY.test(key) &&
      v !== null &&
      v !== undefined &&
      typeof v !== 'number' &&
      typeof v !== 'boolean'
    )
      out[key] = typeof v === 'string' ? `<text, ${v.length} characters>` : '<left out>'
    else out[key] = plain(v, depth + 1, seen)
  }
  return out
}

/** An error as text: its kind, what it says, where it happened, and what caused it */
function errorText(err: Error, depth = 0): string {
  const code = (err as { code?: unknown }).code
  const head = `${err.name}: ${err.message}${typeof code === 'string' || typeof code === 'number' ? ` (${code})` : ''}`
  const stack = (err.stack ?? '').split('\n').filter((l) => /^\s+at /.test(l))
  const cause = (err as { cause?: unknown }).cause
  return [
    head,
    ...stack.slice(0, 12),
    ...(cause instanceof Error && depth < 2 ? [`caused by ${errorText(cause, depth + 1)}`] : [])
  ].join('\n')
}

/** What was logged (a console call's arguments) as one text, without the fields that hold secrets or text */
export function describe(parts: unknown[]): string {
  return parts
    .map((p) => {
      if (typeof p === 'string') return p
      if (p instanceof Error) return errorText(p)
      try {
        const text = JSON.stringify(plain(p, 0, new Set()))
        return text === undefined ? String(p) : text
      } catch {
        return '<unprintable>'
      }
    })
    .join(' ')
}

const BLOCK = /-----BEGIN [A-Z0-9 ]+-----[\s\S]*?(?:-----END [A-Z0-9 ]+-----|$)/g
const HEADER = /\b((?:proxy-)?authori[sz]ation|(?:set-)?cookie)\b(["']?\s*[:=]\s*)[^\r\n]*/gi
const SCHEME = /\b(Basic|Bearer|Digest|Negotiate|NTLM)\s+(?=[\w+/.~=-]*[A-Z0-9+/=])[\w+/.~=-]{6,}/g
const URL_LIKE = /\b([a-z][a-z0-9+.-]{1,15}:\/\/)([^\s"'<>`\\]+)/gi
const PAIR = new RegExp(
  `(["']?)\\b([\\w.-]*(?:${SECRET_NAME})[\\w.-]*)\\1(\\s*[:=]\\s*)("(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|[^\\s,;&}\\])]+)`,
  'gi'
)
/** Where in Hubbub's own code something happened: the file is enough, not the folders it's installed in */
const SCRIPT = /file:\/\/\/[^\s"'<>`\\]*\/([\w.-]+\.js:\d+:\d+)/g
const JWT = /\beyJ[\w-]{8,}\.[\w-]{8,}(?:\.[\w-]+)?/g
const HEX = /\b[a-f0-9]{32,}\b/gi
const HOME = /((?:\/Users\/|\/home\/|\b[A-Z]:\\Users\\|\b[A-Z]:\\Documents and Settings\\))[^/\\\s:"'<>]+/g

/** An address without the name and password in it, and without what comes after "?" or "#" */
function cleanUrl(scheme: string, rest: string): string {
  let out = rest
  const hash = out.indexOf('#')
  if (hash >= 0) out = `${out.slice(0, hash)}#${REDACTED}`
  const query = out.indexOf('?')
  if (query >= 0) out = `${out.slice(0, query)}?${REDACTED}`
  const slash = out.search(/[/?#]/)
  const host = slash < 0 ? out : out.slice(0, slash)
  const at = host.lastIndexOf('@')
  if (at >= 0) out = `${REDACTED}@${host.slice(at + 1)}${slash < 0 ? '' : out.slice(slash)}`
  return scheme + out
}

/** Text with everything that looks like a secret taken out */
export function redact(text: string): string {
  return text
    .replace(BLOCK, '<redacted block>')
    .replace(HEADER, `$1$2${REDACTED}`)
    .replace(SCHEME, `$1 ${REDACTED}`)
    .replace(SCRIPT, '$1')
    .replace(URL_LIKE, (_m, scheme: string, rest: string) => cleanUrl(scheme, rest))
    .replace(PAIR, (m: string, quote: string, key: string, sep: string, value: string) =>
      value.startsWith(REDACTED) ? m : `${quote}${key}${quote}${sep}${REDACTED}`
    )
    .replace(JWT, REDACTED)
    .replace(HEX, REDACTED)
    .replace(HOME, '$1<user>')
}

const EMAIL = /[\w.!#$%&'*+/=?^`{|}~-]+@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}/gi
const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g
const IPV6 = /\[[0-9a-f:]{3,}\]|\b(?:[0-9a-f]{1,4}:){4,7}[0-9a-f]{1,4}\b/gi
const HOST = /\b([a-z][a-z0-9+.-]{1,15}:\/\/)(?:<redacted>@)?([^\s/"'<>`\\?#]+)/gi

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * A log to hand on without saying whose it is: no server addresses, mail addresses or IP addresses, and
 * none of the `names` given (other hosts, and the account's names). Each server keeps a number, so the
 * lines about one server can still be told from those about another: the `hosts` given are 1, 2, … in
 * their order, others follow.
 */
export function anonymize(text: string, names: string[] = [], hosts: string[] = []): string {
  const servers = new Map<string, string>()
  let count = 0
  const server = (host: string): string => {
    const key = host.toLowerCase()
    if (!servers.has(key)) servers.set(key, `<server ${++count}>`)
    return servers.get(key)!
  }
  // A server's name alone (without its port) is that server too
  const bare = hosts.map((h) => h.replace(/:\d+$/, ''))
  hosts.forEach((host, i) => servers.set(bare[i].toLowerCase(), server(host)))
  let out = text.replace(HOST, (_m, scheme: string, host: string) => scheme + server(host))
  out = out.replace(EMAIL, '<address>')
  // The longest first, so a name inside another doesn't leave the rest of it
  const known = [
    ...new Set([...hosts, ...bare, ...names].map((n) => n.trim()).filter((n) => n.length >= 3))
  ].sort((a, b) => b.length - a.length)
  for (const name of known) {
    const hostLike = servers.has(name.toLowerCase()) || /^[a-z0-9.-]+\.[a-z]{2,}(:\d+)?$/i.test(name)
    out = out.replace(new RegExp(escapeRe(name), 'gi'), () => (hostLike ? server(name) : '<name>'))
  }
  return out.replace(IPV6, '<address>').replace(IPV4, '<address>')
}
