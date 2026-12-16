import type { MailRule, RuleCondition } from './sieve-rules'

// A contact's mail rules: the rules whose sender (From) names one of the contact's addresses, and taking
// the contact out of one. A rule that would be left matching more mail than before without them (no
// sender left) isn't changed: it's for deleting, after asking.

const lower = (list: string[]): Set<string> =>
  new Set(list.map((a) => a.trim().toLowerCase()).filter(Boolean))

/** A condition naming senders: From is / contains these (not "is not") */
const sendersCondition = (c: RuleCondition): boolean =>
  c.field === 'from' && !c.not && (c.op === 'is' || c.op === 'contains')

/** The rules that name one of these addresses as a sender */
export function rulesFor(rules: MailRule[], addresses: string[]): MailRule[] {
  const mine = lower(addresses)
  if (!mine.size) return []
  return rules.filter((r) =>
    r.conditions.some((c) => sendersCondition(c) && c.values.some((v) => mine.has(v.trim().toLowerCase())))
  )
}

/** The rule's senders: those of the contact's addresses in it, and how many others */
export function sendersOf(rule: MailRule, addresses: string[]): { theirs: string[]; others: number } {
  const mine = lower(addresses)
  const all = rule.conditions.filter(sendersCondition).flatMap((c) => c.values)
  const theirs = [...new Set(all.filter((v) => mine.has(v.trim().toLowerCase())))]
  const others = new Set(all.map((v) => v.trim().toLowerCase()).filter((v) => v && !mine.has(v))).size
  return { theirs, others }
}

/**
 * The rule without these addresses among its senders; null when that would leave it for more mail than
 * before (its senders were all theirs, and nothing else keeps it to less): it's to be deleted instead
 */
export function withoutSenders(rule: MailRule, addresses: string[]): MailRule | null {
  const mine = lower(addresses)
  let emptied = false
  const conditions: RuleCondition[] = []
  for (const c of rule.conditions) {
    if (!sendersCondition(c)) {
      conditions.push(c)
      continue
    }
    const values = c.values.filter((v) => !mine.has(v.trim().toLowerCase()))
    if (values.length) conditions.push({ ...c, values })
    else emptied = true
  }
  // "All of": a condition gone lets more mail through. "Any of": it only lets less, while one is left
  if (emptied && (rule.match === 'all' || !conditions.length)) return null
  return { ...rule, conditions }
}
