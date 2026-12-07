// Changes made without a connection, in the order they were made, until they can be sent: read and
// starred mail, moved and deleted mail, events, tasks and notes. Changes to the same thing are folded
// together as they're made (an edit to something made offline is part of making it; something made and
// deleted offline never reaches the server), and sent one by one when the connection is back.

/** What a change does to its target, which decides how it folds into earlier changes to it */
export type ChangeOp = 'create' | 'update' | 'delete' | 'flag' | 'move'

export interface PendingChange<D = unknown> {
  id: string
  /** What it changes ("task:<href>", "note:<id>", "event:<href>", "mail:<keys>"), to fold changes together */
  target: string
  /** Which part sends it, and how ("mail.flags", "task.put", …) */
  kind: string
  op: ChangeOp
  /** ms */
  at: number
  /** For people: "Marked 2 messages as read" */
  label: string
  /** The version it was made to (an ETag): kept from the first change when they're folded together */
  base?: string | null
  /** Changes in different lanes don't wait for each other (mail from a mail server, and Nextcloud) */
  lane?: string
  /** Tried and not made, kept to try again by hand (a message in the Outbox): why */
  error?: string
  data: D
}

/**
 * How sending a change went: done, already so on the server (gone), or not made, and why: dropped, or
 * (`held`) kept with the reason until tried again by hand
 */
export type ReplayOutcome = 'done' | 'gone' | { conflict: string } | { failed: string } | { held: string }

export interface ReplayProblem {
  change: PendingChange
  kind: 'conflict' | 'failed' | 'held'
  text: string
}

/** How the queue is kept on this computer; a number so a later Hubbub can tell what it reads */
export const QUEUE_VERSION = 1

export interface KeptQueue {
  v: number
  changes: PendingChange[]
}

export const keptQueue = (changes: PendingChange[]): KeptQueue => ({ v: QUEUE_VERSION, changes })

const OPS: ChangeOp[] = ['create', 'update', 'delete', 'flag', 'move']

/**
 * The changes in a queue as it was kept: by this version, by the one before it (a bare list), or by a
 * later one (what it has that this one knows is read; a change this one can't make sense of is left out
 * rather than breaking the rest). Nothing kept, or nothing readable: no changes.
 */
export function readQueue(kept: unknown): PendingChange[] {
  const list = Array.isArray(kept)
    ? kept
    : kept && typeof kept === 'object' && Array.isArray((kept as { changes?: unknown }).changes)
      ? (kept as { changes: unknown[] }).changes
      : []
  return list.filter((c): c is PendingChange => {
    const x = c as Partial<PendingChange> | null
    return (
      !!x &&
      typeof x === 'object' &&
      typeof x.id === 'string' &&
      typeof x.target === 'string' &&
      typeof x.kind === 'string' &&
      OPS.includes(x.op as ChangeOp) &&
      'data' in x
    )
  })
}

/** Folds a later change's data into an earlier one's to the same target (both updates, or create then update) */
export type Fold = (earlier: unknown, later: unknown) => unknown

/**
 * Adds a change to the queue, folded together with earlier changes to the same target:
 * - an update to something made offline becomes part of making it, and updates fold into one update;
 * - deleting something made offline takes both away; deleting something changed offline drops the
 *   changes (the delete keeps the version they were made to);
 * - a flag change replaces an earlier one of the same flags on the same messages.
 */
export function addChange(queue: PendingChange[], next: PendingChange, fold?: Fold): PendingChange[] {
  const same = queue.filter((c) => c.target === next.target)
  if (!same.length) return [...queue, next]

  if (next.op === 'delete') {
    if (same.some((c) => c.op === 'create')) return queue.filter((c) => c.target !== next.target)
    const updates = same.filter((c) => c.op === 'update')
    const base = updates.length && updates[0].base !== undefined ? updates[0].base : next.base
    return [...queue.filter((c) => !(c.target === next.target && c.op === 'update')), { ...next, base }]
  }

  if (next.op === 'update') {
    const last = same[same.length - 1]
    if ((last.op === 'create' || last.op === 'update') && last.kind === next.kind) {
      const merged: PendingChange = {
        ...last,
        label: last.op === 'create' ? last.label : next.label,
        at: next.at,
        data: fold ? fold(last.data, next.data) : next.data
      }
      return queue.map((c) => (c === last ? merged : c))
    }
  }

  if (next.op === 'flag') {
    const keys = flagKeys(next.data)
    const earlier = same.find((c) => c.op === 'flag' && c.kind === next.kind && flagKeys(c.data) === keys)
    // Not past a move of the same messages, which the earlier change has to come before
    const moved = earlier && same.some((c) => c.op === 'move' && queue.indexOf(c) > queue.indexOf(earlier))
    if (earlier && !moved) return [...queue.filter((c) => c !== earlier), next]
  }

  return [...queue, next]
}

/** Which flags a flag change sets, to know when a later one replaces it */
function flagKeys(data: unknown): string {
  const change = (data as { change?: Record<string, unknown> } | null)?.change
  return change ? Object.keys(change).sort().join(',') : ''
}

/** Takes a change out (undone before it was sent) */
export const withoutChange = (queue: PendingChange[], id: string): PendingChange[] =>
  queue.filter((c) => c.id !== id)

/**
 * Sends the changes in order. A change that can't reach the server stops the replay there: it and those
 * after it stay for the next time. One the server takes, or finds already so (a message that's gone), is
 * done; one it refuses, or that clashes with a change made elsewhere meanwhile, is dropped and reported,
 * and so are later changes to the same target, which built on it. One held (a message that couldn't be
 * sent) stays where it is with its reason, and is passed over until it's tried again by hand; later
 * changes to the same target wait behind it.
 */
export async function replayChanges(
  queue: PendingChange[],
  run: (change: PendingChange) => Promise<ReplayOutcome>,
  opts: {
    isConnectionError: (err: unknown) => boolean
    /** After each change: what's left, to keep */
    onProgress?: (remaining: PendingChange[]) => void | Promise<void>
  }
): Promise<{ remaining: PendingChange[]; problems: ReplayProblem[]; sent: number }> {
  const problems: ReplayProblem[] = []
  const skipped = new Set<string>()
  /** Targets with a held change: later changes to them wait with it */
  const waiting = new Set<string>()
  /** Held ones, which stay */
  const held: PendingChange[] = []
  let remaining = queue.slice()
  let sent = 0
  while (remaining.length) {
    const change = remaining[0]
    if (change.error || waiting.has(change.target) || skipped.has(change.target)) {
      if (change.error || waiting.has(change.target)) {
        held.push(change)
        waiting.add(change.target)
      }
      remaining = remaining.slice(1)
      await opts.onProgress?.([...held, ...remaining])
      continue
    }
    let outcome: ReplayOutcome
    try {
      outcome = await run(change)
    } catch (err) {
      if (opts.isConnectionError(err)) break
      outcome = { failed: err instanceof Error ? err.message : String(err) }
    }
    if (outcome === 'done' || outcome === 'gone') sent++
    else if ('held' in outcome) {
      problems.push({ change, kind: 'held', text: outcome.held })
      held.push({ ...change, error: outcome.held })
      waiting.add(change.target)
    } else {
      const kind = 'conflict' in outcome ? 'conflict' : 'failed'
      problems.push({ change, kind, text: 'conflict' in outcome ? outcome.conflict : outcome.failed })
      skipped.add(change.target)
    }
    remaining = remaining.slice(1)
    await opts.onProgress?.([...held, ...remaining])
  }
  return { remaining: [...held, ...remaining], problems, sent }
}

/** A short id for a change */
export const changeId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
