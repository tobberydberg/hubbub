import { t } from '@renderer/i18n'
import {
  newRuleId,
  type MailRule,
  type RuleAction,
  type RuleCondition,
  type RuleField,
  type RuleOp
} from './sieve-rules'

// Reading a Sieve script (RFC 5228) for the rules Hubbub can show and edit: each `if test { actions }`
// whose test and actions it knows becomes a rule, named by the comment above it (Roundcube's
// "# rule:[Name]", or any short comment). The rest (requires, if/elsif/else, variables, includes,
// anything Hubbub has no words for, and Nextcloud Mail's marked blocks such as its vacation reply) is left
// as written.

type Token =
  | { kind: 'id'; value: string; start: number; end: number }
  | { kind: 'tag'; value: string; start: number; end: number }
  | { kind: 'num'; value: number; start: number; end: number }
  | { kind: 'str'; value: string; start: number; end: number }
  | { kind: 'punct'; value: string; start: number; end: number }
  | { kind: 'comment'; value: string; start: number; end: number }

const UNIT: Record<string, number> = { K: 1024, M: 1024 ** 2, G: 1024 ** 3 }

function tokenize(s: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < s.length) {
    const c = s[i]
    if (/\s/.test(c)) {
      i++
      continue
    }
    const start = i
    if (c === '#') {
      const end = s.indexOf('\n', i)
      const stop = end === -1 ? s.length : end
      tokens.push({ kind: 'comment', value: s.slice(i + 1, stop).replace(/\r$/, ''), start, end: stop })
      i = stop
    } else if (c === '/' && s[i + 1] === '*') {
      const end = s.indexOf('*/', i + 2)
      if (end === -1) throw new Error('Unclosed comment')
      tokens.push({ kind: 'comment', value: s.slice(i + 2, end), start, end: end + 2 })
      i = end + 2
    } else if (c === '"') {
      let value = ''
      i++
      while (i < s.length && s[i] !== '"') {
        if (s[i] === '\\' && i + 1 < s.length) i++
        value += s[i++]
      }
      if (i >= s.length) throw new Error('Unclosed string')
      i++
      tokens.push({ kind: 'str', value, start, end: i })
    } else if (/^text:[ \t]*(#[^\n]*)?\r?\n/.test(s.slice(i, i + 200))) {
      // A multi-line string: lines up to one with a single dot; a line starting with a dot has it doubled
      const first = s.indexOf('\n', i) + 1
      const lines: string[] = []
      let j = first
      for (;;) {
        const end = s.indexOf('\n', j)
        if (end === -1) throw new Error('Unclosed text:')
        const line = s.slice(j, end).replace(/\r$/, '')
        j = end + 1
        if (line === '.') break
        lines.push(line.startsWith('..') ? line.slice(1) : line)
      }
      tokens.push({ kind: 'str', value: lines.join('\n'), start, end: j })
      i = j
    } else if (/\d/.test(c)) {
      const m = /^(\d+)([KMG])?/i.exec(s.slice(i))!
      tokens.push({
        kind: 'num',
        value: Number(m[1]) * (m[2] ? UNIT[m[2].toUpperCase()] : 1),
        start,
        end: i + m[0].length
      })
      i += m[0].length
    } else if (c === ':') {
      const m = /^:([A-Za-z_][A-Za-z0-9_]*)/.exec(s.slice(i))
      if (!m) throw new Error('Bad tag')
      tokens.push({ kind: 'tag', value: m[1].toLowerCase(), start, end: i + m[0].length })
      i += m[0].length
    } else if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i))!
      tokens.push({ kind: 'id', value: m[0].toLowerCase(), start, end: i + m[0].length })
      i += m[0].length
    } else if ('[](){},;'.includes(c)) {
      tokens.push({ kind: 'punct', value: c, start, end: i + 1 })
      i++
    } else throw new Error(`Unexpected ${c}`)
  }
  return tokens
}

type Arg =
  { kind: 'tag'; value: string } | { kind: 'num'; value: number } | { kind: 'strings'; value: string[] }
interface Test {
  name: string
  args: Arg[]
  tests: Test[]
}
interface Command {
  name: string
  args: Arg[]
  tests: Test[]
  block: Command[] | null
  start: number
  end: number
  /** The comments right before it */
  comments: { value: string; start: number }[]
}

class Parser {
  private i = 0
  private pending: { value: string; start: number }[] = []
  constructor(private tokens: Token[]) {}

  private peek(): Token | undefined {
    for (let t = this.tokens[this.i]; t?.kind === 'comment'; t = this.tokens[this.i]) {
      this.i++
      this.pending.push({ value: t.value, start: t.start })
    }
    return this.tokens[this.i]
  }
  private next(): Token {
    const t = this.peek()
    if (!t) throw new Error('Unexpected end')
    this.i++
    return t
  }
  private punct(p: string): boolean {
    const t = this.peek()
    if (t?.kind === 'punct' && t.value === p) {
      this.i++
      return true
    }
    return false
  }

  commands(inBlock: boolean): Command[] {
    const out: Command[] = []
    for (;;) {
      const t = this.peek()
      if (!t) {
        if (inBlock) throw new Error('Unclosed block')
        return out
      }
      if (inBlock && t.kind === 'punct' && t.value === '}') return out
      const comments = this.pending
      this.pending = []
      out.push(this.command(comments))
    }
  }

  private command(comments: { value: string; start: number }[]): Command {
    const id = this.next()
    if (id.kind !== 'id') throw new Error('Expected a command')
    const args = this.args()
    const tests: Test[] = []
    if (this.punct('(')) tests.push(...this.testList())
    else if (this.peek()?.kind === 'id') tests.push(this.test())
    let block: Command[] | null = null
    let end: number
    if (this.punct('{')) {
      block = this.commands(true)
      const close = this.next()
      if (close.kind !== 'punct' || close.value !== '}') throw new Error('Expected }')
      end = close.end
    } else {
      const semi = this.next()
      if (semi.kind !== 'punct' || semi.value !== ';') throw new Error('Expected ;')
      end = semi.end
    }
    // Comments inside belong to it, not to the next command
    this.pending = []
    return { name: id.value, args, tests, block, start: id.start, end, comments }
  }

  private args(): Arg[] {
    const args: Arg[] = []
    for (;;) {
      const t = this.peek()
      if (t?.kind === 'tag') args.push({ kind: 'tag', value: (this.next() as { value: string }).value })
      else if (t?.kind === 'num') args.push({ kind: 'num', value: (this.next() as { value: number }).value })
      else if (t?.kind === 'str')
        args.push({ kind: 'strings', value: [(this.next() as { value: string }).value] })
      else if (t?.kind === 'punct' && t.value === '[') {
        this.next()
        const list: string[] = []
        for (;;) {
          const s = this.next()
          if (s.kind !== 'str') throw new Error('Expected a string')
          list.push(s.value)
          if (this.punct(']')) break
          if (!this.punct(',')) throw new Error('Expected ,')
        }
        args.push({ kind: 'strings', value: list })
      } else return args
    }
  }

  private test(): Test {
    const id = this.next()
    if (id.kind !== 'id') throw new Error('Expected a test')
    const args = this.args()
    const tests: Test[] = []
    if (this.punct('(')) tests.push(...this.testList())
    else if (this.peek()?.kind === 'id') tests.push(this.test())
    return { name: id.value, args, tests }
  }

  private testList(): Test[] {
    const list: Test[] = []
    for (;;) {
      list.push(this.test())
      if (this.punct(')')) return list
      if (!this.punct(',')) throw new Error('Expected ,')
    }
  }
}

const MATCH_OPS: Record<string, RuleOp> = {
  contains: 'contains',
  is: 'is',
  matches: 'matches',
  regex: 'regex'
}
const DEFAULT_COMPARATORS = ['i;ascii-casemap', 'i;octet']

/** A test's match type and its strings (the last two string arguments), or null when Hubbub can't say it */
function matchOf(args: Arg[], allowed: string[]): { op: RuleOp; strings: string[][] } | null {
  let op: RuleOp = 'is'
  const strings: string[][] = []
  for (let k = 0; k < args.length; k++) {
    const a = args[k]
    if (a.kind === 'tag') {
      if (MATCH_OPS[a.value]) op = MATCH_OPS[a.value]
      else if (a.value === 'comparator') {
        const c = args[++k]
        if (c?.kind !== 'strings' || !DEFAULT_COMPARATORS.includes(c.value[0].toLowerCase())) return null
      } else if (!allowed.includes(a.value)) return null
    } else if (a.kind === 'strings') strings.push(a.value)
    else return null
  }
  return { op, strings }
}

function condition(t: Test): RuleCondition | null {
  if (t.name === 'not') {
    const inner = t.tests.length === 1 ? condition(t.tests[0]) : null
    return inner && !inner.not ? { ...inner, not: true } : null
  }
  if (t.name === 'header') {
    const m = matchOf(t.args, [])
    if (!m || m.strings.length !== 2 || m.strings[0].length !== 1) return null
    const name = m.strings[0][0].toLowerCase()
    const field: RuleField = name === 'subject' ? 'subject' : name === 'list-id' ? 'list' : 'header'
    return {
      field,
      ...(field === 'header' ? { header: m.strings[0][0] } : {}),
      op: m.op,
      values: m.strings[1]
    }
  }
  if (t.name === 'address') {
    const m = matchOf(t.args, ['all'])
    if (!m || m.strings.length !== 2) return null
    const parts = m.strings[0].map((h) => h.toLowerCase()).sort()
    const field: RuleField | null =
      parts.join() === 'from'
        ? 'from'
        : parts.join() === 'to'
          ? 'to'
          : parts.join() === 'cc,to'
            ? 'tocc'
            : null
    return field ? { field, op: m.op, values: m.strings[1] } : null
  }
  if (t.name === 'exists') {
    const names = t.args.length === 1 && t.args[0].kind === 'strings' ? t.args[0].value : null
    return names?.length === 1 ? { field: 'header', header: names[0], op: 'exists', values: [] } : null
  }
  if (t.name === 'size') {
    const [dir, n] = t.args
    if (dir?.kind !== 'tag' || n?.kind !== 'num' || !['over', 'under'].includes(dir.value)) return null
    return { field: 'size', op: dir.value as RuleOp, values: [sizeText(n.value)] }
  }
  if (t.name === 'body') {
    const m = matchOf(t.args, ['text'])
    if (!m || m.strings.length !== 1) return null
    return { field: 'body', op: m.op, values: m.strings[0] }
  }
  return null
}

const sizeText = (n: number): string =>
  n % UNIT.G === 0 && n
    ? `${n / UNIT.G}G`
    : n % UNIT.M === 0 && n
      ? `${n / UNIT.M}M`
      : n % UNIT.K === 0 && n
        ? `${n / UNIT.K}K`
        : String(n)

/** The test of an `if` as conditions; null when Hubbub can't say it */
function conditions(t: Test): { match: 'all' | 'any'; conditions: RuleCondition[] } | null {
  if (t.name === 'true') return { match: 'all', conditions: [] }
  if (t.name === 'allof' || t.name === 'anyof') {
    const list = t.tests.map(condition)
    return list.every(Boolean)
      ? { match: t.name === 'anyof' ? 'any' : 'all', conditions: list as RuleCondition[] }
      : null
  }
  const one = condition(t)
  return one ? { match: 'all', conditions: [one] } : null
}

const strOf = (a: Arg | undefined): string | null =>
  a?.kind === 'strings' && a.value.length === 1 ? a.value[0] : null

/** The commands of a block as actions; null when Hubbub can't say them */
function actions(block: Command[]): { actions: RuleAction[]; stop: boolean } | null {
  const out: RuleAction[] = []
  let stop = false
  for (const [k, c] of block.entries()) {
    if (stop || c.tests.length || c.block) return null
    const tags = c.args.filter((a) => a.kind === 'tag').map((a) => a.value)
    const plain = c.args.filter((a) => a.kind !== 'tag')
    switch (c.name) {
      case 'fileinto': {
        const folder = strOf(plain[0])
        if (!folder || plain.length !== 1 || tags.some((t) => t !== 'create' && t !== 'copy')) return null
        if (tags.includes('copy')) {
          if (tags.includes('create')) return null
          out.push({ type: 'copy', folder })
        } else out.push({ type: 'move', folder, create: tags.includes('create') })
        break
      }
      case 'addflag': {
        if (plain.length !== 1 || tags.length || plain[0].kind !== 'strings') return null
        for (const flag of plain[0].value) {
          for (const f of flag.split(/\s+/).filter(Boolean)) {
            const lower = f.toLowerCase()
            out.push(
              lower === '\\seen'
                ? { type: 'read' }
                : lower === '\\flagged'
                  ? { type: 'flag' }
                  : { type: 'tag', tag: f }
            )
          }
        }
        break
      }
      case 'redirect': {
        const to = strOf(plain[0])
        if (!to || plain.length !== 1 || tags.some((t) => t !== 'copy')) return null
        out.push({ type: 'forward', to, keepCopy: tags.includes('copy') })
        break
      }
      case 'vacation': {
        let days = 7
        let subject = ''
        let text: string | null = null
        for (let a = 0; a < c.args.length; a++) {
          const arg = c.args[a]
          if (arg.kind === 'tag') {
            const value = c.args[++a]
            if (arg.value === 'days' && value?.kind === 'num') days = value.value
            else if (arg.value === 'subject' && strOf(value) !== null) subject = strOf(value)!
            else return null
          } else if (strOf(arg) !== null && text === null) text = strOf(arg)
          else return null
        }
        if (text === null) return null
        out.push({ type: 'reply', subject, text, days })
        break
      }
      case 'reject': {
        const text = strOf(plain[0])
        if (text === null || plain.length !== 1 || tags.length) return null
        out.push({ type: 'reject', text })
        break
      }
      case 'discard':
      case 'keep':
        if (c.args.length) return null
        out.push({ type: c.name })
        break
      case 'stop':
        if (c.args.length || k !== block.length - 1) return null
        stop = true
        break
      default:
        return null
    }
  }
  return { actions: out, stop }
}

/** A rule's name from the comments above it: Roundcube's "rule:[Name]", or a short one-line comment */
function nameOf(comments: { value: string }[]): string | null {
  for (const c of [...comments].reverse()) {
    const rc = /^\s*rule:\s*\[(.*)\]\s*$/.exec(c.value)
    if (rc) return rc[1].trim() || null
  }
  const last = comments[comments.length - 1]?.value.trim()
  return last && last.length <= 80 && !last.includes('\n') && !/^#|DON'T EDIT|^HUBBUB-KEEP/i.test(last)
    ? last
    : null
}

export interface ReadRules {
  rules: MailRule[]
  /** The script without them */
  rest: string
}

/** Marked blocks other apps keep (Nextcloud Mail's vacation reply and others): left as they are */
const PROTECTED = /^###.*###\s*$/

/**
 * The rules Hubbub can show in a script, and the script without them. A script it can't read at all is
 * left whole.
 */
export function readRules(script: string): ReadRules {
  // Blocks between marker lines are cut out first, and put back as they were
  const lines = script.split(/\r?\n/)
  const kept: string[] = []
  const holes: string[] = []
  let protectedBlock: string[] | null = null
  for (const line of lines) {
    if (PROTECTED.test(line)) {
      if (protectedBlock) {
        protectedBlock.push(line)
        holes.push(protectedBlock.join('\r\n'))
        kept.push(`# HUBBUB-KEEP-${holes.length - 1}`)
        protectedBlock = null
      } else protectedBlock = [line]
    } else if (protectedBlock) protectedBlock.push(line)
    else kept.push(line)
  }
  if (protectedBlock) kept.push(...protectedBlock)
  const text = kept.join('\n')
  let commands: Command[]
  try {
    commands = new Parser(tokenize(text)).commands(false)
  } catch {
    return { rules: [], rest: script }
  }
  const rules: MailRule[] = []
  const cuts: [number, number][] = []
  for (const [k, c] of commands.entries()) {
    if (c.name !== 'if' || !c.block || c.tests.length !== 1) continue
    // An if with elsif or else stays as it is
    const next = commands[k + 1]
    if (next && (next.name === 'elsif' || next.name === 'else')) continue
    const cond = conditions(c.tests[0])
    const acts = actions(c.block)
    if (!cond || !acts || (!acts.actions.length && !acts.stop)) continue
    const name = nameOf(c.comments)
    rules.push({
      id: newRuleId(),
      name: name ?? t('mail:rules.defaultName', { n: rules.length + 1 }),
      enabled: true,
      match: cond.match,
      conditions: cond.conditions,
      actions: acts.actions,
      stop: acts.stop
    })
    // The rule, with the comment that named it
    const last = c.comments[c.comments.length - 1]
    const named = name && last && !/^\s*HUBBUB-KEEP/.test(last.value) ? last : undefined
    cuts.push([named ? named.start : c.start, c.end])
  }
  let rest = text
  for (const [from, to] of [...cuts].reverse()) rest = rest.slice(0, from) + rest.slice(to)
  rest = rest
    .split('\n')
    .map((l) => l.replace(/\r$/, ''))
    .map((l) => {
      const hole = /^# HUBBUB-KEEP-(\d+)$/.exec(l)
      return hole ? holes[Number(hole[1])] : l
    })
    .join('\r\n')
    .replace(/[ \t]+(\r\n)/g, '$1')
    .replace(/(\r\n){3,}/g, '\r\n\r\n')
    .trim()
  return { rules, rest }
}
