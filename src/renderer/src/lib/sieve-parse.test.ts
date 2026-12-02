import { describe, expect, it } from 'vitest'
import { readRules } from './sieve-parse'
import { buildRules } from './sieve-rules'

const ROUNDCUBE = [
  'require ["fileinto","imap4flags","vacation","copy","body","regex"];',
  '# rule:[Boss]',
  'if anyof (address :is "from" ["boss@x.test","ceo@x.test"], header :contains "subject" "urgent")',
  '{',
  '\tfileinto "INBOX.VIP";',
  '\taddflag ["\\\\Flagged", "\\\\Seen"];',
  '\tstop;',
  '}',
  '# rule:[Big]',
  'if size :over 10485760 { fileinto :copy "Big"; }',
  '# Lists',
  'if allof (header :contains "List-Id" "dev.example", not exists "X-Spam") { redirect :copy "me@home.test"; }',
  'if header :comparator "i;ascii-casemap" :regex "X-Prio" "^1" { keep; }',
  '# Away',
  'if body :text :contains "invoice" {',
  '  vacation :days 3 :subject "Away" text:',
  'I am away.',
  '..and back soon',
  '.',
  ';',
  '}',
  'if header :contains "subject" "a" { discard; } else { keep; }',
  'if address :domain :is "from" "spam.test" { discard; }',
  'set "x" "y";',
  "### Nextcloud Mail: Vacation Responder ### DON'T EDIT ###",
  'if allof(currentdate :value "ge" "date" "2026-12-20") { vacation :days 4 "I am on holiday"; }',
  "### Nextcloud Mail: Vacation Responder ### DON'T EDIT ###"
].join('\r\n')

describe('readRules', () => {
  const { rules, rest } = readRules(ROUNDCUBE)

  it('makes rules of what Hubbub can say, named by their comments', () => {
    expect(rules.map((r) => r.name)).toEqual(['Boss', 'Big', 'Lists', 'Rule 4', 'Away'])
    expect(rules[0]).toMatchObject({
      match: 'any',
      conditions: [
        { field: 'from', op: 'is', values: ['boss@x.test', 'ceo@x.test'] },
        { field: 'subject', op: 'contains', values: ['urgent'] }
      ],
      actions: [{ type: 'move', folder: 'INBOX.VIP', create: false }, { type: 'flag' }, { type: 'read' }],
      stop: true
    })
    expect(rules[1]).toMatchObject({
      conditions: [{ field: 'size', op: 'over', values: ['10M'] }],
      actions: [{ type: 'copy', folder: 'Big' }]
    })
    expect(rules[2]).toMatchObject({
      conditions: [
        { field: 'list', op: 'contains', values: ['dev.example'] },
        { field: 'header', header: 'X-Spam', op: 'exists', not: true }
      ],
      actions: [{ type: 'forward', to: 'me@home.test', keepCopy: true }]
    })
    expect(rules[3]).toMatchObject({
      conditions: [{ field: 'header', header: 'X-Prio', op: 'regex', values: ['^1'] }]
    })
    expect(rules[4].actions).toEqual([
      { type: 'reply', subject: 'Away', text: 'I am away.\n.and back soon', days: 3 }
    ])
  })

  it('leaves the rest as written, with marked blocks untouched', () => {
    expect(rest).toContain('require ["fileinto","imap4flags","vacation","copy","body","regex"];')
    expect(rest).toContain('if header :contains "subject" "a" { discard; } else { keep; }')
    expect(rest).toContain('if address :domain :is "from" "spam.test" { discard; }')
    expect(rest).toContain('set "x" "y";')
    expect(rest).toContain(
      '### Nextcloud Mail: Vacation Responder ### DON\'T EDIT ###\r\nif allof(currentdate :value "ge" "date" "2026-12-20") { vacation :days 4 "I am on holiday"; }\r\n### Nextcloud Mail: Vacation Responder ### DON\'T EDIT ###'
    )
    expect(rest).not.toContain('rule:[Boss]')
    expect(rest).not.toContain('INBOX.VIP')
  })

  it('reads its own output back to the same rules', () => {
    const again = readRules(
      buildRules(rules, '')
        .replace(/^###.*$/gm, '')
        .replace(/^# HUBBUB-RULES.*$/m, '')
    )
    expect(again.rules.map(({ id: _id, ...r }) => r)).toEqual(rules.map(({ id: _id, ...r }) => r))
  })

  it('leaves a script it can’t read whole', () => {
    const broken = 'if header :contains "subject" "x" { discard;'
    expect(readRules(broken)).toEqual({ rules: [], rest: broken })
  })
})
