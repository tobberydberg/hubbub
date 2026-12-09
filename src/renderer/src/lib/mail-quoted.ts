// The earlier messages quoted at the end of a reply, found in its (already sanitized) HTML and marked, so
// the reader can fold them away behind "Show quoted text". Found as mail programs write them: Gmail's
// gmail_quote, Apple Mail's and Thunderbird's <blockquote type="cite">, Outlook's box before the quoted
// message (divRplyFwdMsg, appendonsend) or its "From: … Sent: …" block, "-----Original Message-----", and
// in plain text the lines starting with ">" after an "On …, … wrote:" line. Only a quote at the end is
// folded (one with your answers between its parts stays), never a forwarded message, and never the whole
// message: when nothing would be left to read, nothing is folded.

/** The class marking what's folded away */
export const QUOTED = 'hubbub-quoted'

/** A subject that says the message is forwarded: what follows is what was sent on, not a quote */
const FORWARD_SUBJECT = /^\s*(fwd?|fw|vb|vs|wg|tr|rv|enc|doorst)\s*:/i

/** The line above a quote, in the languages mail programs write it in */
const ATTRIBUTION =
  /\b(wrote|writes|skrev|schrieb|a écrit|escribió|ha scritto|schreef|kirjoitti|napisał|написал|escreveu)\b[^:]{0,120}:\s*$/i

/** A forwarded message's line, which isn't a quote to fold */
const FORWARDED =
  /forwarded message|begin forwarded message|vidarebefordrat meddelande|weitergeleitete nachricht/i

/** Outlook's line before the quoted message, as it's sent in plain text */
const ORIGINAL =
  /^\s*-{3,}\s*(original message|ursprungligt meddelande|ursprüngliche nachricht|message d'origine|mensaje original|messaggio originale|oorspronkelijk bericht)\s*-{3,}/i

/** Outlook's block above a quoted message: From, then Sent (or Date), To or Subject, in a few languages */
const FROM = /^\s*(from|från|von|de|van|da|fra|lähettäjä)\s*:/i
const SENT = /(^|\s)(sent|skickat|gesendet|envoyé|enviado|verzonden|inviato|sendt|lähetetty|date|datum)\s*:/i
const TO =
  /(^|\s)(to|till|an|à|para|aan|a|til|vastaanottaja|subject|ämne|betreff|objet|asunto|onderwerp|oggetto|emne|aihe)\s*:/i

const BLOCK = /^(P|DIV|BLOCKQUOTE|PRE|LI|UL|OL|TABLE|TBODY|TR|TD|H[1-6]|CENTER|SECTION|ARTICLE|HR)$/

const isElement = (n: Node | null): n is Element => n?.nodeType === 1
/** The start of a node's text: a line break where it breaks, other spaces made one */
function textOf(n: Node, max = 800): string {
  let out = ''
  const walk = (x: Node): void => {
    for (const c of x.childNodes) {
      if (out.length > max) return
      if (c.nodeType === 3) out += (c.textContent ?? '').replace(/\s+/g, ' ')
      else if (isElement(c)) {
        const breaks = c.tagName === 'BR' || BLOCK.test(c.tagName)
        if (breaks) out += '\n'
        walk(c)
        if (breaks) out += '\n'
      }
    }
  }
  walk(n)
  return out.replace(/ *\n\s*/g, '\n').trim()
}

/** Text and pictures a reader sees in a node, leaving out style sheets and what's marked */
function readable(n: Node): boolean {
  if (isElement(n)) {
    if (n.classList.contains(QUOTED) || /^(STYLE|SCRIPT|TEMPLATE)$/.test(n.tagName)) return false
    if (n.tagName === 'IMG') return true
    return [...n.childNodes].some(readable)
  }
  return n.nodeType === 3 && !!n.textContent?.trim()
}

/** Marks a node folded: an element by its class, text in a <span> of its own */
function mark(n: Node): void {
  if (isElement(n)) n.classList.add(QUOTED)
  else if (n.nodeType === 3 && n.textContent?.trim()) {
    const span = n.ownerDocument!.createElement('span')
    span.className = QUOTED
    n.parentNode!.replaceChild(span, n)
    span.appendChild(n)
  }
}

/** Everything after a node to the end of the message (not in it), in order */
function following(start: Node, body: HTMLElement): Node[] {
  const out: Node[] = []
  for (let n: Node | null = start; n && n !== body; n = n.parentNode)
    for (let s = n.nextSibling; s; s = s.nextSibling) out.push(s)
  return out
}

/** The element before a node, skipping empty lines and space */
function previousElement(n: Node): Element | null {
  for (let p = n.previousSibling; p; p = p.previousSibling) {
    if (isElement(p) && (p.tagName === 'BR' || (p.tagName !== 'HR' && !readable(p)))) continue
    if (p.nodeType === 3 && !p.textContent?.trim()) continue
    return isElement(p) ? p : null
  }
  return null
}

interface Candidate {
  start: Element
  /** Outlook's kind: everything after it is the quoted message */
  separator: boolean
  /** Lines above it that belong to it (who wrote it, Outlook's rule) */
  above: Element[]
}

/** Where quoted messages could start in HTML, in the order they come */
function htmlCandidates(body: HTMLElement): Candidate[] {
  const out: Candidate[] = []
  for (const el of body.querySelectorAll('*')) {
    const tag = el.tagName
    const quoteBox =
      el.classList.contains('gmail_quote') ||
      el.classList.contains('yahoo_quoted') ||
      // Nextcloud Mail's: who wrote it, and the quote
      (tag === 'DIV' &&
        el.classList.contains('quote') &&
        (!!el.querySelector('blockquote') || (el.textContent ?? '').includes('> ')))
    if (quoteBox) {
      if (!FORWARDED.test(textOf(el, 200))) out.push({ start: el, separator: false, above: [] })
    } else if (tag === 'BLOCKQUOTE') {
      const prev = previousElement(el)
      const attribution =
        prev && (prev.classList.contains('moz-cite-prefix') || ATTRIBUTION.test(textOf(prev))) ? prev : null
      if (prev && FORWARDED.test(textOf(prev))) continue
      if (el.getAttribute('type') === 'cite' || attribution) {
        if (FORWARDED.test(textOf(el, 120))) continue
        out.push({ start: el, separator: false, above: attribution ? [attribution] : [] })
      }
    } else if (
      tag === 'DIV' &&
      ['divRplyFwdMsg', 'mail-editor-reference-message-container'].includes(el.id)
    ) {
      const prev = previousElement(el)
      out.push({ start: el, separator: true, above: prev?.tagName === 'HR' ? [prev] : [] })
    } else if (tag === 'DIV' && el.id === 'appendonsend') {
      out.push({ start: el, separator: true, above: [] })
    } else if (/^(DIV|P)$/.test(tag)) {
      const text = textOf(el)
      if (ORIGINAL.test(text) || (FROM.test(text) && SENT.test(text.slice(0, 400)) && TO.test(text)))
        out.push({ start: el, separator: true, above: [] })
    }
  }
  return out
}

/** A line of a plain text message as shown: its nodes (with the <br> that ends it) and its text */
interface Line {
  nodes: Node[]
  text: string
}

function linesOf(body: HTMLElement): Line[] {
  const lines: Line[] = []
  let cur: Node[] = []
  const end = (): void => {
    if (cur.length) lines.push({ nodes: cur, text: cur.map((n) => n.textContent ?? '').join('') })
    cur = []
  }
  const walk = (parent: Node): void => {
    for (const n of [...parent.childNodes]) {
      if (isElement(n) && n.tagName === 'BR') {
        cur.push(n)
        end()
      } else if (isElement(n) && BLOCK.test(n.tagName)) {
        end()
        walk(n)
        end()
      } else cur.push(n)
    }
  }
  walk(body)
  end()
  return lines
}

const blank = (l: Line): boolean => !l.text.trim()
const quoteLine = (l: Line): boolean => /^\s*>/.test(l.text)

/** Where the trailing quote starts among the lines of a plain text message, or -1 */
function plainStart(lines: Line[]): number {
  // Outlook's "-----Original Message-----", or its From/Sent lines: from there on
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i].text
    if (ORIGINAL.test(text)) return i
    if (FROM.test(text)) {
      const next = lines
        .slice(i, i + 6)
        .map((l) => l.text)
        .join('\n')
      if (SENT.test(next) && TO.test(next)) return i
    }
  }
  // Lines starting with ">" to the end, and the line saying who wrote them
  let i = lines.length - 1
  while (i >= 0 && blank(lines[i])) i--
  if (i < 0 || !quoteLine(lines[i])) return -1
  while (i > 0 && (quoteLine(lines[i - 1]) || blank(lines[i - 1]))) i--
  while (i < lines.length && blank(lines[i])) i++
  let above = i - 1
  while (above >= 0 && blank(lines[above])) above--
  if (above >= 0 && ATTRIBUTION.test(lines[above].text.trim())) {
    if (FORWARDED.test(lines[above].text)) return -1
    return above
  }
  return i
}

/** Marks the elements whose content is all marked, so their own margins go too */
function markEmptied(body: HTMLElement): void {
  const blocks = [...body.querySelectorAll('p, div, blockquote, pre')].reverse()
  for (const el of blocks) {
    if (el.classList.contains(QUOTED) || !el.childNodes.length) continue
    const all = [...el.childNodes].every(
      (c) => (isElement(c) && c.classList.contains(QUOTED)) || (c.nodeType === 3 && !c.textContent?.trim())
    )
    if (all) el.classList.add(QUOTED)
  }
}

/**
 * A message's HTML with the earlier messages quoted at its end marked (class QUOTED), to fold away;
 * `found` when there are any. `plain` for a plain text message shown as HTML.
 */
export function markQuoted(
  html: string,
  { plain, subject = '' }: { plain: boolean; subject?: string }
): { html: string; found: boolean } {
  const none = { html, found: false }
  if (!html || FORWARD_SUBJECT.test(subject)) return none
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const body = doc.body
  const result = (): { html: string; found: boolean } => {
    markEmptied(body)
    // Never all of it: with nothing left to read, nothing is folded
    if (!readable(body)) return none
    return { html: doc.head.innerHTML + body.innerHTML, found: true }
  }
  if (plain) {
    const lines = linesOf(body)
    const start = plainStart(lines)
    if (start < 0) return none
    if (!lines.slice(0, start).some((l) => !blank(l))) return none
    for (const line of lines.slice(start)) line.nodes.forEach(mark)
    return result()
  }
  for (const c of htmlCandidates(body)) {
    const after = following(c.start, body)
    // A quote with your answers after it isn't folded: only one at the end
    if (!c.separator && after.some(readable)) continue
    const before = [...c.above]
    if (![c.start, ...before].every((el) => body.contains(el))) continue
    for (const el of [...before, c.start, ...after]) mark(el)
    if (!readable(body)) {
      // That was all of it: undone, and nothing folded
      return none
    }
    return result()
  }
  return none
}
