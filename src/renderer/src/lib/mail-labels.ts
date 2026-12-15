// Labels in colour: the colours Hubbub offers, a steady colour for a label that has none, Outlook's
// category colours as ours, the chips a row shows, and one list of labels across mail accounts (a label
// with the same name on several accounts is one label there).

/** The colours to choose from, in the order the picker shows them */
export const LABEL_COLORS = [
  { id: 'red', hex: '#d64545' },
  { id: 'orange', hex: '#d9822b' },
  { id: 'yellow', hex: '#c9a227' },
  { id: 'green', hex: '#2f9e6e' },
  { id: 'blue', hex: '#2d72c4' },
  { id: 'purple', hex: '#7a5cd6' },
  { id: 'pink', hex: '#c0568f' },
  { id: 'grey', hex: '#6b6f78' }
] as const

export type LabelColorId = (typeof LABEL_COLORS)[number]['id']

const hexOf = (id: LabelColorId): string => LABEL_COLORS.find((c) => c.id === id)!.hex

/** The labels mail programs share ($label1…$label5: Important, Work, Personal, To do, Later) */
const KNOWN: Record<string, LabelColorId> = {
  $label1: 'red',
  $label2: 'orange',
  $label3: 'green',
  $label4: 'blue',
  $label5: 'purple'
}

/** A colour as #rrggbb (lower case), from #rgb, #rrggbb or #rrggbbaa; undefined when it isn't one */
export function cleanColor(color: string | null | undefined): string | undefined {
  const c = (color ?? '').trim().toLowerCase()
  if (/^#[0-9a-f]{3}$/.test(c)) return `#${[...c.slice(1)].map((x) => x + x).join('')}`
  if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(c)) return c.slice(0, 7)
  return undefined
}

/** A label's colour when it has none: the usual one for the shared labels, else one picked by its name */
export function defaultLabelColor(keyword: string): string {
  const known = KNOWN[keyword.toLowerCase()]
  if (known) return hexOf(known)
  // FNV-1a over the name as written (case aside), so the same name has the same colour everywhere
  let h = 0x811c9dc5
  for (const ch of keyword.trim().toLowerCase()) {
    h ^= ch.codePointAt(0) ?? 0
    h = Math.imul(h, 0x01000193) >>> 0
  }
  // Grey is left for labels given it
  return LABEL_COLORS[h % (LABEL_COLORS.length - 1)].hex
}

const rgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1, 7), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** Our colour nearest to another (by how far apart they look: "redmean" distance) */
export function nearestLabelColor(color: string): LabelColorId {
  const clean = cleanColor(color)
  if (!clean) return 'grey'
  const [r1, g1, b1] = rgb(clean)
  let best: LabelColorId = 'grey'
  let bestDistance = Infinity
  for (const c of LABEL_COLORS) {
    const [r2, g2, b2] = rgb(c.hex)
    const mean = (r1 + r2) / 2
    const d =
      (2 + mean / 256) * (r1 - r2) ** 2 + 4 * (g1 - g2) ** 2 + (2 + (255 - mean) / 256) * (b1 - b2) ** 2
    if (d < bestDistance) {
      bestDistance = d
      best = c.id
    }
  }
  return best
}

/** Outlook's category colours (preset0…preset24) as Outlook shows them */
export const OUTLOOK_PRESETS: Record<string, string> = {
  preset0: '#e3505c',
  preset1: '#f3923d',
  preset2: '#a5774f',
  preset3: '#f2c94c',
  preset4: '#5fbe7d',
  preset5: '#4bb4b7',
  preset6: '#a0b552',
  preset7: '#5a9be8',
  preset8: '#a17fdc',
  preset9: '#d75b8b',
  preset10: '#8a9ba8',
  preset11: '#4c5d6b',
  preset12: '#a6a6a6',
  preset13: '#5c5c5c',
  preset14: '#2b2b2b',
  preset15: '#9b1c24',
  preset16: '#b65b14',
  preset17: '#6b4a2e',
  preset18: '#a58d1c',
  preset19: '#1e6e3a',
  preset20: '#1b6b6e',
  preset21: '#5d6b23',
  preset22: '#244e8a',
  preset23: '#5a3d8f',
  preset24: '#8a2b56'
}

/** An Outlook category's colour as ours; none for a category without one ("none") */
export function fromOutlookColor(preset: string | null | undefined): string | undefined {
  const hex = OUTLOOK_PRESETS[(preset ?? '').toLowerCase()]
  return hex ? hexOf(nearestLabelColor(hex)) : undefined
}

const TO_OUTLOOK: Record<LabelColorId, string> = {
  red: 'preset0',
  orange: 'preset1',
  yellow: 'preset3',
  green: 'preset4',
  blue: 'preset7',
  purple: 'preset8',
  pink: 'preset9',
  grey: 'preset12'
}

/** Our colour (or any) as the Outlook category colour nearest to it */
export const toOutlookColor = (color: string): string => TO_OUTLOOK[nearestLabelColor(color)]

/** The labels a row shows (at most `max`), and the rest, behind "+N" */
export function labelChips<T>(labels: T[], max = 3): { shown: T[]; more: T[] } {
  if (labels.length <= max) return { shown: labels, more: [] }
  return { shown: labels.slice(0, max), more: labels.slice(max) }
}

/** A label as one mail account has it */
export interface LabelEntry {
  /** The mail account */
  account: string
  /** Its keyword on the server (Nextcloud Mail's tag, Outlook's category name) */
  keyword: string
  /** As shown */
  name: string
  color: string
  /** Messages with it, where that's known */
  count?: number
}

/** One label across mail accounts: those with the same name, whatever their keyword */
export interface LabelRow {
  /** Its name in lower case, which joins them */
  key: string
  name: string
  /** The first account's colour */
  color: string
  entries: LabelEntry[]
  /** Messages with it in all of them, when every account could say */
  count?: number
}

export const labelKey = (name: string): string => name.trim().toLocaleLowerCase()

/** The labels of all accounts as one list, by name, accounts in the order given */
export function labelRows(entries: LabelEntry[]): LabelRow[] {
  const rows = new Map<string, LabelRow>()
  for (const e of entries) {
    const key = labelKey(e.name)
    if (!key) continue
    const row = rows.get(key)
    if (!row) rows.set(key, { key, name: e.name.trim(), color: e.color, entries: [e] })
    else if (!row.entries.some((x) => x.account === e.account && x.keyword === e.keyword)) row.entries.push(e)
  }
  return [...rows.values()]
    .map((row) => {
      const counted = row.entries.every((e) => typeof e.count === 'number')
      return counted ? { ...row, count: row.entries.reduce((n, e) => n + (e.count ?? 0), 0) } : row
    })
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

/** Splits work into runs of at most `size` (re-labelling many messages in turns) */
export function batches<T>(list: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += Math.max(1, size)) out.push(list.slice(i, i + Math.max(1, size)))
  return out
}

/** Whether a label search (`label:Project Y` or `label:Project_Y`) finds a label's keyword */
export function labelMatches(keyword: string, wanted: string): boolean {
  const norm = (s: string): string =>
    s
      .trim()
      .toLowerCase()
      .replace(/[\s_]+/g, '_')
  return norm(keyword) === norm(wanted)
}
