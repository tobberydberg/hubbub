import type { MailAddress, OutgoingAttachment } from '@shared/mail'
import { fromBase64, toBase64 } from './mail-outbox'

// A message being written is the user's own words, which are nowhere else until the draft is saved: what
// the composer holds is also kept on this computer (taken up again when Hubbub starts), whether it has
// anything worth asking about before it's thrown away, and what the composer says about saving.

export type SaveState = 'new' | 'saved' | 'saving' | 'changed' | 'failed'

/** What of a message being written tells whether anything was written */
export interface WrittenParts {
  to: MailAddress[]
  cc: MailAddress[]
  bcc: MailAddress[]
  subject: string
  /** The text as written (plain), with the signature and the quote */
  text: string
  attachments: { name: string }[]
  links?: { url: string }[]
}

/** A short print of what's written, to tell later whether anything was changed since */
export function writtenPrint(c: WrittenParts): string {
  const addresses = (list: MailAddress[]): string => list.map((a) => a.email.toLowerCase()).join(',')
  return JSON.stringify([
    addresses(c.to),
    addresses(c.cc),
    addresses(c.bcc),
    c.subject.trim(),
    // Only what can be seen counts: a line break more or less at the end isn't writing
    c.text.replace(/\s+/g, ' ').trim(),
    c.attachments.map((a) => a.name),
    (c.links ?? []).map((l) => l.url)
  ])
}

/**
 * Whether throwing the message away loses something worth asking about: a draft saved before (it's in
 * Drafts), or anything written since the composer opened (`start` is the print it had then; without one,
 * anything written at all).
 */
export function worthKeeping(
  c: WrittenParts & { draft?: unknown; replaces?: unknown; saved?: SaveState },
  start?: string
): boolean {
  if (c.draft || c.replaces) return true
  // Nothing was done in the composer since it opened
  if (c.saved === 'new') return false
  if (start !== undefined) return writtenPrint(c) !== start
  return (
    [...c.to, ...c.cc, ...c.bcc].length > 0 ||
    !!c.subject.trim() ||
    !!c.text.trim() ||
    c.attachments.length > 0 ||
    !!c.links?.length
  )
}

/** What the composer says about the draft: nothing yet, saving, saved (at a time), or trying again */
export type SaveStatus =
  | { kind: 'none' }
  | { kind: 'saving' }
  | { kind: 'saved'; at?: number }
  | { kind: 'retrying' }
  | { kind: 'unsaved' }

export function saveStatus(c: { saved: SaveState; draft?: unknown; savedAt?: number }): SaveStatus {
  switch (c.saved) {
    case 'saving':
      return { kind: 'saving' }
    case 'failed':
      return { kind: 'retrying' }
    case 'saved':
      return c.draft ? { kind: 'saved', ...(c.savedAt ? { at: c.savedAt } : {}) } : { kind: 'none' }
    case 'changed':
      // Written on since the last save: the time of that one still holds for what it had
      return c.draft && c.savedAt ? { kind: 'saved', at: c.savedAt } : { kind: 'unsaved' }
    default:
      return { kind: 'none' }
  }
}

/** How long to wait before trying to save a draft again, after `tries` failed tries */
export const retryDelay = (tries: number): number => Math.min(120_000, 10_000 * 2 ** Math.max(0, tries - 1))

// Kept on this computer

/** The list of messages being written that are kept (the messages themselves are kept beside it) */
export interface KeptNote {
  accountId: string
  id: string
}

export function readKeptNotes(text: string | null): KeptNote[] {
  try {
    const list = JSON.parse(text ?? '[]') as unknown
    return Array.isArray(list)
      ? list.filter(
          (n): n is KeptNote =>
            !!n && typeof (n as KeptNote).accountId === 'string' && typeof (n as KeptNote).id === 'string'
        )
      : []
  } catch {
    return []
  }
}

type StoredAttachment<A> = A extends { kind: 'file'; data: Uint8Array }
  ? Omit<A, 'data'> & { data: string }
  : A

/** A message being written as kept: its files from this computer as text */
export type KeptCompose<C> = Omit<C, 'attachments'> & {
  attachments: StoredAttachment<C extends { attachments: (infer A)[] } ? A : never>[]
}

/**
 * A message being written, to keep: as it is now, with the editor's text, and without what only means
 * something while this Hubbub runs (being sent, how far)
 */
export function keptCompose<
  C extends {
    attachments: (OutgoingAttachment & { uid: string; size?: number })[]
    sending: boolean
    progress?: unknown
    saved: SaveState
  }
>(c: C): KeptCompose<C> {
  const { progress: _p, ...rest } = c
  return {
    ...rest,
    sending: false,
    // A save going on when Hubbub quit may not have got there: saved again
    saved: c.saved === 'saving' || c.saved === 'failed' ? 'changed' : c.saved,
    attachments: c.attachments.map((a) => (a.kind === 'file' ? { ...a, data: toBase64(a.data) } : a))
  } as unknown as KeptCompose<C>
}

/** A message being written as it was kept, to write on again (nothing when it isn't readable) */
export function fromKept<C>(kept: unknown): C | null {
  const k = kept as {
    id?: unknown
    accountId?: unknown
    startHtml?: unknown
    text?: unknown
    attachments?: unknown
    to?: unknown
  } | null
  if (
    !k ||
    typeof k.id !== 'string' ||
    typeof k.accountId !== 'string' ||
    typeof k.startHtml !== 'string' ||
    typeof k.text !== 'string' ||
    !Array.isArray(k.attachments) ||
    !Array.isArray(k.to)
  )
    return null
  return {
    ...k,
    sending: false,
    minimized: true,
    attachments: (k.attachments as { kind: string; data?: unknown }[]).map((a) =>
      a.kind === 'file' && typeof a.data === 'string' ? { ...a, data: fromBase64(a.data) } : a
    )
  } as C
}
