import { describe, expect, it } from 'vitest'
import { buildScript, describeFilter, hasOwnRules, parseScript, type MailFilter } from './sieve'

// Made by Nextcloud Mail 5.13's own FilterBuilder from the same filters and script
const MAIL_OUTPUT =
  '### Nextcloud Mail: Filters ### DON\'T EDIT ###\r\nrequire ["fileinto", "imap4flags", "copy"];\r\n### Nextcloud Mail: Filters ### DON\'T EDIT ###\r\nrequire ["vacation"];\r\n# my own\r\nif header :contains "Subject" "x" { discard; }\r\n\r\n### Nextcloud Mail: Filters ### DON\'T EDIT ###\r\n# FILTER: [{"name":"Boss \\"VIP\\"","enable":true,"operator":"anyof","tests":[{"field":"from","operator":"is","values":["boss@x.test","ceo@x.test"]},{"field":"subject","operator":"contains","values":["urgent \\\\ now"]}],"actions":[{"type":"fileinto","mailbox":"INBOX\\/VIP"},{"type":"addflag","flag":"\\\\Flagged"},{"type":"redirect","recipient":"me@y.test"},{"type":"stop"}],"priority":10},{"name":"Off","enable":false,"operator":"allof","tests":[{"field":"to","operator":"matches","values":["*@list.test"]}],"actions":[{"type":"addflag","flag":"\\\\Seen"}],"priority":20},{"name":"Read lists","enable":true,"operator":"allof","tests":[{"field":"to","operator":"contains","values":["list@x.test"]}],"actions":[{"type":"addflag","flag":"\\\\Seen"},{"type":"keep"}],"priority":30}]\r\n# Boss "VIP"\r\nif anyof (address :is :all "From" ["boss@x.test", "ceo@x.test"], header :contains "Subject" ["urgent \\\\ now"]) {\r\n\tfileinto "INBOX/VIP";\r\n\taddflag "\\\\Flagged";\r\n\tredirect :copy "me@y.test";\r\n\tstop;\r\n}\r\n# Read lists\r\nif address :contains :all "To" ["list@x.test"] {\r\n\taddflag "\\\\Seen";\r\n\tkeep;\r\n}\r\n### Nextcloud Mail: Filters ### DON\'T EDIT ###'

const FILTERS = [
  {
    name: 'Boss "VIP"',
    enable: true,
    operator: 'anyof',
    tests: [
      { field: 'from', operator: 'is', values: ['boss@x.test', 'ceo@x.test'] },
      { field: 'subject', operator: 'contains', values: ['urgent \\ now'] }
    ],
    actions: [
      { type: 'fileinto', mailbox: 'INBOX/VIP' },
      { type: 'addflag', flag: '\\Flagged' },
      { type: 'redirect', recipient: 'me@y.test' },
      { type: 'stop' }
    ],
    priority: 10
  },
  {
    name: 'Off',
    enable: false,
    operator: 'allof',
    tests: [{ field: 'to', operator: 'matches', values: ['*@list.test'] }],
    actions: [{ type: 'addflag', flag: '\\Seen' }],
    priority: 20
  },
  {
    name: 'Read lists',
    enable: true,
    operator: 'allof',
    tests: [{ field: 'to', operator: 'contains', values: ['list@x.test'] }],
    actions: [{ type: 'addflag', flag: '\\Seen' }, { type: 'keep' }],
    priority: 30
  }
] as MailFilter[]

const UNTOUCHED = 'require ["vacation"];\r\n# my own\r\nif header :contains "Subject" "x" { discard; }\r\n'

describe("Sieve filters in Nextcloud Mail's format", () => {
  it('builds the same script as Nextcloud Mail', () => {
    // PHP writes / as \\/ in JSON; both read the same
    expect(buildScript(FILTERS, UNTOUCHED)).toBe(MAIL_OUTPUT.replace(/\\\//g, '/'))
  })

  it('reads its filters and keeps the rest of the script', () => {
    const parsed = parseScript(MAIL_OUTPUT)
    expect(parsed.filters).toEqual(FILTERS)
    expect(parsed.untouched).toContain('if header :contains "Subject" "x" { discard; }')
    expect(parsed.untouched).not.toContain('Nextcloud Mail')
    // And again: nothing gets lost or added
    expect(buildScript(parsed.filters, parsed.untouched)).toBe(buildScript(FILTERS, UNTOUCHED))
  })

  it('reads a script without filters as all rest', () => {
    expect(parseScript('require ["fileinto"];\nfileinto "X";')).toEqual({
      filters: [],
      untouched: 'require ["fileinto"];\r\nfileinto "X";'
    })
    expect(hasOwnRules('require ["fileinto"];\r\n# note\r\n')).toBe(false)
    expect(hasOwnRules('if true { stop; }')).toBe(true)
  })

  it('says what a filter does', () => {
    expect(describeFilter(FILTERS[0])).toBe(
      'From is “boss@x.test” or “ceo@x.test” or Subject contains “urgent \\ now” → move to INBOX/VIP, star, forward a copy to me@y.test, stop'
    )
  })
})
