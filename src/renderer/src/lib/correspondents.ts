import type { MailSender } from '@shared/ipc'
import type { MailAddress } from '@shared/mail'
import { fold } from './people'

// Everyone you've mailed with, for suggestions while typing addresses: who you wrote to and who wrote to
// you, how often and when last, from the mail Hubbub reads anyway. Kept on this computer only.

export interface Correspondent {
  /** Lower-case */
  email: string
  name?: string
  /** Messages between you, as far as Hubbub has seen them */
  count: number
  /** The latest, in milliseconds */
  last: number
  /** You wrote to them (else they only wrote to you) */
  wrote: boolean
}

export type CorrespondentIndex = Map<string, Correspondent>

/** Addresses nobody answers: no-reply, bounces, notifications */
const NO_REPLY =
  /^(no-?reply|do-?not-?reply|donotreply|mailer-daemon|postmaster|bounces?|notifications?|notify)([+._-].*)?@/i

export const isNoReply = (email: string): boolean => NO_REPLY.test(email)

/** The words each is found by (their name's and address's, folded), worked out once until it changes */
const words = new WeakMap<Correspondent, { name: string; own: string[]; domain: string[] }>()

/** A name worth showing: not the address again */
const nameOf = (name: string | undefined, email: string): string | undefined => {
  const n = name?.replace(/^["']|["']$/g, '').trim()
  return n && !n.includes('@') && n.toLowerCase() !== email ? n : undefined
}

function note(
  index: CorrespondentIndex,
  a: MailAddress,
  when: number,
  wrote: boolean,
  own: Set<string>
): boolean {
  const email = a.email.trim().toLowerCase()
  if (!email.includes('@') || own.has(email)) return false
  const name = nameOf(a.name, email)
  const c = index.get(email)
  if (!c) {
    index.set(email, { email, ...(name ? { name } : {}), count: 1, last: when, wrote })
    return true
  }
  let changed = false
  // Only a later message counts: the same one seen again (a list read again) doesn't
  if (when > c.last) {
    c.last = when
    c.count++
    if (name) c.name = name
    changed = true
  }
  if (name && !c.name) c.name = name
  // Found by its name as it is now
  if (name) words.delete(c)
  if (wrote && !c.wrote) {
    c.wrote = true
    changed = true
  }
  return changed
}

/**
 * Notes a message: from you, everyone it went to (you wrote to them); else whoever sent it. Whether the
 * index changed.
 */
export function noteMessage(
  index: CorrespondentIndex,
  m: { from: MailAddress[]; to: MailAddress[]; cc: MailAddress[]; bcc?: MailAddress[]; date: number },
  own: Set<string>
): boolean {
  const fromMe = m.from.some((f) => own.has(f.email.toLowerCase()))
  const people = fromMe ? [...m.to, ...m.cc, ...(m.bcc ?? [])] : m.from.slice(0, 1)
  let changed = false
  for (const p of people) changed = note(index, p, m.date, fromMe, own) || changed
  return changed
}

/** Notes a sender as a scan of your mail counted them (how many mails, the latest) */
export function noteSender(
  index: CorrespondentIndex,
  s: MailSender,
  own: Set<string>,
  wrote = false
): boolean {
  const email = s.address.trim().toLowerCase()
  if (!email.includes('@') || own.has(email)) return false
  const c = index.get(email)
  const name = nameOf(s.name, email)
  if (!c) {
    index.set(email, { email, ...(name ? { name } : {}), count: s.count, last: s.last, wrote })
    return true
  }
  const before = JSON.stringify(c)
  c.count = Math.max(c.count, s.count)
  if (s.last > c.last) {
    c.last = s.last
    if (name) c.name = name
  }
  if (name && !c.name) c.name = name
  c.wrote ||= wrote
  if (name) words.delete(c)
  return JSON.stringify(c) !== before
}

/** How much someone is mailed with: how often, worth less the longer ago (half after a month) */
export const weight = (c: Correspondent, now: number): number =>
  Math.log2(1 + c.count) * (30 / (30 + Math.max(0, now - c.last) / 86_400_000))

/** The index without the least mailed with, beyond `max` (those you wrote to are kept first) */
export function trimIndex(index: CorrespondentIndex, max: number, now: number): void {
  if (index.size <= max) return
  const keep = [...index.values()]
    .sort((a, b) => Number(b.wrote) - Number(a.wrote) || weight(b, now) - weight(a, now))
    .slice(0, max)
  index.clear()
  for (const c of keep) index.set(c.email, c)
}

/** The words someone is found by: their name's and their address's (folded) */
function wordsOf(c: Correspondent): { name: string; own: string[]; domain: string[] } {
  let w = words.get(c)
  if (!w) {
    const [local, domain = ''] = c.email.split('@')
    const name = fold(c.name ?? '')
    w = {
      name,
      own: [...name.split(/[\s.,'"()_-]+/), c.email, ...local.split(/[._+-]+/)].filter(Boolean),
      domain: domain.split('.').filter(Boolean)
    }
    words.set(c, w)
  }
  return w
}

/**
 * 3: a word of their name or address starts with what's typed; 2: a word of the address's domain does;
 * 1: it's somewhere in the name or address; 0: not found
 */
function matchOf(c: Correspondent, q: string): number {
  const w = wordsOf(c)
  if (w.own.some((x) => x.startsWith(q)) || w.name.startsWith(q)) return 3
  if (w.domain.some((x) => x.startsWith(q))) return 2
  return c.email.includes(q) || w.name.includes(q) ? 1 : 0
}

/**
 * People mailed with who match what's typed: word starts first, then those you wrote to, then how
 * often and how lately. Without your own addresses, no-reply ones and those in `exclude`.
 */
export function matchCorrespondents(
  index: Iterable<Correspondent>,
  query: string,
  opts: { own: Set<string>; exclude?: Set<string>; now: number; limit?: number }
): MailAddress[] {
  const q = fold(query.trim())
  if (!q) return []
  const found: { c: Correspondent; match: number; weight: number }[] = []
  for (const c of index) {
    if (opts.own.has(c.email) || opts.exclude?.has(c.email) || isNoReply(c.email)) continue
    const match = matchOf(c, q)
    if (match) found.push({ c, match, weight: weight(c, opts.now) })
  }
  return found
    .sort((a, b) => b.match - a.match || Number(b.c.wrote) - Number(a.c.wrote) || b.weight - a.weight)
    .slice(0, opts.limit ?? 8)
    .map(({ c }) => ({ email: c.email, ...(c.name ? { name: c.name } : {}) }))
}
