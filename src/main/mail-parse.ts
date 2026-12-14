import { randomUUID } from 'node:crypto'
import { session, type Session } from 'electron'
import { convert } from 'html-to-text'
import { simpleParser, type AddressObject, type Attachment } from 'mailparser'
import sanitizeHtml from 'sanitize-html'
import type { MailAddress, MailAttachment, MailBody, MailHeaders } from '@shared/mail'
import { blockedUrl } from './mail-hosts'
import { mt } from './i18n'

// Reading a message: the message as it came from the mail server (or Nextcloud Mail) is taken apart
// here, its HTML made safe (no scripts, forms or frames, and nothing loaded from the internet unless
// asked for), and its attachments kept for a while so the window can save, open or forward them.

interface Kept {
  attachments: Map<string, { name: string; type: string; content: Buffer }>
}

/** The last messages read, with their attachments */
const kept = new Map<string, Kept>()
const KEEP = 30

/** Keeps attachments (read elsewhere) for the window to save or open; their key */
export const keepAttachments = (attachments: Kept['attachments']): string => keep({ attachments })

function keep(entry: Kept): string {
  const key = randomUUID()
  kept.set(key, entry)
  while (kept.size > KEEP) kept.delete(kept.keys().next().value as string)
  return key
}

/** An attachment of a message read lately */
export function keptAttachment(key: string, id: string): { name: string; type: string; content: Buffer } {
  const a = kept.get(key)?.attachments.get(id)
  if (!a) throw new Error(mt('polish2.mail.attachmentGone'))
  return a
}

const addresses = (a: AddressObject | AddressObject[] | undefined): MailAddress[] =>
  (Array.isArray(a) ? a : a ? [a] : [])
    .flatMap((x) => x.value)
    .flatMap((v) => (v.group ? v.group : [v]))
    .filter((v) => !!v.address)
    .map((v) => ({ email: v.address as string, ...(v.name ? { name: v.name } : {}) }))

/** A header's value: after the name, lines joined */
const headerValue = (line: string): string =>
  line
    .slice(line.indexOf(':') + 1)
    .replace(/\r?\n[ \t]+/g, ' ')
    .trim()

function headersOf(lines: readonly { key: string; line: string }[]): MailHeaders {
  const all = (key: string): string[] => lines.filter((l) => l.key === key).map((l) => headerValue(l.line))
  const one = (key: string): string | undefined => all(key)[0]
  return {
    listUnsubscribe: one('list-unsubscribe'),
    listUnsubscribePost: one('list-unsubscribe-post'),
    listPost: one('list-post'),
    listId: one('list-id'),
    dispositionNotificationTo: one('disposition-notification-to'),
    authenticationResults: all('authentication-results'),
    returnPath: one('return-path'),
    sender: one('sender')
      ?.match(/[^\s<>,"]+@[^\s<>,"]+/)?.[0]
      .toLowerCase(),
    deliveredTo: [...all('delivered-to'), ...all('x-original-to')]
  }
}

const isCalendar = (a: Attachment): boolean =>
  ['text/calendar', 'application/ics'].includes(a.contentType.toLowerCase()) ||
  /\.ics$/i.test(a.filename ?? '')

/** A calendar part as the reader gets it: its method (from the part's type, or the file) and its text */
function calendarPart(a: Attachment): MailBody['calendar'][number] {
  const ics = a.content.toString('utf8')
  const method = (
    /method=([\w-]+)/i.exec(String(a.headers.get('content-type') ?? ''))?.[1] ??
    /^METHOD:(\w+)/im.exec(ics)?.[1] ??
    ''
  ).toUpperCase()
  return { method, ics }
}

const isMessage = (a: Attachment): boolean => a.contentType.toLowerCase() === 'message/rfc822'

/** How deep forwarded messages are looked into for calendar parts */
const NESTED_DEPTH = 3

/**
 * The calendar parts of a message attached to this one (a forwarded mail with invitations), and of the
 * messages attached to that, a few deep
 */
async function nestedCalendars(raw: Buffer, depth = 1): Promise<MailBody['calendar']> {
  if (depth > NESTED_DEPTH) return []
  try {
    const parsed = await simpleParser(raw, { skipHtmlToText: true, skipTextToHtml: true })
    const out: MailBody['calendar'] = []
    for (const a of parsed.attachments) {
      if (isCalendar(a)) out.push(calendarPart(a))
      else if (isMessage(a)) out.push(...(await nestedCalendars(a.content, depth + 1)))
    }
    return out
  } catch {
    return []
  }
}

// HTML in a message: kept as it looks, without anything that runs or loads

const TAGS = [
  ...sanitizeHtml.defaults.allowedTags,
  'img',
  'style',
  'font',
  'center',
  'big',
  'small',
  'u',
  's',
  'strike',
  'del',
  'ins',
  'mark',
  'picture',
  'figure',
  'figcaption',
  'colgroup',
  'col'
]

/** Outlook's: the quoted message comes after the box with one of these ids */
const QUOTE_IDS = new Set(['divRplyFwdMsg', 'appendonsend', 'mail-editor-reference-message-container'])

/** A blockquote's type and a div's id only when they mark a quote */
function quoteMarks(attribs: sanitizeHtml.Attributes): sanitizeHtml.Attributes {
  const { type, id, ...rest } = attribs
  return {
    ...rest,
    ...(type?.toLowerCase() === 'cite' ? { type: 'cite' } : {}),
    ...(id && QUOTE_IDS.has(id) ? { id } : {})
  }
}

const ATTRIBUTES: sanitizeHtml.IOptions['allowedAttributes'] = {
  '*': [
    'style',
    'class',
    'align',
    'valign',
    'width',
    'height',
    'bgcolor',
    'color',
    'border',
    'cellpadding',
    'cellspacing',
    'dir',
    'lang',
    'title',
    'colspan',
    'rowspan',
    'face',
    'size',
    'role'
  ],
  a: ['href', 'name', 'target', 'rel'],
  // What marks the quoted earlier messages in a reply, for Mail to fold away (lib/mail-quoted.ts):
  // Apple Mail's and Thunderbird's quote, and the boxes Outlook puts the quoted message after
  // (only those values: see quoteMarks)
  blockquote: ['type'],
  div: ['id'],
  img: ['src', 'alt', 'width', 'height', 'border', 'data-hubbub-remote'],
  ol: ['start', 'type'],
  li: ['value']
}

const REMOTE_URL = /url\(\s*(?:["']|&quot;|&#39;)?\s*(?:https?:)?\/\//gi

/** CSS without anything loaded from the internet; counts what was left out */
function cleanCss(css: string, count: { n: number }): string {
  return css
    .replace(/@import[^;]*;?/gi, () => {
      count.n++
      return ''
    })
    .replace(REMOTE_URL, () => {
      count.n++
      return 'url(about:blank#'
    })
}

const MAX_REMOTE = 60

/**
 * Most designed mail keeps its styles in <head>, which is dropped with everything else in it: its <style>
 * elements move to the start of the body first, to be cleaned like the body's own.
 */
export function headStylesInBody(html: string): string {
  const head = /<head\b[^>]*>([\s\S]*?)<\/head\s*>/i.exec(html)
  if (!head) return html
  const styles = head[1].match(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi)
  if (!styles) return html
  const rest = html.slice(0, head.index) + html.slice(head.index + head[0].length)
  const body = /<body\b[^>]*>/i.exec(rest)
  const at = body ? body.index + body[0].length : 0
  return rest.slice(0, at) + styles.join('') + rest.slice(at)
}

/**
 * Makes a message's HTML safe to show. Pictures from the internet are left out (counted), or with
 * `remote` fetched here and put in as data, so the window never loads anything itself.
 */
export async function safeHtml(html: string, remote: boolean): Promise<{ html: string; remote: number }> {
  const count = { n: 0 }
  const images: string[] = []
  const styled = (attribs: sanitizeHtml.Attributes): sanitizeHtml.Attributes =>
    attribs.style ? { ...attribs, style: cleanCss(attribs.style, count) } : attribs
  // The cleaner leaves a <style>'s text alone (textFilter never sees it), so it's cleaned here
  const styles = headStylesInBody(html).replace(
    /(<style\b[^>]*>)([\s\S]*?)(<\/style\s*>)/gi,
    (_, open: string, css: string, close: string) => open + cleanCss(css, count) + close
  )
  const clean = sanitizeHtml(styles, {
    allowedTags: TAGS,
    allowedAttributes: ATTRIBUTES,
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: { img: ['data', 'http', 'https'] },
    allowedSchemesAppliedToAttributes: ['href', 'src'],
    allowProtocolRelative: false,
    allowVulnerableTags: true,
    nonTextTags: ['script', 'textarea', 'option', 'noscript', 'title', 'head'],
    transformTags: {
      a: (tagName, attribs) => ({
        tagName,
        attribs: { ...attribs, target: '_blank', rel: 'noopener noreferrer' }
      }),
      img: (tagName, attribs) => {
        const src = attribs.src ?? ''
        if (/^(https?:)?\/\//i.test(src)) {
          const { src: _, ...rest } = attribs
          if (images.length < MAX_REMOTE) images.push(src.startsWith('//') ? `https:${src}` : src)
          count.n++
          return { tagName, attribs: { ...rest, 'data-hubbub-remote': String(images.length - 1) } }
        }
        if (!/^data:image\//i.test(src)) {
          const { src: _, ...rest } = attribs
          return { tagName, attribs: rest }
        }
        return { tagName, attribs }
      },
      '*': (tagName, attribs) => ({ tagName, attribs: styled(attribs) }),
      blockquote: (tagName, attribs) => ({ tagName, attribs: styled(quoteMarks(attribs)) }),
      div: (tagName, attribs) => ({ tagName, attribs: styled(quoteMarks(attribs)) })
    }
  })
  if (!remote || !images.length) return { html: clean, remote: count.n }
  const data = await fetchImages(images)
  return {
    html: clean.replace(/data-hubbub-remote="(\d+)"/g, (whole, n: string) =>
      data[Number(n)] ? `src="${data[Number(n)]}"` : whole
    ),
    remote: 0
  }
}

const IMAGE_MAX = 5 * 1024 * 1024
const IMAGES_MAX = 25 * 1024 * 1024

let imageSes: Session | null = null

/**
 * Where a message's pictures are fetched: a session of its own, which never asks this computer or a
 * private network for anything. A sender chooses these addresses, so each one is checked (its name
 * looked up, with the session's own resolver) before it's asked, and again wherever it redirects to.
 */
function imageSession(): { ses: Session; blocked: (url: string) => Promise<string | null> } {
  const ses = imageSes ?? session.fromPartition('hubbub-mail-images')
  const resolve = (host: string): Promise<string[]> =>
    ses.resolveHost(host).then((r) => r.endpoints.map((e) => e.address))
  const blocked = (url: string): Promise<string | null> => blockedUrl(url, resolve)
  if (!imageSes) {
    imageSes = ses
    // Every request of this session, also the ones a redirect leads to
    ses.webRequest.onBeforeRequest((details, callback) => {
      blocked(details.url).then(
        (why) => callback({ cancel: !!why }),
        () => callback({ cancel: true })
      )
    })
  }
  return { ses, blocked }
}

/** Pictures from the internet as data: URLs (null for one that couldn't be had), a few at a time */
async function fetchImages(urls: string[]): Promise<(string | null)[]> {
  const out: (string | null)[] = urls.map(() => null)
  const { ses, blocked } = imageSession()
  let total = 0
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < urls.length) {
      const i = next++
      try {
        if (await blocked(urls[i])) continue
        const res = await ses.fetch(urls[i], {
          signal: AbortSignal.timeout(15_000),
          credentials: 'omit',
          referrerPolicy: 'no-referrer'
        } as RequestInit)
        const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
        if (!res.ok || !type.startsWith('image/')) continue
        const body = Buffer.from(await res.arrayBuffer())
        if (body.length > IMAGE_MAX || total + body.length > IMAGES_MAX) continue
        total += body.length
        out[i] = `data:${type};base64,${body.toString('base64')}`
      } catch {
        // Left out
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, urls.length) }, worker))
  return out
}

/** A message as it came, taken apart for reading */
export async function parseMessage(raw: Buffer | string, opts: { remote: boolean }): Promise<MailBody> {
  const parsed = await simpleParser(raw, { skipTextLinks: false })
  const attachments: MailAttachment[] = []
  const store = new Map<string, { name: string; type: string; content: Buffer }>()
  const calendar: MailBody['calendar'] = []
  parsed.attachments.forEach((a, i) => {
    const id = String(i)
    const type = a.contentType || 'application/octet-stream'
    const name =
      a.filename ||
      (type === 'message/rfc822' ? 'message.eml' : isCalendar(a) ? 'invite.ics' : `attachment-${i + 1}`)
    store.set(id, { name, type, content: a.content })
    if (isCalendar(a)) calendar.push(calendarPart(a))
    attachments.push({ id, name, type, size: a.size ?? a.content.length, inline: !!a.related })
  })
  // Every calendar part, also those in forwarded messages (after the message's own)
  for (const a of parsed.attachments) if (isMessage(a)) calendar.push(...(await nestedCalendars(a.content)))
  const plain = !parsed.html
  const source = parsed.html || parsed.textAsHtml || ''
  const safe = await safeHtml(source, opts.remote)
  const text =
    parsed.text ||
    (parsed.html
      ? convert(parsed.html, { wordwrap: false, selectors: [{ selector: 'img', format: 'skip' }] })
      : '')
  return {
    key: keep({ attachments: store }),
    html: safe.html,
    text,
    plain,
    attachments,
    replyTo: addresses(parsed.replyTo),
    bcc: addresses(parsed.bcc),
    headers: headersOf(parsed.headerLines),
    remoteContent: safe.remote,
    calendar
  }
}
