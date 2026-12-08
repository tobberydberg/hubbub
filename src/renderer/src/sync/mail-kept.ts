import { fromKept, keptCompose, readKeptNotes, type KeptNote } from '@renderer/lib/mail-draft'
import type { Compose } from '@renderer/store/mail'
import { cacheGet, cacheRemove } from './offline'

// The messages being written (in the composer, and those put aside) are kept on this computer as they
// are written, so that quitting Hubbub, or it closing unexpectedly, loses nothing that was typed: when Mail
// starts again they come back, put aside, to take up. They're kept with the Outbox's messages (which aren't
// dropped to make room); a short list in the window's storage says which there are.

const NOTES = 'hubbub-mail-writing'
const BUCKET = 'outbox'
const key = (id: string): string => `writing-${id}`

/** What was last kept of each message, by id: kept again only when it changed */
const kept = new Map<string, { accountId: string; print: string }>()
/** Messages an earlier run of Hubbub left, not taken up yet (their server's Mail hasn't started) */
const left = new Map<string, KeptNote>()
let started = false

function notes(): KeptNote[] {
  try {
    return readKeptNotes(localStorage.getItem(NOTES))
  } catch {
    return []
  }
}

function setNotes(list: KeptNote[]): void {
  try {
    if (list.length) localStorage.setItem(NOTES, JSON.stringify(list))
    else localStorage.removeItem(NOTES)
  } catch {
    // Without: they're kept all the same, but not found again after a restart
  }
}

function start(): void {
  if (started) return
  started = true
  for (const n of notes()) left.set(n.id, n)
}

/**
 * Keeps the messages being written as they are now (the composer's with what its editor holds), and lets
 * go of those no longer being written (sent, closed into Drafts, thrown away).
 */
export function keepWriting(list: Compose[]): void {
  start()
  const ids = new Set(list.map((c) => c.id))
  for (const [id, k] of kept)
    if (!ids.has(id)) {
      kept.delete(id)
      void cacheRemove(k.accountId, BUCKET, key(id))
    }
  setNotes([
    ...list.map((c) => ({ accountId: c.accountId, id: c.id })),
    ...[...left.values()].filter((n) => !ids.has(n.id))
  ])
  for (const c of list) {
    const value = keptCompose(c)
    const print = JSON.stringify(value)
    if (kept.get(c.id)?.print === print) continue
    kept.set(c.id, { accountId: c.accountId, print })
    void window.hubbub.offline.put(c.accountId, BUCKET, key(c.id), value).catch(() => {
      // Not kept this time: tried again with the next change
      kept.delete(c.id)
    })
  }
}

/** The messages an earlier run of Hubbub left being written on this server, each given out once */
export async function leftWriting(accountId: string): Promise<Compose[]> {
  start()
  const out: Compose[] = []
  for (const n of [...left.values()].filter((x) => x.accountId === accountId)) {
    left.delete(n.id)
    const c = fromKept<Compose>(await cacheGet(accountId, BUCKET, key(n.id)))
    if (c) out.push(c)
    else void cacheRemove(accountId, BUCKET, key(n.id))
  }
  return out
}
