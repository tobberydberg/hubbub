import type { MailAddress, MailIdentity, OutgoingMail, SecurityRequest } from '@shared/mail'
import { baseSubject } from './mail-threads'
import { dateLocale, LANGUAGES } from '@renderer/lib/locale'
import { t } from '@renderer/i18n'

// Writing mail: addresses as typed, who a reply goes to and from which of your addresses, subjects,
// quoting, and the reminder for an attachment the text mentions but that isn't there.

const EMAIL = /[^\s<>,;"()]+@[^\s<>,;"()]+\.[^\s<>,;"()]+/

/** Whether text is an email address */
export const isEmail = (s: string): boolean => new RegExp(`^${EMAIL.source}$`).test(s.trim())

/** Addresses as typed or pasted: "Anna <anna@example.com>, bo@example.com; "Lee, Ann" <ann@x.se>" */
export function parseAddresses(input: string): MailAddress[] {
  const out: MailAddress[] = []
  // Split at commas and semicolons outside quotes and <>
  const parts: string[] = []
  let current = ''
  let quoted = false
  let angled = false
  for (const c of input) {
    if (c === '"') quoted = !quoted
    else if (c === '<') angled = true
    else if (c === '>') angled = false
    if ((c === ',' || c === ';' || c === '\n') && !quoted && !angled) {
      parts.push(current)
      current = ''
    } else current += c
  }
  parts.push(current)
  for (const part of parts) {
    const p = part.trim()
    if (!p) continue
    const angle = /^(.*?)<\s*([^>]+?)\s*>\s*$/.exec(p)
    if (angle && isEmail(angle[2])) {
      const name = angle[1]
        .trim()
        .replace(/^"(.*)"$/, '$1')
        .trim()
      out.push({ email: angle[2], ...(name ? { name } : {}) })
      continue
    }
    const found = EMAIL.exec(p)
    if (found) {
      const name = p.replace(found[0], '').replace(/[<>"]/g, '').trim()
      out.push({ email: found[0], ...(name ? { name } : {}) })
    }
  }
  return out
}

/** An address as a mail program writes it */
export function formatAddress(a: MailAddress): string {
  if (!a.name || a.name === a.email) return a.email
  return /[",;<>@()]/.test(a.name) ? `"${a.name.replace(/"/g, '')}" <${a.email}>` : `${a.name} <${a.email}>`
}

/** Who someone is, shortly: their name, or their address */
export const shortName = (a: MailAddress | undefined): string => (a ? a.name || a.email : '')

const lower = (s: string): string => s.trim().toLowerCase()

const without = (list: MailAddress[], mine: Set<string>, also: MailAddress[] = []): MailAddress[] => {
  const seen = new Set([...mine, ...also.map((a) => lower(a.email))])
  const out: MailAddress[] = []
  for (const a of list) {
    const k = lower(a.email)
    if (seen.has(k)) continue
    seen.add(k)
    out.push(a)
  }
  return out
}

export interface Answered {
  from: MailAddress[]
  to: MailAddress[]
  cc: MailAddress[]
  replyTo: MailAddress[]
}

/**
 * Who a reply goes to. To your own sent mail, it goes to its recipients again; to a mailing list
 * (`list`), to the list's address.
 */
export function replyRecipients(
  msg: Answered,
  mode: 'reply' | 'all' | 'list',
  myAddresses: string[],
  listAddress?: string
): { to: MailAddress[]; cc: MailAddress[] } {
  if (mode === 'list' && listAddress) return { to: [{ email: listAddress }], cc: [] }
  const mine = new Set(myAddresses.map(lower))
  const fromMe = msg.from.some((a) => mine.has(lower(a.email)))
  const sender = fromMe ? msg.to : msg.replyTo.length ? msg.replyTo : msg.from
  if (mode === 'reply') {
    const to = fromMe ? sender : without(sender, new Set())
    return { to: to.length ? to : msg.from, cc: [] }
  }
  const to = without(fromMe ? msg.to : [...sender, ...msg.to], fromMe ? new Set() : mine)
  const cc = without(msg.cc, mine, to)
  return { to: to.length ? to : msg.from, cc }
}

/** Which of your addresses answers a message: one it was sent to, else the default (the first) */
export function identityFor(
  identities: MailIdentity[],
  msg: { to: MailAddress[]; cc: MailAddress[]; from: MailAddress[] },
  deliveredTo: string[] = []
): MailIdentity | undefined {
  const addresses = [...msg.to, ...msg.cc, ...msg.from].map((a) => lower(a.email))
  const delivered = deliveredTo.map((d) => lower(d.replace(/^.*<|>.*$/g, '')))
  return (
    identities.find((i) => addresses.includes(lower(i.email))) ??
    identities.find((i) => delivered.includes(lower(i.email))) ??
    identities[0]
  )
}

export const replySubject = (subject: string): string =>
  /^\s*re\s*:/i.test(subject) ? subject.trim() : `Re: ${baseSubject(subject) || subject.trim()}`

export const forwardSubject = (subject: string): string =>
  /^\s*fwd?\s*:/i.test(subject) ? subject.trim() : `Fwd: ${subject.trim()}`

/** The References of a reply: the message's own, and the message itself */
export const replyReferences = (references: string[] | undefined, messageId: string | undefined): string[] =>
  [...(references ?? []), ...(messageId ? [messageId] : [])].slice(-20)

export const escapeHtml = (s: string): string =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string
  )

/** Plain text as HTML paragraphs */
export const textToHtml = (text: string): string =>
  text
    .split(/\r?\n/)
    .map((line) => escapeHtml(line) || '<br>')
    .map((line) => `<div>${line}</div>`)
    .join('')

/** "On 3 March 2026 at 10:00, Anna wrote:", in the language Hubbub speaks (as mail programs do) */
export function quoteHeader(from: MailAddress | undefined, date: number): string {
  const when = new Date(date).toLocaleString(dateLocale(), { dateStyle: 'long', timeStyle: 'short' })
  return t('mail:quote.header', { when, name: shortName(from) || t('mail:quote.someone') })
}

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A quote header (quoteHeader) in any of Hubbub's languages, as a pattern for one line (RegExp source) */
export function quoteHeaderSource(): string {
  const any = '\u0001'
  return LANGUAGES.map(({ id }) =>
    escapeRegExp(t('mail:quote.header', { lng: id, when: any, name: any })).replaceAll(any, '.*')
  ).join('|')
}

/** The words of a forwarded message's first line, in each of Hubbub's languages */
const forwardedWords = (): string[] =>
  LANGUAGES.map(({ id }) => t('mail:quote.forwarded', { lng: id }).replace(/-/g, '').trim())

/** A message quoted in plain text */
export const quoteText = (text: string, header: string): string =>
  `\n\n${header}\n${text
    .replace(/\s+$/, '')
    .split(/\r?\n/)
    .map((l) => (l ? `> ${l}` : '>'))
    .join('\n')}`

/** The block above a forwarded message */
export function forwardHeader(msg: {
  from: MailAddress[]
  to: MailAddress[]
  cc: MailAddress[]
  date: number
  subject: string
}): string[] {
  return [
    t('mail:quote.forwarded'),
    t('mail:quote.from', { value: msg.from.map(formatAddress).join(', ') }),
    t('mail:quote.date', {
      value: new Date(msg.date).toLocaleString(dateLocale(), { dateStyle: 'full', timeStyle: 'short' })
    }),
    t('mail:quote.subject', { value: msg.subject }),
    t('mail:quote.to', { value: msg.to.map(formatAddress).join(', ') }),
    ...(msg.cc.length ? [t('mail:quote.cc', { value: msg.cc.map(formatAddress).join(', ') })] : [])
  ]
}

const ATTACHMENT_WORDS = [
  'attach',
  'attached',
  'attachment',
  'attachments',
  'enclosed',
  'bifogad',
  'bifogat',
  'bifogade',
  'bifogar',
  'bilaga',
  'bilagan',
  'bilagor',
  'vedlagt',
  'vedhæftet',
  'vedhæftede',
  'anhang',
  'angehängt',
  'beigefügt',
  'pièce jointe',
  'pièces jointes',
  'ci-joint',
  'adjunto',
  'adjunta',
  'adjuntos',
  'allegato',
  'allegata',
  'allegati',
  'bijlage',
  'liite',
  'liitteenä'
]

/**
 * Whether the text you wrote mentions an attachment: what you wrote, not the quoted message (lines
 * starting with ">", or after "wrote:" and a forwarded message's header) or your signature
 */
export function mentionsAttachment(text: string): boolean {
  const mine: string[] = []
  const forwarded = new RegExp(`^-{5,}\\s*(${forwardedWords().map(escapeRegExp).join('|')})`, 'i')
  const header = new RegExp(`^(${quoteHeaderSource()})\\s*$`, 'i')
  for (const line of text.split(/\r?\n/)) {
    if (/^-- ?$/.test(line) || forwarded.test(line) || /\bwrote:\s*$/i.test(line) || header.test(line)) break
    if (/^\s*>/.test(line)) continue
    mine.push(line)
  }
  const written = mine.join('\n').toLowerCase()
  return ATTACHMENT_WORDS.some((w) => new RegExp(`(^|[^\\p{L}])${w}([^\\p{L}]|$)`, 'u').test(written))
}

/** The address of a mailing list's List-Post header ("<mailto:list@example.org>"); none for "NO" */
export function listPostAddress(header: string | undefined): string | undefined {
  const m = header ? /<mailto:([^>?]+)/i.exec(header) : null
  return m ? decodeURIComponent(m[1]) : undefined
}

/**
 * What a message taken back from Scheduled (to write on) keeps besides its text and recipients: what it
 * answers (so the answer stays in its conversation), how it's signed and encrypted, and whether it asks
 * for a read receipt. The security choice counts as made by hand: the defaults don't change it again.
 */
export function takenBackExtras(mail: OutgoingMail): {
  inReplyTo?: string
  references?: string[]
  security?: SecurityRequest
  securityAuto?: false
  receipt?: true
} {
  const references = mail.references?.length ? mail.references : mail.inReplyTo ? [mail.inReplyTo] : []
  const sec = mail.security
  return {
    ...(mail.inReplyTo ? { inReplyTo: mail.inReplyTo } : {}),
    ...(references.length ? { references } : {}),
    ...(sec && (sec.sign || sec.encrypt) ? { security: { ...sec }, securityAuto: false as const } : {}),
    ...(mail.receipt ? { receipt: true as const } : {})
  }
}
