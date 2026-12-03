import type { MailSender } from '@shared/ipc'
import type { MailAddress, MailSummary } from '@shared/mail'
import {
  matchCorrespondents,
  noteMessage,
  noteSender,
  trimIndex,
  type Correspondent,
  type CorrespondentIndex
} from '@renderer/lib/correspondents'
import { inboxSenders } from './contact-suggestions'
import { backendOf, ownAddresses } from './mail'

// Everyone you've mailed with, for To, Cc and Bcc: kept on this computer for each server, from the mail
// Hubbub reads anyway (lists, conversations, what you send), and once a week from who wrote to you in the
// last half year and who you wrote to (Sent). Looked up in memory while typing.

const MAX = 3000
const RESCAN = 7 * 86_400_000
const SENT_PAGES = 6
const SENT_DAYS = 180

interface Stored {
  /** When the mail was last read through for it */
  scanned: number
  people: Correspondent[]
}

const storeKey = (accountId: string): string => `hubbub-correspondents:${accountId}`
const indexes = new Map<string, { index: CorrespondentIndex; scanned: number }>()
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const scanning = new Set<string>()

function indexOf(accountId: string): { index: CorrespondentIndex; scanned: number } {
  let entry = indexes.get(accountId)
  if (!entry) {
    let stored: Stored | null = null
    try {
      stored = JSON.parse(localStorage.getItem(storeKey(accountId)) ?? 'null') as Stored | null
    } catch {
      // Unreadable: started again
    }
    entry = {
      index: new Map((stored?.people ?? []).map((c) => [c.email, c])),
      scanned: stored?.scanned ?? 0
    }
    indexes.set(accountId, entry)
  }
  return entry
}

/** Kept a moment after the last change */
function saveSoon(accountId: string): void {
  clearTimeout(timers.get(accountId))
  timers.set(
    accountId,
    setTimeout(() => {
      const { index, scanned } = indexOf(accountId)
      trimIndex(index, MAX, Date.now())
      try {
        const stored: Stored = { scanned, people: [...index.values()] }
        localStorage.setItem(storeKey(accountId), JSON.stringify(stored))
      } catch {
        // Storage full or off: kept in memory until Hubbub restarts
      }
    }, 3000)
  )
}

/** Messages Hubbub has read (a page of a folder, a conversation) */
export function noteMail(accountId: string, messages: MailSummary[]): void {
  if (!messages.length) return
  const own = ownAddresses(accountId)
  const { index } = indexOf(accountId)
  let changed = false
  for (const m of messages) if (!m.draft) changed = noteMessage(index, m, own) || changed
  if (changed) saveSoon(accountId)
}

/** A message you sent */
export function noteSent(accountId: string, to: MailAddress[]): void {
  const own = ownAddresses(accountId)
  const from = [...own][0]
  if (!from) return
  if (noteMessage(indexOf(accountId).index, { from: [{ email: from }], to, cc: [], date: Date.now() }, own))
    saveSoon(accountId)
}

/** People mailed with who match what's typed, best first; never asks the server */
export function correspondentsFor(accountId: string, query: string, exclude: Set<string>): MailAddress[] {
  return matchCorrespondents(indexOf(accountId).index.values(), query, {
    own: ownAddresses(accountId),
    exclude,
    now: Date.now()
  })
}

/**
 * Reads through your mail for it, in the background, at most once a week: who wrote to you in the last
 * half year (as suggested contacts reads them), and who you wrote to (the first pages of Sent)
 */
export async function scanCorrespondents(accountId: string): Promise<void> {
  const entry = indexOf(accountId)
  if (scanning.has(accountId) || Date.now() - entry.scanned < RESCAN) return
  scanning.add(accountId)
  try {
    const own = ownAddresses(accountId)
    const { senders, own: theirs } = await inboxSenders(accountId)
    for (const a of theirs) if (a) own.add(a.toLowerCase())
    // Each sender once, with how many mails and the latest
    const merged = new Map<string, MailSender>()
    for (const s of senders) {
      const k = s.address.toLowerCase()
      const m = merged.get(k)
      if (!m) merged.set(k, { ...s })
      else {
        m.count += s.count
        if (s.last > m.last) Object.assign(m, { last: s.last, name: s.name || m.name })
      }
    }
    for (const s of merged.values()) noteSender(entry.index, s, own)
    const backend = backendOf(accountId)
    const since = Date.now() - SENT_DAYS * 86_400_000
    for (const acc of await backend.accounts()) {
      const sent = (await backend.folders(acc.id)).find((f) => f.role === 'sent')
      let cursor: string | undefined
      for (let page = 0; sent && page < SENT_PAGES; page++) {
        const r = await backend.list(sent, cursor, null)
        for (const m of r.messages) noteMessage(entry.index, m, own)
        cursor = r.next
        if (!cursor || !r.messages.length || r.messages[r.messages.length - 1].date < since) break
      }
    }
    entry.scanned = Date.now()
    saveSoon(accountId)
  } catch {
    // Tried again next time Mail starts
  } finally {
    scanning.delete(accountId)
  }
}
