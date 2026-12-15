// Formatting a message as it's written (components/mail/FormatBar.tsx), and the HTML that's sent.
//
// The composer edits with the browser's own commands, which write <font> for a font, size or colour and
// leave headings, code and lines to the page's style sheet. A mail app has no style sheet of ours, so what's
// sent is made to carry everything inline: <font> becomes a <span> with a style, headings, code, quotes and
// lines get their look in a style attribute, our own class names go, and the text you wrote is wrapped in
// your default font and size (the quoted message keeps its own). Only fonts every computer has, so it looks
// the same in Outlook, Gmail and Apple Mail.

/** Fonts every mail app can show: three kinds, then five by name. Outlook takes only the first of a list */
export const FONTS = [
  { id: 'sans', stack: 'Arial, Helvetica, sans-serif' },
  { id: 'serif', stack: "'Times New Roman', Times, serif" },
  { id: 'mono', stack: "'Courier New', Courier, monospace" },
  { id: 'arial', name: 'Arial', stack: 'Arial, sans-serif' },
  { id: 'georgia', name: 'Georgia', stack: 'Georgia, serif' },
  { id: 'verdana', name: 'Verdana', stack: 'Verdana, Geneva, sans-serif' },
  { id: 'times', name: 'Times New Roman', stack: "'Times New Roman', serif" },
  { id: 'courier', name: 'Courier New', stack: "'Courier New', monospace" }
] as const

export type FontId = (typeof FONTS)[number]['id']

export const DEFAULT_FONT: FontId = 'sans'
export const DEFAULT_SIZE = 14

/**
 * The sizes to choose from, in pixels. The browser's size command knows seven sizes (1–7): the editor shows
 * size n as SIZES[n - 1] (see app.css) and what's sent says so in pixels.
 */
export const SIZES = [10, 12, 14, 16, 18, 24, 32] as const

/** The colours for text and highlight (as in the sketch); "Automatic" is none */
export const SWATCHES = [
  '#000000',
  '#5f6368',
  '#9aa0a6',
  '#ffffff',
  '#d64545',
  '#d9822b',
  '#c9a227',
  '#2f9e6e',
  '#2d72c4',
  '#7a5cd6',
  '#c0568f',
  '#8b5a2b'
] as const

/** The paragraph styles, as the browser's block command names them */
export const BLOCKS = ['div', 'h1', 'h2', 'h3', 'pre'] as const
export type Block = (typeof BLOCKS)[number]

/** A colour that means "Automatic": put on with the command, then taken off again (see clearColour) */
export const NO_COLOUR = '#010203'

export const fontStack = (id: string | undefined): string =>
  (FONTS.find((f) => f.id === id) ?? FONTS[0]).stack

const plainFamily = (family: string): string =>
  family
    .replace(/["']/g, '')
    .replace(/\s*,\s*/g, ',')
    .trim()

/** Which of the fonts a font-family is (the browser reports it as it's written, quotes and all) */
export function fontIdOf(family: string): FontId | null {
  const plain = plainFamily(family).toLowerCase()
  if (!plain) return null
  const exact = FONTS.find((f) => plainFamily(f.stack).toLowerCase() === plain)
  if (exact) return exact.id
  const first = plain.split(',')[0]
  return FONTS.find((f) => 'name' in f && f.name.toLowerCase() === first)?.id ?? null
}

/** The size command's 1–7 for a size in pixels (the nearest) */
export function legacySize(px: number): string {
  let best = 0
  for (let i = 1; i < SIZES.length; i++) if (Math.abs(SIZES[i] - px) < Math.abs(SIZES[best] - px)) best = i
  return String(best + 1)
}

/** Pixels for the size command's 1–7 (what <font size> says) */
export const pxOfLegacy = (size: string): number | null => {
  const n = size.trim()
  return /^[1-7]$/.test(n) ? SIZES[Number(n) - 1] : null
}

/** The paragraph style the browser reports for where the cursor is */
export function blockOf(value: string): Block {
  const v = value.toLowerCase().replace(/[<>]/g, '')
  return (BLOCKS as readonly string[]).includes(v) ? (v as Block) : 'div'
}

// Tables

export const TABLE_BORDER = '#c8ccd2'
const TABLE_STYLE = `border-collapse:collapse;border:1px solid ${TABLE_BORDER};margin:8px 0`
const CELL_STYLE = `border:1px solid ${TABLE_BORDER};padding:4px 8px;min-width:48px;vertical-align:top`

const cellHtml = (): string => `<td style="${CELL_STYLE}"><br></td>`

/** A table to put in: every border on the table and its cells (Outlook draws only those) */
export function tableHtml(rows: number, cols: number): string {
  const r = Math.max(1, Math.min(20, Math.floor(rows)))
  const c = Math.max(1, Math.min(10, Math.floor(cols)))
  const row = `<tr>${cellHtml().repeat(c)}</tr>`
  return `<table style="${TABLE_STYLE}" cellpadding="0" cellspacing="0"><tbody>${row.repeat(r)}</tbody></table><div><br></div>`
}

export type TableEdit =
  'rowAbove' | 'rowBelow' | 'colLeft' | 'colRight' | 'deleteRow' | 'deleteCol' | 'deleteTable'

/** A new cell like `like` (its style), empty */
function newCell(like: HTMLTableCellElement): HTMLTableCellElement {
  const cell = like.ownerDocument.createElement(like.tagName.toLowerCase() as 'td')
  const style = like.getAttribute('style')
  cell.setAttribute('style', style ?? CELL_STYLE)
  cell.appendChild(like.ownerDocument.createElement('br'))
  return cell
}

/**
 * Changes the table `cell` is in: a row or column added next to it, its row or column taken away, or the
 * whole table. Returns the cell to put the cursor in after (none when the table is gone).
 */
export function editTable(cell: HTMLTableCellElement, edit: TableEdit): HTMLTableCellElement | null {
  const table = cell.closest('table')
  const row = cell.parentElement as HTMLTableRowElement | null
  if (!table || !row) return null
  const rows = [...table.rows]
  const col = cell.cellIndex
  const dropTable = (): null => {
    table.remove()
    return null
  }
  switch (edit) {
    case 'rowAbove':
    case 'rowBelow': {
      const next = row.ownerDocument.createElement('tr')
      for (const c of [...row.cells]) next.appendChild(newCell(c))
      row.parentElement?.insertBefore(next, edit === 'rowAbove' ? row : row.nextSibling)
      return next.cells[Math.min(col, next.cells.length - 1)] ?? null
    }
    case 'colLeft':
    case 'colRight': {
      let mine: HTMLTableCellElement | null = null
      for (const r of rows) {
        const at = r.cells[Math.min(col, r.cells.length - 1)]
        if (!at) continue
        const added = newCell(at)
        r.insertBefore(added, edit === 'colLeft' ? at : at.nextSibling)
        if (r === row) mine = added
      }
      return mine
    }
    case 'deleteRow': {
      const i = rows.indexOf(row)
      row.remove()
      const left = [...table.rows]
      if (!left.length) return dropTable()
      const to = left[Math.min(i, left.length - 1)]
      return to.cells[Math.min(col, to.cells.length - 1)] ?? null
    }
    case 'deleteCol': {
      for (const r of rows) r.cells[Math.min(col, r.cells.length - 1)]?.remove()
      for (const r of [...table.rows]) if (!r.cells.length) r.remove()
      if (!table.rows.length) return dropTable()
      return row.isConnected ? (row.cells[Math.min(col, row.cells.length - 1)] ?? null) : null
    }
    case 'deleteTable':
      return dropTable()
  }
}

// What's sent

/** The look of what the browser leaves to the style sheet; a style already on the element wins */
const BLOCK_STYLES: Record<string, string> = {
  h1: 'font-size:24px;font-weight:bold;line-height:1.25;margin:16px 0 8px',
  h2: 'font-size:20px;font-weight:bold;line-height:1.25;margin:14px 0 6px',
  h3: 'font-size:17px;font-weight:bold;line-height:1.3;margin:12px 0 4px',
  pre: "font-family:'Courier New', Courier, monospace;font-size:13px;line-height:1.45;white-space:pre-wrap;background-color:#f4f5f7;color:#1f2329;padding:8px 10px;margin:8px 0;border-radius:4px",
  hr: `border:0;border-top:1px solid ${TABLE_BORDER};height:0;margin:12px 0`,
  blockquote: `margin:0 0 0 8px;padding-left:10px;border-left:3px solid ${TABLE_BORDER}`
}

/** A style attribute's declarations as [property, value] (good enough for what the editor writes) */
function parseStyle(style: string): [string, string][] {
  return style
    .split(';')
    .map((d) => {
      const at = d.indexOf(':')
      return at > 0
        ? ([d.slice(0, at).trim().toLowerCase(), d.slice(at + 1).trim()] as [string, string])
        : null
    })
    .filter((d): d is [string, string] => !!d && !!d[0] && !!d[1])
}

const writeStyle = (list: [string, string][]): string => list.map(([p, v]) => `${p}:${v}`).join(';')

/**
 * Adds declarations to an element's style; those it has already stay as they are, and so does a side of
 * a border, margin or padding it sets as a whole (or the other way round)
 */
export function addStyle(el: Element, style: string): void {
  const own = parseStyle(el.getAttribute('style') ?? '')
  const has = (p: string): boolean =>
    own.some(([q]) => q === p || q === p.split('-')[0] || q.startsWith(`${p}-`))
  const added = parseStyle(style).filter(([p]) => !has(p))
  if (added.length) el.setAttribute('style', writeStyle([...added, ...own]))
}

/** Each <font> as a <span> with the same in its style */
export function fontsToSpans(root: Element): void {
  for (const font of [...root.querySelectorAll('font')]) {
    const span = font.ownerDocument.createElement('span')
    const style: string[] = []
    const face = font.getAttribute('face')
    const color = font.getAttribute('color')
    const px = pxOfLegacy(font.getAttribute('size') ?? '')
    if (face) style.push(`font-family:${face}`)
    if (color && color.toLowerCase() !== NO_COLOUR) style.push(`color:${color}`)
    if (px) style.push(`font-size:${px}px`)
    const own = font.getAttribute('style')
    if (own) style.push(own)
    if (style.length) span.setAttribute('style', style.join(';'))
    while (font.firstChild) span.appendChild(font.firstChild)
    font.replaceWith(span)
  }
}

/** A colour or highlight of "Automatic" (put on as NO_COLOUR) taken off again; spans left empty go */
export function clearColour(root: Element): void {
  const marker = /^(#010203|rgb\(\s*1,\s*2,\s*3\s*\))$/i
  for (const font of [...root.querySelectorAll('font[color]')])
    if (marker.test(font.getAttribute('color') ?? '')) font.removeAttribute('color')
  for (const el of [...root.querySelectorAll('[style]')]) {
    const own = parseStyle(el.getAttribute('style') ?? '')
    const kept = own.filter(
      ([p, v]) => !((p === 'color' || p === 'background-color') && (marker.test(v) || v === 'transparent'))
    )
    if (kept.length === own.length) continue
    if (kept.length) el.setAttribute('style', writeStyle(kept))
    else el.removeAttribute('style')
  }
  // A <span> or <font> that does nothing now
  for (const el of [...root.querySelectorAll('span, font')])
    if (!el.attributes.length) el.replaceWith(...el.childNodes)
}

/** Where the quoted message starts, at the top level of what's written (null: no quote) */
function quoteStart(body: Element): Element | null {
  for (const child of [...body.children])
    if (
      child.matches('.hubbub-quote, blockquote[type="cite"]') ||
      child.querySelector('.hubbub-quote, blockquote[type="cite"]')
    )
      return child
  return null
}

export interface MailHtmlOptions {
  /** The default font and size of what you wrote (not the quoted message) */
  font?: string
  size?: number
  /** For a draft: Hubbub's own class names stay, to find the signature and the quote when it's opened again */
  keepMarks?: boolean
}

/** The composer's HTML as it's sent: every look inline, no class names, the default font around your text */
export function mailHtml(html: string, o: MailHtmlOptions = {}): string {
  // Without a page to read it in (tests of what's saved and sent, not the app): as it is
  if (typeof DOMParser === 'undefined') return html
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${html}</body>`, 'text/html')
  const body = doc.body
  // Found while Hubbub's class names are there
  const quote = quoteStart(body)
  clearColour(body)
  fontsToSpans(body)
  for (const [tag, style] of Object.entries(BLOCK_STYLES))
    for (const el of body.querySelectorAll(tag)) addStyle(el, style)
  for (const el of [...body.querySelectorAll('[class]')]) {
    if (!o.keepMarks) el.removeAttribute('class')
    else {
      const kept = (el.getAttribute('class') ?? '').split(/\s+/).filter((c) => c.startsWith('hubbub-'))
      if (kept.length) el.setAttribute('class', kept.join(' '))
      else el.removeAttribute('class')
    }
  }
  if (o.font || o.size) wrapWritten(body, quote, o)
  return body.innerHTML
}

/** Your text (before the quoted message) in a box with the default font and size, once */
function wrapWritten(body: HTMLElement, quote: Element | null, o: MailHtmlOptions): void {
  const written: ChildNode[] = []
  for (const node of [...body.childNodes]) {
    if (node === quote) break
    written.push(node)
  }
  const meaningful = written.filter((n) => n.nodeType !== 3 || n.textContent?.trim())
  // Wrapped already (a draft opened again)
  if (!meaningful.length) return
  const only = meaningful.length === 1 ? meaningful[0] : null
  if (only?.nodeName === 'DIV' && /font-family/i.test((only as Element).getAttribute('style') ?? '')) return
  const box = body.ownerDocument.createElement('div')
  box.setAttribute(
    'style',
    [o.font ? `font-family:${fontStack(o.font)}` : '', o.size ? `font-size:${o.size}px` : '']
      .filter(Boolean)
      .join(';')
  )
  body.insertBefore(box, written[0])
  for (const n of written) box.appendChild(n)
}

// The toolbar in a narrow composer

/**
 * Which tools go under "⋯" when they don't all fit: those that come last in `rank` order (the most used
 * first). `more` is the width of the ⋯ button.
 */
export function overflowing(
  tools: { key: string; width: number; rank: number }[],
  available: number,
  more: number
): Set<string> {
  const total = tools.reduce((n, t) => n + t.width, 0)
  if (total <= available) return new Set()
  const hidden = new Set<string>()
  let used = more
  for (const t of [...tools].sort((a, b) => a.rank - b.rank)) {
    if (hidden.size || used + t.width > available) hidden.add(t.key)
    else used += t.width
  }
  return hidden
}
