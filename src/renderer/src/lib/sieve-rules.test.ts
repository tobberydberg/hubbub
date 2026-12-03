import { describe, expect, it } from 'vitest'
import {
  sendersOf,
  addSenders,
  buildRules,
  describeRule,
  missingExtensions,
  parseRules,
  ruleProblem,
  rulesFromMailFilters,
  withoutMailFilters,
  type MailRule
} from './sieve-rules'
import { buildScript, type MailFilter } from './sieve'

const rule = (over: Partial<MailRule>): MailRule => ({
  id: 'r1',
  name: 'Rule',
  enabled: true,
  match: 'all',
  conditions: [],
  actions: [],
  stop: false,
  ...over
})

const RULES: MailRule[] = [
  rule({
    id: 'a',
    name: 'Customers',
    match: 'any',
    conditions: [
      { field: 'from', op: 'is', values: ['anna@atlas.test', 'ben@atlas.test'] },
      { field: 'tocc', op: 'contains', values: ['sales@'] }
    ],
    actions: [{ type: 'move', folder: 'Customers', create: true }, { type: 'flag' }],
    stop: true
  }),
  rule({
    id: 'b',
    name: 'Big "lists"',
    conditions: [
      { field: 'list', op: 'contains', values: ['dev.lists'] },
      { field: 'size', op: 'over', values: ['2M'] },
      { field: 'header', header: 'X-Spam-Flag', op: 'exists', values: [], not: true },
      { field: 'subject', op: 'regex', values: ['^\\[dev\\]'] }
    ],
    actions: [{ type: 'copy', folder: 'Lists/Dev' }, { type: 'read' }, { type: 'tag', tag: 'big list' }]
  }),
  rule({ id: 'c', name: 'Off', enabled: false, actions: [{ type: 'discard' }] }),
  rule({
    id: 'd',
    name: 'Away',
    conditions: [{ field: 'body', op: 'contains', values: ['urgent'] }],
    actions: [
      { type: 'reply', subject: 'Away', text: 'Back on "Monday".', days: 3 },
      { type: 'forward', to: 'me@home.test', keepCopy: true }
    ]
  })
]

describe('Hubbub mail rules in Sieve', () => {
  const script = buildRules(
    RULES,
    'require ["fileinto"];\r\nif header :contains "subject" "x" { fileinto "X"; }'
  )

  it('makes Sieve with what the rules need, after the rest of the script', () => {
    expect(script).toContain(
      'require ["body", "copy", "fileinto", "imap4flags", "mailbox", "regex", "vacation"];'
    )
    expect(script).toContain(
      'if anyof (address :all :is "from" ["anna@atlas.test", "ben@atlas.test"], address :all :contains ["to", "cc"] ["sales@"]) {\r\n\tfileinto :create "Customers";\r\n\taddflag "\\\\Flagged";\r\n\tstop;\r\n}'
    )
    expect(script).toContain(
      'if allof (header :contains "list-id" ["dev.lists"], size :over 2M, not exists "X-Spam-Flag", header :regex "subject" ["^\\\\[dev\\\\]"]) {'
    )
    expect(script).toContain('\taddflag "big_list";')
    expect(script).toContain('\tvacation :days 3 :subject "Away" "Back on \\"Monday\\".";')
    expect(script).toContain('\tredirect :copy "me@home.test";')
    // Switched off: kept, but not in the Sieve
    expect(script).not.toContain('discard;')
    expect(script.indexOf('fileinto "X"')).toBeLessThan(script.indexOf('# Customers'))
    expect(script.endsWith('\r\n')).toBe(true)
  })

  it('reads the rules back and keeps the rest', () => {
    const parsed = parseRules(script)
    expect(parsed.rules).toEqual(RULES)
    expect(parsed.rest).toBe('require ["fileinto"];\r\nif header :contains "subject" "x" { fileinto "X"; }')
    expect(buildRules(parsed.rules, parsed.rest)).toBe(script)
  })

  it('takes over Nextcloud Mail’s filters', () => {
    const filters: MailFilter[] = [
      {
        name: 'News',
        enable: true,
        operator: 'anyof',
        tests: [{ field: 'from', operator: 'contains', values: ['news@'] }],
        actions: [
          { type: 'fileinto', mailbox: 'News' },
          { type: 'addflag', flag: '\\Seen' },
          { type: 'stop' }
        ],
        priority: 10
      }
    ]
    const mailScript = buildScript(filters, 'require ["vacation"];\r\n# mine')
    const parsed = parseRules(mailScript)
    expect(parsed.mailFilters).toHaveLength(1)
    const [r] = rulesFromMailFilters(parsed.mailFilters)
    expect(r).toMatchObject({
      name: 'News',
      match: 'any',
      conditions: [{ field: 'from', op: 'contains', values: ['news@'] }],
      actions: [{ type: 'move', folder: 'News' }, { type: 'read' }],
      stop: true
    })
    expect(withoutMailFilters(parsed.rest)).toBe('require ["vacation"];\r\n# mine')
  })

  it('adds senders to a rule', () => {
    const r = addSenders(rule({ conditions: [{ field: 'subject', op: 'contains', values: ['x'] }] }), [
      'a@x.test'
    ])
    expect(r.conditions[1]).toEqual({ field: 'from', op: 'is', values: ['a@x.test'] })
    const again = addSenders(r, ['A@x.test', 'b@x.test'])
    expect(again.conditions[1].values).toEqual(['a@x.test', 'b@x.test'])
  })

  it('says what a rule does, and what’s wrong', () => {
    expect(describeRule(RULES[0])).toBe(
      'From is “anna@atlas.test” or “ben@atlas.test” or To or Cc contains “sales@” → move to Customers, star, stop'
    )
    expect(describeRule(rule({ actions: [{ type: 'read' }] }))).toBe('All mail → mark as read')
    expect(ruleProblem(rule({ name: '' }))).toBe('Give the rule a name')
    expect(
      ruleProblem(
        rule({ conditions: [{ field: 'size', op: 'over', values: ['big'] }], actions: [{ type: 'read' }] })
      )
    ).toMatch(/size/)
    expect(ruleProblem(RULES[1])).toBeNull()
    expect(missingExtensions(RULES[1], ['fileinto', 'imap4flags', 'copy'])).toEqual(['regex'])
    expect(missingExtensions(RULES[1], null)).toEqual([])
  })
})

describe('date conditions', () => {
  it('limits a rule to days, with currentdate', () => {
    const rule: MailRule = {
      id: 'ooo',
      name: 'Out of office',
      enabled: true,
      match: 'all',
      conditions: [
        { field: 'date', op: 'over', values: ['2026-12-20'] },
        { field: 'date', op: 'under', values: ['2026-12-31'] }
      ],
      actions: [{ type: 'reply', subject: 'Away', text: 'Back in January', days: 1 }],
      stop: false
    }
    const script = buildRules([rule], '')
    expect(script).toContain('require ["date", "relational", "vacation"];')
    expect(script).toContain(
      'if allof (currentdate :value "ge" "date" "2026-12-20", currentdate :value "le" "date" "2026-12-31") {'
    )
    expect(describeRule(rule)).toBe('from 2026-12-20 and until 2026-12-31 → reply automatically')
    expect(ruleProblem({ ...rule, conditions: [{ field: 'date', op: 'over', values: ['soon'] }] })).toBe(
      'A date is a day, such as 2026-12-24'
    )
  })
})

describe('sendersOf', () => {
  it('takes each sender once, without your own addresses', () => {
    const own = new Set(['me@example.test', 'alias@example.test'])
    expect(
      sendersOf(
        [
          { from: [{ email: 'Anna@Example.com' }] },
          { from: [{ email: 'me@example.test' }] },
          { from: [{ email: 'anna@example.com' }, { email: 'bob@example.org' }] },
          { from: [{ email: 'ALIAS@example.test' }] },
          { from: [{ email: '' }] }
        ],
        own
      )
    ).toEqual(['anna@example.com', 'bob@example.org'])
  })
})
