import { describe, expect, it } from 'vitest'
import {
  allBlocked,
  BLOCK_RULE_ID,
  blockDoubt,
  blockedBy,
  blockedInRule,
  blockRule,
  blocks,
  blockValue,
  domainOf,
  graphBlockRule,
  withBlock,
  type BlockedSender
} from './mail-block'
import { buildRules, type MailRule } from './sieve-rules'

const other: MailRule = {
  id: 'x1',
  name: 'Lists',
  enabled: true,
  match: 'all',
  conditions: [{ field: 'list', op: 'contains', values: ['dev'] }],
  actions: [{ type: 'move', folder: 'Lists' }],
  stop: false
}

describe('what is blocked', () => {
  it('keeps an address in lower case, or the domain with an @', () => {
    expect(blockValue(' Anna@Spam.Example ', false)).toBe('anna@spam.example')
    expect(blockValue('anna@Spam.Example', true)).toBe('@spam.example')
    expect(domainOf('no-at-all')).toBe('')
  })

  it('matches a sender by address or domain, not a longer domain', () => {
    expect(blocks('anna@spam.example', 'ANNA@spam.example')).toBe(true)
    expect(blocks('anna@spam.example', 'bo@spam.example')).toBe(false)
    expect(blocks('@spam.example', 'bo@Spam.example')).toBe(true)
    expect(blocks('@spam.example', 'bo@notspam.example')).toBe(false)
    expect(blocks('@spam.example', 'bo@spam.example.org')).toBe(false)
    expect(blocks('@spam.example', undefined)).toBe(false)
  })

  it('finds the block of the mail account the mail is in', () => {
    const list: BlockedSender[] = [{ value: '@spam.example', account: '1', where: 'sieve', at: 1 }]
    expect(blockedBy(list, '1', 'x@spam.example')?.where).toBe('sieve')
    expect(blockedBy(list, '2', 'x@spam.example')).toBeUndefined()
  })
})

describe('asking first', () => {
  const own = new Set(['me@work.example', 'me@gmail.com'])
  it('never blocks your own address', () => {
    expect(blockDoubt('me@work.example', own)).toBe('own-address')
    expect(blockDoubt('anna@spam.example', own)).toBeNull()
  })
  it('asks about your own domain and big free mail services', () => {
    expect(blockDoubt('@work.example', own)).toBe('own-domain')
    expect(blockDoubt('@gmail.com', own)).toBe('own-domain')
    expect(blockDoubt('@hotmail.com', own)).toBe('free-mail')
    expect(blockDoubt('@spam.example', own)).toBeNull()
  })
})

describe('the Sieve rule', () => {
  it('moves mail from the addresses and domains to Junk, and stops', () => {
    const rule = blockRule(['anna@spam.example', '@junk.example'], 'Junk', 'Blocked senders')
    expect(rule).toMatchObject({ id: BLOCK_RULE_ID, match: 'any', stop: true })
    const script = buildRules([rule], '')
    expect(script).toContain('address :all :is "from" ["anna@spam.example"]')
    expect(script).toContain('address :all :matches "from" ["*@junk.example"]')
    expect(script).toContain('fileinto "Junk";')
    expect(script).toContain('stop;')
  })

  it('reads the values back from the rule, leaving out what it never wrote', () => {
    const rule = blockRule(['anna@spam.example', '@junk.example'], 'Junk', 'B')
    rule.conditions.push({ field: 'from', op: 'matches', values: ['*bulk*'] })
    rule.conditions.push({ field: 'from', op: 'is', values: ['x@y.example'], not: true })
    rule.conditions.push({ field: 'subject', op: 'is', values: ['z@y.example'] })
    expect(blockedInRule(rule)).toEqual(['anna@spam.example', '@junk.example'])
    expect(blockedInRule(undefined)).toEqual([])
  })

  it('adds the rule first, adds to it, and takes it away when it holds nothing', () => {
    const one = withBlock([other], 'anna@spam.example', true, 'INBOX.Junk', 'Blocked')
    expect(one.map((r) => r.id)).toEqual([BLOCK_RULE_ID, 'x1'])
    expect(one[0].actions).toEqual([{ type: 'move', folder: 'INBOX.Junk' }])
    const two = withBlock(one, '@junk.example', true, 'Other', 'Other name')
    expect(blockedInRule(two[0])).toEqual(['anna@spam.example', '@junk.example'])
    // Its folder and name as they were
    expect(two[0].actions).toEqual([{ type: 'move', folder: 'INBOX.Junk' }])
    expect(two[0].name).toBe('Blocked')
    // Twice is once
    expect(blockedInRule(withBlock(two, '@junk.example', true, 'J', 'B')[0])).toHaveLength(2)
    const less = withBlock(two, 'anna@spam.example', false, '', '')
    expect(blockedInRule(less[0])).toEqual(['@junk.example'])
    expect(withBlock(less, '@junk.example', false, '', '')).toEqual([other])
  })
})

describe('Outlook’s rule', () => {
  it('moves mail from an address to Junk Email', () => {
    expect(graphBlockRule('anna@spam.example', 'junk-id', 'Hubbub: block')).toEqual({
      displayName: 'Hubbub: block',
      sequence: 1,
      isEnabled: true,
      conditions: { fromAddresses: [{ emailAddress: { address: 'anna@spam.example' } }] },
      actions: { moveToFolder: 'junk-id', stopProcessingRules: true }
    })
  })
  it('matches a domain by what the sender contains', () => {
    expect(graphBlockRule('@spam.example', 'j', 'n').conditions).toEqual({
      senderContains: ['@spam.example']
    })
  })
})

describe('the list in Settings', () => {
  it('adds blocks found in the script, once, A to Z', () => {
    const kept: BlockedSender[] = [
      { value: 'zed@b.example', account: '1', where: 'sieve', at: 1 },
      { value: '@a.example', account: 'ms:1', where: 'graph', ruleId: 'r', at: 2 }
    ]
    expect(allBlocked(kept, ['zed@b.example', 'amy@c.example']).map((b) => b.value)).toEqual([
      '@a.example',
      'amy@c.example',
      'zed@b.example'
    ])
  })
})
