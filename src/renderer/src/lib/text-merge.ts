// Two versions of a text changed from the same one (a note two people wrote in at once), merged line by
// line: changes to different lines both stay, and lines added at the same place are both kept, theirs
// first. The same line changed in two ways can't be merged.

/** Lines base[start, end) replaced by `lines` (an addition when start equals end) */
interface Hunk {
  start: number
  end: number
  lines: string[]
}

/** Above this many line pairs, a change is taken as one block instead of being compared line by line */
const MAX_CELLS = 4_000_000

/** What changed from `base` to `other`, in order */
function changes(base: string[], other: string[]): Hunk[] {
  let pre = 0
  while (pre < base.length && pre < other.length && base[pre] === other[pre]) pre++
  let suf = 0
  while (
    suf < base.length - pre &&
    suf < other.length - pre &&
    base[base.length - 1 - suf] === other[other.length - 1 - suf]
  )
    suf++
  const a = base.slice(pre, base.length - suf)
  const b = other.slice(pre, other.length - suf)
  if (!a.length && !b.length) return []
  if (!a.length || !b.length || a.length * b.length > MAX_CELLS)
    return [{ start: pre, end: pre + a.length, lines: b }]
  // The longest common lines, from the end
  const lcs = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
  const out: Hunk[] = []
  let current: Hunk | null = null
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      if (current) out.push(current)
      current = null
      i++
      j++
    } else if (j < b.length && (i >= a.length || lcs[i][j + 1] >= lcs[i + 1][j])) {
      current ??= { start: pre + i, end: pre + i, lines: [] }
      current.lines.push(b[j++])
    } else {
      current ??= { start: pre + i, end: pre + i, lines: [] }
      current.end = pre + ++i
    }
  }
  if (current) out.push(current)
  return out
}

const same = (x: Hunk, y: Hunk): boolean =>
  x.start === y.start && x.end === y.end && x.lines.join('\n') === y.lines.join('\n')

/** Whether two changes touch the same lines (additions at the edge of a change don't) */
function clash(x: Hunk, y: Hunk): boolean {
  if (x.start === x.end && y.start === y.end) return false
  if (x.start === x.end) return y.start < x.start && x.start < y.end
  if (y.start === y.end) return x.start < y.start && y.start < x.end
  return x.start < y.end && y.start < x.end
}

/**
 * `mine` and `theirs`, both changed from `base`, as one text; null when the same lines were changed in
 * different ways
 */
export function mergeText(base: string, mine: string, theirs: string): string | null {
  if (mine === theirs || theirs === base) return mine
  if (mine === base) return theirs
  const lines = base.split('\n')
  const ours = changes(lines, mine.split('\n'))
  const other = changes(lines, theirs.split('\n'))
  const all: (Hunk & { theirs: boolean })[] = other.map((h) => ({ ...h, theirs: true }))
  for (const h of ours) {
    if (other.some((o) => same(o, h))) continue
    if (other.some((o) => clash(o, h))) return null
    all.push({ ...h, theirs: false })
  }
  // In order; at one place, additions before a change, and theirs before mine
  all.sort(
    (x, y) =>
      x.start - y.start ||
      Number(x.end !== x.start) - Number(y.end !== y.start) ||
      Number(y.theirs) - Number(x.theirs)
  )
  const out: string[] = []
  let at = 0
  for (const h of all) {
    out.push(...lines.slice(at, h.start), ...h.lines)
    at = Math.max(at, h.end)
  }
  out.push(...lines.slice(at))
  return out.join('\n')
}
