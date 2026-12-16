import { describe, expect, it } from 'vitest'
import { rulesFor, sendersOf, withoutSenders } from './contact-rules'
import type { MailRule } from './sieve-rules'

const rule = (id: string, extra: Partial<MailRule> = {}): MailRule => ({
  id,
  name: id,
  enabled: true,
  match: 'all',
  conditions: [],
  actions: [{ type: 'move', folder: 'Customers' }],
  stop: false,
  ...extra
})
const from = (...values: string[]) => ({ field: 'from' as const, op: 'is' as const, values })

const customers = rule('customers', {
  conditions: [from('Anna@Example.com', 'bo@example.com', 'cy@example.com')]
})
const onlyAnna = rule('important', { conditions: [from('anna@example.com')] })
const annaAndSubject = rule('reports', {
  conditions: [from('anna@example.com'), { field: 'subject', op: 'contains', values: ['report'] }]
})
const notAnna = rule('not-anna', { conditions: [{ ...from('anna@example.com'), not: true }] })
const other = rule('other', { conditions: [from('dan@example.com')] })

describe('rulesFor', () => {
  it('finds the rules naming one of the addresses as a sender, in any case', () => {
    const rules = [customers, onlyAnna, annaAndSubject, notAnna, other]
    expect(rulesFor(rules, ['anna@example.com', 'anna@home.example']).map((r) => r.id)).toEqual([
      'customers',
      'important',
      'reports'
    ])
    expect(rulesFor(rules, [])).toEqual([])
  })
})

describe('sendersOf', () => {
  it('says which of the addresses are in it, and how many others', () => {
    expect(sendersOf(customers, ['anna@example.com'])).toEqual({ theirs: ['Anna@Example.com'], others: 2 })
    expect(sendersOf(onlyAnna, ['anna@example.com'])).toEqual({ theirs: ['anna@example.com'], others: 0 })
  })
})

describe('withoutSenders', () => {
  it('takes the addresses out, keeping the other senders', () => {
    expect(withoutSenders(customers, ['anna@example.com'])?.conditions).toEqual([
      from('bo@example.com', 'cy@example.com')
    ])
  })

  it('is null when no sender would be left, so the rule would catch more mail', () => {
    expect(withoutSenders(onlyAnna, ['anna@example.com'])).toBeNull()
    // "All of" sender and subject: without the sender, all mail about reports
    expect(withoutSenders(annaAndSubject, ['anna@example.com'])).toBeNull()
  })

  it('drops the sender from an "any of" rule that has other conditions', () => {
    const any = { ...annaAndSubject, match: 'any' as const }
    expect(withoutSenders(any, ['anna@example.com'])?.conditions).toEqual([
      { field: 'subject', op: 'contains', values: ['report'] }
    ])
  })
})
