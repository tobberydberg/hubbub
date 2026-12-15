import { unzipSync } from 'fflate'

// An Excel workbook (.xlsx) read for the file viewer, values only: each sheet as rows of text, read from
// the zip's XML (the workbook's sheets, the shared strings, and the cells). Numbers in a date format are
// shown as dates; formulas show what they last came to; styles, charts and pictures are left out.

export interface Sheet {
  name: string
  rows: string[][]
  /** Rows with something in them, in all */
  total: number
  /** More rows (or columns) than were kept */
  truncated: boolean
}

const decode = (s: string): string =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&amp;/g, '&')

const attr = (tag: string, name: string): string | undefined => {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag)
  return m ? decode(m[1]) : undefined
}

/** The text of an element's <t> parts (a shared string, or a cell's own string), joined */
const texts = (xml: string): string =>
  [...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => decode(m[1])).join('')

/** "B12" → column 1 (from 0) */
export function columnOf(ref: string): number {
  const letters = /^[A-Z]+/i.exec(ref)?.[0].toUpperCase() ?? ''
  let n = 0
  for (const c of letters) n = n * 26 + (c.charCodeAt(0) - 64)
  return n - 1
}

/** Built-in number formats that are dates or times */
const DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47])

/** Which cell styles (by index) show a number as a date */
function dateStyles(styles: string | undefined): Set<number> {
  const out = new Set<number>()
  if (!styles) return out
  const custom = new Map<number, string>()
  for (const m of styles.matchAll(/<(?:\w+:)?numFmt\s[^>]*>/g))
    custom.set(Number(attr(m[0], 'numFmtId')), attr(m[0], 'formatCode') ?? '')
  const xfs = /<(?:\w+:)?cellXfs[^>]*>([\s\S]*?)<\/(?:\w+:)?cellXfs>/.exec(styles)?.[1] ?? ''
  let i = 0
  for (const m of xfs.matchAll(/<(?:\w+:)?xf\s[^>]*?\/?>/g)) {
    const id = Number(attr(m[0], 'numFmtId') ?? 0)
    // A custom format is a date when it has day, month or year letters outside quotes and brackets
    const code = (custom.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]/g, '')
    if (DATE_FORMATS.has(id) || /[dy]|m{3,}/i.test(code)) out.add(i)
    i++
  }
  return out
}

/** A spreadsheet's date number (days since 1899-12-30) as YYYY-MM-DD, with the time when it has one */
export function serialDate(serial: number): string {
  const ms = Math.round((serial - 25569) * 86400_000)
  const iso = new Date(ms).toISOString()
  return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso.slice(0, 16).replace('T', ' ')
}

const MAX_COLUMNS = 200

function readSheet(
  xml: string,
  strings: string[],
  dates: Set<number>,
  maxRows: number
): { rows: string[][]; total: number; truncated: boolean } {
  const rows: string[][] = []
  let total = 0
  let truncated = false
  for (const r of xml.matchAll(/<(?:\w+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
    const body = r[2] ?? ''
    const cells: string[] = []
    let next = 0
    for (const c of body.matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const head = c[1]
      const inner = c[2] ?? ''
      const ref = attr(head, 'r')
      const col = ref ? columnOf(ref) : next
      next = col + 1
      if (col >= MAX_COLUMNS) {
        truncated = true
        continue
      }
      const type = attr(head, 't')
      const v = /<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/.exec(inner)?.[1]
      let value = ''
      if (type === 's') value = strings[Number(v)] ?? ''
      else if (type === 'inlineStr') value = texts(inner)
      else if (type === 'b') value = v === '1' ? 'TRUE' : v === '0' ? 'FALSE' : ''
      else if (v !== undefined) {
        value = decode(v)
        const style = Number(attr(head, 's') ?? -1)
        const n = Number(value)
        if (type !== 'str' && type !== 'e' && dates.has(style) && Number.isFinite(n)) value = serialDate(n)
      }
      while (cells.length < col) cells.push('')
      cells[col] = value
    }
    if (!cells.some((x) => x !== '')) continue
    total++
    if (rows.length < maxRows) {
      // Rows given by number keep their place (empty rows between them stay empty)
      const at = Number(attr(r[1], 'r'))
      while (Number.isFinite(at) && at > 0 && rows.length < at - 1 && rows.length < maxRows) rows.push([])
      if (rows.length < maxRows) rows.push(cells)
    } else truncated = true
  }
  return { rows, total, truncated }
}

/** Where a relationship points, from the folder of the part it belongs to */
function resolveTarget(target: string): string {
  if (target.startsWith('/')) return target.slice(1)
  const parts = `xl/${target}`.split('/')
  const out: string[] = []
  for (const p of parts) {
    if (p === '..') out.pop()
    else if (p !== '.') out.push(p)
  }
  return out.join('/')
}

/** A workbook's sheets, `maxRows` rows of each at most; throws when it isn't a workbook */
export function readXlsx(data: Uint8Array, maxRows = 2000): Sheet[] {
  const files = unzipSync(data, {
    filter: (f) =>
      f.originalSize < 200 * 1024 * 1024 &&
      (f.name === 'xl/workbook.xml' ||
        f.name === 'xl/_rels/workbook.xml.rels' ||
        f.name === 'xl/sharedStrings.xml' ||
        f.name === 'xl/styles.xml' ||
        /^xl\/worksheets\/[^/]+\.xml$/.test(f.name))
  })
  const text = (name: string): string | undefined =>
    files[name] ? new TextDecoder().decode(files[name]) : undefined
  const workbook = text('xl/workbook.xml')
  if (!workbook) throw new Error('Not a workbook')
  const rels = new Map<string, string>()
  for (const m of (text('xl/_rels/workbook.xml.rels') ?? '').matchAll(/<(?:\w+:)?Relationship\s[^>]*>/g)) {
    const id = attr(m[0], 'Id')
    const target = attr(m[0], 'Target')
    if (id && target) rels.set(id, resolveTarget(target))
  }
  const shared = text('xl/sharedStrings.xml') ?? ''
  const strings = [...shared.matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => texts(m[1]))
  const dates = dateStyles(text('xl/styles.xml'))
  const sheets: Sheet[] = []
  for (const m of workbook.matchAll(/<(?:\w+:)?sheet\s[^>]*>/g)) {
    const name = attr(m[0], 'name') ?? `Sheet${sheets.length + 1}`
    const rid = attr(m[0], 'r:id') ?? /\s[\w]+:id="([^"]*)"/.exec(m[0])?.[1]
    const path = (rid && rels.get(rid)) || `xl/worksheets/sheet${sheets.length + 1}.xml`
    const xml = text(path)
    if (xml === undefined) continue
    sheets.push({ name, ...readSheet(xml, strings, dates, maxRows) })
  }
  return sheets
}
