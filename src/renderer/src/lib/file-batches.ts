import type { ChatMessage } from '@shared/talk-types'

// Files sent together, with the text, show as one message, as in Mattermost. Talk makes each shared
// file a message of its own (the text goes with the last one, as a caption), so Hubbub marks the files of
// one sending in their reference ids, which every client receives, and puts them back together. Other
// Talk clients show them one by one.

const MARK = /^hbfiles-([0-9a-f]{16})-(\d+)-(\d+)-/
/** Messages of one sending more apart than this aren't put together (a slow server, a retry) */
const WINDOW_SECONDS = 120

const hex = (bytes: number): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('')

/** Reference ids for `n` files sent together: the same batch, each its place in it, 64 characters
 *  (as long as Talk keeps) */
export function batchReferenceIds(n: number): string[] {
  const batch = hex(8)
  return Array.from({ length: n }, (_, i) => {
    const head = `hbfiles-${batch}-${i + 1}-${n}-`
    return head + hex(32).slice(0, 64 - head.length)
  })
}

/** The sending a message's files were part of, from its reference id */
export function batchOf(
  referenceId: string | undefined
): { id: string; index: number; count: number } | null {
  const m = referenceId ? MARK.exec(referenceId) : null
  return m ? { id: m[1], index: Number(m[2]), count: Number(m[3]) } : null
}

export interface PostItem {
  /** The message to show (of files sent together, the last, which has the text) */
  msg: ChatMessage
  /** Files sent together: all of their messages, in order */
  group?: ChatMessage[]
}

/** The messages as they show: files sent together, one after the other, as one */
export function groupFileBatches(messages: ChatMessage[]): PostItem[] {
  const items: PostItem[] = []
  let open: { batch: string; first: ChatMessage; group: ChatMessage[] } | null = null
  for (const m of messages) {
    const batch = m.messageType === 'comment_deleted' || m.systemMessage ? null : batchOf(m.referenceId)
    if (
      batch &&
      open &&
      open.batch === batch.id &&
      open.first.actorType === m.actorType &&
      open.first.actorId === m.actorId &&
      m.timestamp - open.first.timestamp <= WINDOW_SECONDS
    ) {
      open.group.push(m)
      items[items.length - 1] = { msg: m, group: open.group }
      continue
    }
    open = batch && batch.count > 1 ? { batch: batch.id, first: m, group: [m] } : null
    items.push({ msg: m })
  }
  return items
}
