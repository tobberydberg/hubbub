import { t } from '@renderer/i18n'
import { escapeString, parseScript, stringList, type MailFilter } from './sieve'

// Hubbub's mail rules: a Sieve builder richer than Nextcloud Mail's filters. The rules are kept in their
// own marked block of the active Sieve script, as JSON (to edit them again) and as the Sieve made from
// them; the rest of the script (rules written by hand, Nextcloud Mail's filters, a vacation reply) is
// kept as it is, and runs first. Extensions are required as the rules need them.

const MARKER = '### Hubbub mail rules ### Made in Hubbub: changes here are overwritten ###'
const DATA = '# HUBBUB-RULES: '
const NL = '\r\n'

export type RuleField = 'from' | 'to' | 'tocc' | 'subject' | 'list' | 'header' | 'body' | 'size' | 'date'
export type RuleOp = 'contains' | 'is' | 'matches' | 'regex' | 'exists' | 'over' | 'under'

export interface RuleCondition {
  field: RuleField
  /** For 'header': its name, such as X-Spam-Flag */
  header?: string
  op: RuleOp
  /** True when the condition should NOT match */
  not?: boolean
  /** Any of these (for size: one, such as 5M) */
  values: string[]
}

export type RuleAction =
  | { type: 'move'; folder: string; create?: boolean }
  | { type: 'copy'; folder: string }
  | { type: 'read' }
  | { type: 'flag' }
  | { type: 'tag'; tag: string }
  | { type: 'forward'; to: string; keepCopy: boolean }
  | { type: 'reply'; subject: string; text: string; days: number }
  | { type: 'reject'; text: string }
  | { type: 'discard' }
  | { type: 'keep' }

export interface MailRule {
  id: string
  name: string
  enabled: boolean
  match: 'all' | 'any'
  conditions: RuleCondition[]
  actions: RuleAction[]
  /** Later rules don't run for mail this one matched */
  stop: boolean
}

export interface RulesScript {
  rules: MailRule[]
  /** Everything else in the script, kept as it is */
  rest: string
  /** Nextcloud Mail's filters in the rest, which can be taken over */
  mailFilters: MailFilter[]
}

export function parseRules(script: string): RulesScript {
  const rules: MailRule[] = []
  const rest: string[] = []
  let inside = false
  for (const line of script.split(/\r?\n/)) {
    if (line.startsWith(MARKER)) {
      inside = !inside
      continue
    }
    if (!inside) rest.push(line)
    else if (line.startsWith(DATA)) {
      const data = JSON.parse(line.slice(DATA.length)) as unknown
      if (Array.isArray(data)) rules.push(...(data as MailRule[]))
    }
  }
  // The blank line put between the blocks and the rest
  while (rest.length && !rest[rest.length - 1].trim()) rest.pop()
  while (rest.length && !rest[0].trim()) rest.shift()
  const text = rest.join(NL)
  let mailFilters: MailFilter[] = []
  try {
    mailFilters = parseScript(text).filters
  } catch {
    // Not readable: left as it is
  }
  return { rules, rest: text, mailFilters }
}

const FIELD_HEADER: Partial<Record<RuleField, string>> = { subject: 'subject', list: 'list-id' }

/** One condition as a Sieve test, with the extensions it needs */
function test(c: RuleCondition, need: Set<string>): string {
  const values = stringList(c.values)
  const op = `:${c.op}`
  if (c.op === 'regex') need.add('regex')
  let t: string
  switch (c.field) {
    case 'from':
    case 'to':
      t = `address :all ${op} "${c.field}" ${values}`
      break
    case 'tocc':
      t = `address :all ${op} ["to", "cc"] ${values}`
      break
    case 'subject':
    case 'list':
      t = `header ${op} "${FIELD_HEADER[c.field]}" ${values}`
      break
    case 'header':
      t =
        c.op === 'exists'
          ? `exists "${escapeString(c.header ?? '')}"`
          : `header ${op} "${escapeString(c.header ?? '')}" ${values}`
      break
    case 'body':
      need.add('body')
      t = `body :text ${op} ${values}`
      break
    case 'size':
      t = `size :${c.op === 'under' ? 'under' : 'over'} ${(c.values[0] ?? '0').toUpperCase().replace(/B$/, '')}`
      break
    case 'date':
      // Today's date (in the server's time zone): on or after, or on or before, a day (yyyy-mm-dd)
      need.add('date')
      need.add('relational')
      t = `currentdate :value "${c.op === 'under' ? 'le' : 'ge'}" "date" "${escapeString(c.values[0] ?? '')}"`
      break
  }
  return c.not ? `not ${t}` : t
}

function action(a: RuleAction, need: Set<string>): string {
  switch (a.type) {
    case 'move':
      need.add('fileinto')
      if (a.create) need.add('mailbox')
      return `fileinto${a.create ? ' :create' : ''} "${escapeString(a.folder)}";`
    case 'copy':
      need.add('fileinto').add('copy')
      return `fileinto :copy "${escapeString(a.folder)}";`
    case 'read':
      need.add('imap4flags')
      return 'addflag "\\\\Seen";'
    case 'flag':
      need.add('imap4flags')
      return 'addflag "\\\\Flagged";'
    case 'tag':
      need.add('imap4flags')
      return `addflag "${escapeString(keyword(a.tag))}";`
    case 'forward':
      if (a.keepCopy) need.add('copy')
      return `redirect${a.keepCopy ? ' :copy' : ''} "${escapeString(a.to)}";`
    case 'reply': {
      need.add('vacation')
      const days = Math.min(30, Math.max(1, Math.round(a.days) || 1))
      const subject = a.subject.trim() ? ` :subject "${escapeString(a.subject)}"` : ''
      return `vacation :days ${days}${subject} "${escapeString(a.text)}";`
    }
    case 'reject':
      need.add('reject')
      return `reject "${escapeString(a.text)}";`
    case 'discard':
      return 'discard;'
    case 'keep':
      return 'keep;'
  }
}

/** A tag as an IMAP keyword: no spaces or special characters */
export const keyword = (tag: string): string => tag.trim().replace(/[\s()\]{%*"\\]/g, '_')

/** The script with these rules, the rest kept as it is */
export function buildRules(rules: MailRule[], rest: string): string {
  const need = new Set<string>()
  const blocks: string[] = []
  for (const r of rules) {
    if (!r.enabled) continue
    const tests = r.conditions.map((c) => test(c, need))
    const cond =
      tests.length === 0
        ? 'true'
        : tests.length === 1
          ? tests[0]
          : `${r.match === 'any' ? 'anyof' : 'allof'} (${tests.join(', ')})`
    const acts = [...r.actions.map((a) => action(a, need)), ...(r.stop ? ['stop;'] : [])]
    blocks.push(
      `# ${r.name.replace(/[\r\n]+/g, ' ')}`,
      `if ${cond} {${NL}${acts.map((a) => `\t${a}`).join(NL)}${NL}}`
    )
  }
  const lines: string[] = []
  if (need.size) lines.push(MARKER, `require ${stringList([...need].sort())};`, MARKER)
  if (rest.trim()) lines.push(rest.replace(/(\r?\n)+$/, ''))
  if (rules.length) lines.push(MARKER, DATA + JSON.stringify(rules), ...blocks, MARKER)
  // A line break at the end, as Sieve likes after a comment
  return lines.join(NL) + NL
}

/** What a rule needs that the server doesn't offer, by extension name; none when unknown */
export function missingExtensions(rule: MailRule, offered: string[] | null): string[] {
  if (!offered?.length) return []
  const need = new Set<string>()
  rule.conditions.forEach((c) => test(c, need))
  rule.actions.forEach((a) => action(a, need))
  return [...need].filter((e) => !offered.includes(e))
}

/** What's wrong with a rule before it can be saved, or null */
export function ruleProblem(r: MailRule): string | null {
  if (!r.name.trim()) return t('mail:rules.problem.name')
  for (const c of r.conditions) {
    if (c.field === 'header' && !/^[A-Za-z0-9-]+$/.test(c.header ?? '')) return t('mail:rules.problem.header')
    if (c.field === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(c.values[0] ?? ''))
      return t('mail:rules.problem.date')
    if (c.field === 'size' && !/^\d+\s*[KMG]?B?$/i.test(c.values[0] ?? ''))
      return t('mail:rules.problem.size')
    if (c.op !== 'exists' && c.field !== 'size' && !c.values.some((v) => v.trim()))
      return t('mail:rules.problem.value')
  }
  if (!r.actions.length && !r.stop) return t('mail:rules.problem.actions')
  for (const a of r.actions) {
    if ((a.type === 'move' || a.type === 'copy') && !a.folder.trim()) return t('mail:rules.problem.folder')
    if (a.type === 'tag' && !keyword(a.tag)) return t('mail:rules.problem.tag')
    if (a.type === 'forward' && !/^[^@\s]+@[^@\s]+$/.test(a.to.trim())) return t('mail:rules.problem.forward')
    if (a.type === 'reply' && !a.text.trim()) return t('mail:rules.problem.reply')
    if (a.type === 'reject' && !a.text.trim()) return t('mail:rules.problem.reject')
  }
  return null
}

/** A rule in words, such as: From is “anna@example.com” → move to Projects, stop */
export function describeRule(r: MailRule): string {
  const or = ` ${t('mail:rules.describe.or')} `
  const conds = r.conditions.map((c) => {
    const field =
      c.field === 'header'
        ? (c.header ?? t('mail:rules.describe.field.header'))
        : t(`mail:rules.describe.field.${c.field}`)
    const op = c.not ? t(`mail:rules.describe.notOp.${c.op}`) : t(`mail:rules.describe.op.${c.op}`)
    if (c.op === 'exists')
      return c.not ? t('mail:rules.describe.missing', { field }) : t('mail:rules.describe.exists', { field })
    if (c.field === 'size')
      return t('mail:rules.describe.condition', { field, op, values: c.values[0] ?? '' })
    if (c.field === 'date') {
      const date = c.values[0] ?? ''
      if (c.op === 'under')
        return c.not ? t('mail:rules.describe.notUntil', { date }) : t('mail:rules.describe.until', { date })
      return c.not ? t('mail:rules.describe.notFrom', { date }) : t('mail:rules.describe.from', { date })
    }
    const vals = c.values.filter(Boolean)
    const quote = (value: string): string => t('mail:rules.describe.quoted', { value })
    const shown =
      vals.length > 3
        ? [...vals.slice(0, 3).map(quote), t('mail:rules.describe.more', { count: vals.length - 3 })]
        : vals.map(quote)
    return t('mail:rules.describe.condition', { field, op, values: shown.join(or) })
  })
  const acts = r.actions.map((a) => {
    switch (a.type) {
      case 'move':
        return t('mail:rules.describe.move', { folder: a.folder })
      case 'copy':
        return t('mail:rules.describe.copy', { folder: a.folder })
      case 'read':
        return t('mail:rules.describe.read')
      case 'flag':
        return t('mail:rules.describe.flag')
      case 'tag':
        return t('mail:rules.describe.tag', { tag: a.tag })
      case 'forward':
        return a.keepCopy
          ? t('mail:rules.describe.forward', { to: a.to })
          : t('mail:rules.describe.forwardNotKept', { to: a.to })
      case 'reply':
        return t('mail:rules.describe.reply')
      case 'reject':
        return t('mail:rules.describe.reject')
      case 'discard':
        return t('mail:rules.describe.discard')
      case 'keep':
        return t('mail:rules.describe.keep')
    }
  })
  if (r.stop) acts.push(t('mail:rules.describe.stop'))
  const when = conds.length
    ? conds.join(r.match === 'any' ? or : ` ${t('mail:rules.describe.and')} `)
    : t('mail:rules.describe.allMail')
  return `${when} → ${acts.join(', ') || t('mail:rules.describe.nothing')}`
}

export const newRuleId = (): string => Math.random().toString(36).slice(2, 10)

/** Nextcloud Mail's filters as Hubbub rules */
export function rulesFromMailFilters(filters: MailFilter[]): MailRule[] {
  return [...filters]
    .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))
    .map((f) => {
      const actions: RuleAction[] = []
      let stop = false
      for (const a of f.actions) {
        if (a.type === 'fileinto') actions.push({ type: 'move', folder: a.mailbox })
        else if (a.type === 'addflag') {
          const flag = a.flag.toLowerCase()
          actions.push(
            flag === '\\seen'
              ? { type: 'read' }
              : flag === '\\flagged'
                ? { type: 'flag' }
                : { type: 'tag', tag: a.flag }
          )
        } else if (a.type === 'redirect') actions.push({ type: 'forward', to: a.recipient, keepCopy: true })
        else if (a.type === 'keep') actions.push({ type: 'keep' })
        else if (a.type === 'stop') stop = true
      }
      return {
        id: newRuleId(),
        name: f.name,
        enabled: f.enable !== false,
        match: f.operator === 'anyof' ? 'any' : 'all',
        conditions: f.tests.map((t) => ({ field: t.field, op: t.operator, values: t.values })),
        actions,
        stop
      }
    })
}

/** The rest without Nextcloud Mail's filters (after taking them over) */
export const withoutMailFilters = (rest: string): string => parseScript(rest).untouched

/**
 * Who sent these messages, for a rule: each address once (lower-case, in the order first seen), without
 * your own
 */
export function sendersOf(messages: { from: { email: string }[] }[], own: Set<string>): string[] {
  const out: string[] = []
  for (const m of messages)
    for (const f of m.from) {
      const email = f.email.trim().toLowerCase()
      if (email.includes('@') && !own.has(email) && !out.includes(email)) out.push(email)
    }
  return out
}

/**
 * Adds addresses to a rule's "From is" condition (made when there is none), leaving out those already in
 * it; returns the rule as changed
 */
export function addSenders(rule: MailRule, addresses: string[]): MailRule {
  const conditions = rule.conditions.map((c) => ({ ...c, values: [...c.values] }))
  let from = conditions.find((c) => c.field === 'from' && c.op === 'is' && !c.not)
  if (!from) {
    from = { field: 'from', op: 'is', values: [] }
    conditions.push(from)
  }
  const have = new Set(from.values.map((v) => v.toLowerCase()))
  for (const a of addresses) if (!have.has(a.toLowerCase())) from.values.push(a)
  from.values = from.values.filter(Boolean)
  return { ...rule, conditions }
}
