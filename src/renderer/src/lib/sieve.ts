// Mail filters in a Sieve script, in Nextcloud Mail's own format, so the filters made in Hubbub and in
// Nextcloud Mail are the same ones: a block between two markers holds the filters as JSON and the Sieve
// made from them; the rest of the script (rules written by hand, a vacation reply) is kept as it is.
// A port of Mail's FilterBuilder and FilterParser (lib/Service/MailFilter).

import { t } from '@renderer/i18n'

const SEPARATOR = "### Nextcloud Mail: Filters ### DON'T EDIT ###"
const DATA_MARKER = '# FILTER: '
const NEWLINE = '\r\n'

export type FilterField = 'subject' | 'from' | 'to'
export type FilterOperator = 'is' | 'contains' | 'matches'

export interface FilterTest {
  field: FilterField
  operator: FilterOperator
  values: string[]
}

export type FilterAction =
  | { type: 'fileinto'; mailbox: string }
  | { type: 'addflag'; flag: string }
  | { type: 'keep' }
  | { type: 'stop' }
  | { type: 'redirect'; recipient: string }

export interface MailFilter {
  name: string
  enable: boolean
  /** All of the tests, or any of them */
  operator: 'allof' | 'anyof'
  tests: FilterTest[]
  actions: FilterAction[]
  priority: number
}

export interface ParsedScript {
  filters: MailFilter[]
  /** The script without Nextcloud Mail's block: everything else, kept as it is */
  untouched: string
}

export function parseScript(script: string): ParsedScript {
  const filters: MailFilter[] = []
  const out: string[] = []
  let skipping = false
  for (const line of script.split(/\r?\n/)) {
    if (line.startsWith(SEPARATOR)) {
      skipping = !skipping
      continue
    }
    if (!skipping) {
      out.push(line)
      continue
    }
    if (line.startsWith(DATA_MARKER)) {
      const data = JSON.parse(line.slice(DATA_MARKER.length)) as unknown
      if (Array.isArray(data)) filters.push(...(data as MailFilter[]))
    }
  }
  return { filters, untouched: out.join(NEWLINE) }
}

/** A string for Sieve: backslashes and quotes escaped (RFC 5228, 2.4.2) */
export const escapeString = (s: string): string => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')

export const stringList = (values: string[]): string => `["${values.map(escapeString).join('", "')}"]`

const SYSTEM_FLAGS = ['\\answered', '\\deleted', '\\draft', '\\flagged', '\\recent', '\\seen']

/** A tag as an IMAP keyword: Mail's own encoding is UTF7-IMAP with a $ in front; plain ASCII here */
function keyword(flag: string): string {
  const k = flag.replace(/[\s()\]{%*"\\]/g, '_')
  return /^[\x20-\x7e]+$/.test(k) ? (k.startsWith('$') ? k : `$${k}`) : 'placeholder_for_invalid_label'
}

export function buildScript(filters: MailFilter[], untouched: string): string {
  const commands: string[] = []
  const extensions: string[] = []
  for (const filter of filters) {
    if (filter.enable === false) continue
    commands.push(`# ${filter.name}`)
    const tests: string[] = []
    for (const t of filter.tests) {
      if (t.field === 'subject') tests.push(`header :${t.operator} "Subject" ${stringList(t.values)}`)
      if (t.field === 'to') tests.push(`address :${t.operator} :all "To" ${stringList(t.values)}`)
      if (t.field === 'from') tests.push(`address :${t.operator} :all "From" ${stringList(t.values)}`)
    }
    if (!tests.length) {
      commands.push('# No valid tests found')
      continue
    }
    const actions: string[] = []
    for (const a of filter.actions) {
      if (a.type === 'fileinto') {
        extensions.push('fileinto')
        actions.push(`fileinto "${escapeString(a.mailbox)}";`)
      }
      if (a.type === 'addflag') {
        extensions.push('imap4flags')
        const flag = SYSTEM_FLAGS.includes(a.flag.toLowerCase()) ? a.flag : keyword(a.flag)
        actions.push(`addflag "${escapeString(flag)}";`)
      }
      if (a.type === 'keep') actions.push('keep;')
      if (a.type === 'stop') actions.push('stop;')
      if (a.type === 'redirect' && a.recipient) {
        extensions.push('copy')
        actions.push(`redirect :copy "${escapeString(a.recipient)}";`)
      }
    }
    const test = tests.length > 1 ? `${filter.operator} (${tests.join(', ')})` : tests[0]
    commands.push(`if ${test} {\r\n${actions.map((a) => `\t${a}`).join(NEWLINE)}\r\n}`)
  }
  const lines: string[] = []
  const required = [...new Set(extensions)]
  if (required.length) lines.push(SEPARATOR, `require ${stringList(required)};`, SEPARATOR)
  lines.push(untouched.endsWith(NEWLINE + NEWLINE) ? untouched.slice(0, -2) : untouched)
  if (filters.length) {
    lines.push(SEPARATOR, DATA_MARKER + JSON.stringify(filters.map(clean)), ...commands, SEPARATOR)
  }
  return lines.join(NEWLINE)
}

/** A filter as Mail stores it: without ids, with a number for its priority */
function clean(f: MailFilter & { id?: unknown; accountId?: unknown }): MailFilter {
  const { id: _id, accountId: _account, ...rest } = f
  return {
    ...rest,
    priority: Math.trunc(Number(f.priority) || 0),
    tests: f.tests.map(({ id: _t, ...t }: FilterTest & { id?: unknown }) => t),
    actions: f.actions.map(({ id: _a, ...a }: FilterAction & { id?: unknown }) => a as FilterAction)
  }
}

/** A filter in a sentence: "From contains anna@x → Move to Archive, Mark as read" */
export function describeFilter(f: MailFilter): string {
  const tests = f.tests.map((test) =>
    t(`notices:libSieve.test.${test.field}.${test.operator}`, {
      values: test.values
        .map((v) => t('notices:libSieve.quoted', { value: v }))
        .join(t('notices:libSieve.or'))
    })
  )
  const actions = f.actions.map((a) =>
    a.type === 'fileinto'
      ? t('notices:libSieve.moveTo', { mailbox: a.mailbox })
      : a.type === 'addflag'
        ? a.flag.toLowerCase() === '\\seen'
          ? t('notices:libSieve.markRead')
          : a.flag.toLowerCase() === '\\flagged'
            ? t('notices:libSieve.star')
            : t('notices:libSieve.tag', { flag: a.flag })
        : a.type === 'redirect'
          ? t('notices:libSieve.forward', { recipient: a.recipient })
          : a.type === 'stop'
            ? t('notices:libSieve.stop')
            : t('notices:libSieve.keep')
  )
  return t('notices:libSieve.filter', {
    tests: tests.join(f.operator === 'allof' ? t('notices:libSieve.and') : t('notices:libSieve.or')),
    actions: actions.join(', ') || t('notices:libSieve.nothing')
  })
}

/** Whether the rest of the script holds rules of its own (not only comments and requires) */
export const hasOwnRules = (untouched: string): boolean =>
  untouched
    .split(/\r?\n/)
    .map((l) => l.trim())
    .some((l) => l && !l.startsWith('#') && !/^require\b/.test(l))
