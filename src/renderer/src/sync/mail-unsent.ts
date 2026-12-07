import type { MailSummary } from '@shared/mail'
import type { MailBackendKind, Sending } from '@renderer/api/mail'
import { readSending, storeSending, type StoredSending } from '@renderer/lib/mail-outbox'
import {
  readNotes,
  withNote,
  withoutNote,
  type UnsentNote,
  type UnsentState
} from '@renderer/lib/mail-unsent'
import { settledAttachments } from './mail-outbox'
import { cacheGet, cacheRemove } from './offline'

// Messages between "Send" and the server having them, kept on this computer so that quitting Hubbub in
// that moment doesn't lose them (see lib/mail-unsent.ts). The message is kept with the Outbox's; how far
// it got is a small note beside it, which can be changed at once, also while Hubbub is closing.

const NOTES = 'hubbub-mail-unsent'
const BUCKET = 'outbox'
const key = (id: string): string => `unsent-${id}`

/** What's done once it's sent, kept with the message */
export interface UnsentExtra {
  answers?: MailSummary
  forwards?: MailSummary[]
  replaces?: MailSummary
}

export interface Unsent {
  kind: MailBackendKind
  sendAt?: number
  mail: StoredSending
  extra: UnsentExtra
}

function notes(): UnsentNote[] {
  try {
    return readNotes(localStorage.getItem(NOTES))
  } catch {
    return []
  }
}

function setNotes(list: UnsentNote[]): void {
  try {
    if (list.length) localStorage.setItem(NOTES, JSON.stringify(list))
    else localStorage.removeItem(NOTES)
  } catch {
    // Without: it then lives only as long as the window does, as before
  }
}

/** The messages this run of Hubbub looks after (an earlier run's are picked up once, see leftUnsent) */
const mine = new Set<string>()
/** Those that are where they belong now */
const done = new Set<string>()

/**
 * Keeps a message that's about to be sent. It's noted at once (so the note is there even when Hubbub
 * quits the next moment); the message itself follows. false when it couldn't be kept (too large).
 */
export async function keepUnsent(
  accountId: string,
  id: string,
  kind: MailBackendKind,
  mail: Sending,
  extra: UnsentExtra,
  sendAt?: number
): Promise<boolean> {
  mine.add(id)
  // Sent again after it had come back: on its way out once more
  done.delete(id)
  setNotes(withNote(notes(), { accountId, id, state: 'waiting' }))
  try {
    const stored = storeSending({ ...mail, attachments: await settledAttachments(mail.attachments) })
    const unsent: Unsent = { kind, ...(sendAt ? { sendAt } : {}), mail: stored, extra }
    const ok = await window.hubbub.offline.put(accountId, BUCKET, key(id), unsent)
    // Sent, queued or taken back before it was written
    if (done.has(id)) await cacheRemove(accountId, BUCKET, key(id))
    else if (!ok) setNotes(withoutNote(notes(), id))
    return ok && !done.has(id)
  } catch {
    if (!done.has(id)) setNotes(withoutNote(notes(), id))
    return false
  }
}

/** Notes how far a kept message got */
export function markUnsent(accountId: string, id: string, state: UnsentState): void {
  if (done.has(id) || !notes().some((n) => n.id === id)) return
  setNotes(withNote(notes(), { accountId, id, state }))
}

/** The message is where it belongs now (sent, in the Outbox, or back in the composer): no longer kept here */
export function dropUnsent(accountId: string, id: string): void {
  done.add(id)
  setNotes(withoutNote(notes(), id))
  void cacheRemove(accountId, BUCKET, key(id))
}

/**
 * The messages an earlier run of Hubbub left on their way out for this server, each with how far it
 * got. Each is given out once: whoever asks looks after it from here (and drops it when it's settled).
 */
export async function leftUnsent(
  accountId: string
): Promise<{ id: string; state: UnsentState; unsent: Unsent; sending: Sending }[]> {
  const out: { id: string; state: UnsentState; unsent: Unsent; sending: Sending }[] = []
  for (const n of notes().filter((x) => x.accountId === accountId && !mine.has(x.id))) {
    mine.add(n.id)
    const unsent = await cacheGet<Unsent>(accountId, BUCKET, key(n.id))
    if (!unsent?.mail) {
      // Hubbub quit before the message itself was written
      setNotes(withoutNote(notes(), n.id))
      continue
    }
    out.push({ id: n.id, state: n.state, unsent, sending: readSending<Sending>(unsent.mail) })
  }
  return out
}
