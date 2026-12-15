// A csv file as a table, for the file viewer: quoted fields (with separators, quotes doubled and line
// breaks inside them), the separator found by looking (comma, semicolon as Excel writes it in Europe, or
// tab), and only so many rows kept, with how many there are in all.

export type CsvSeparator = ',' | ';' | '\t'

const SEPARATORS: CsvSeparator[] = [',', ';', '\t']

/** How often each separator appears outside quotes on each of the first lines */
function counts(text: string, lines: number): Record<CsvSeparator, number[]> {
  const out: Record<CsvSeparator, number[]> = { ',': [0], ';': [0], '\t': [0] }
  let quoted = false
  let line = 0
  for (let i = 0; i < text.length && line < lines; i++) {
    const c = text[i]
    if (c === '"') quoted = !quoted
    else if (!quoted && (c === '\n' || c === '\r')) {
      if (c === '\r' && text[i + 1] === '\n') i++
      line++
      for (const s of SEPARATORS) out[s].push(0)
    } else if (!quoted && (c === ',' || c === ';' || c === '\t')) out[c][line]++
  }
  return out
}

/**
 * The separator a file uses: the one on every line the same number of times, the most of them; tab for
 * .tsv files; comma when nothing tells
 */
export function detectSeparator(text: string, name = ''): CsvSeparator {
  if (/\.tsv$/i.test(name)) return '\t'
  const found = counts(text, 20)
  let best: CsvSeparator = ','
  let score = 0
  for (const s of SEPARATORS) {
    // A last line cut short (or empty) doesn't count against it
    const lines = found[s].length > 1 ? found[s].slice(0, -1) : found[s]
    const first = lines[0]
    if (!first) continue
    const steady = lines.filter((n) => n === first).length / lines.length
    const value = first * steady
    if (value > score) {
      score = value
      best = s
    }
  }
  return best
}

export interface CsvTable {
  rows: string[][]
  /** Rows in the file in all */
  total: number
  /** More rows than were kept */
  truncated: boolean
  separator: CsvSeparator
}

/** The rows of a csv file, the first `maxRows` of them kept */
export function parseCsv(
  input: string,
  opts: { maxRows?: number; separator?: CsvSeparator; name?: string } = {}
): CsvTable {
  const text = input.replace(/^\uFEFF/, '')
  const sep = opts.separator ?? detectSeparator(text, opts.name)
  const max = opts.maxRows ?? Infinity
  const rows: string[][] = []
  let total = 0
  let row: string[] = []
  let field = ''
  let quoted = false
  let any = false
  const endRow = (): void => {
    row.push(field)
    if (total < max) rows.push(row)
    total++
    row = []
    field = ''
    any = false
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += c
      continue
    }
    if (c === '"' && field === '') {
      quoted = true
      any = true
    } else if (c === sep) {
      row.push(field)
      field = ''
      any = true
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      endRow()
    } else {
      field += c
      any = true
    }
  }
  // The last line, unless the file ends with a line break
  if (any || field || row.length) endRow()
  return { rows, total, truncated: total > rows.length, separator: sep }
}
