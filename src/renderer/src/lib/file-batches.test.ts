import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '@shared/talk-types'
import { batchOf, batchReferenceIds, groupFileBatches } from './file-batches'

let nextId = 1
const msg = (p: Partial<ChatMessage>): ChatMessage =>
  ({
    id: nextId++,
    token: 't',
    actorType: 'users',
    actorId: 'alice',
    actorDisplayName: 'Alice',
    timestamp: 1000,
    message: '{file}',
    messageParameters: [],
    messageType: 'comment',
    systemMessage: '',
    ...p
  }) as ChatMessage

describe('files sent together', () => {
  it('are marked in their reference ids', () => {
    const ids = batchReferenceIds(3)
    expect(ids).toHaveLength(3)
    for (const id of ids) expect(id).toHaveLength(64)
    expect(batchOf(ids[0])).toMatchObject({ index: 1, count: 3 })
    expect(batchOf(ids[2])).toMatchObject({ index: 3, count: 3, id: batchOf(ids[0])!.id })
    expect(batchOf(batchReferenceIds(2)[0])!.id).not.toBe(batchOf(ids[0])!.id)
    expect(batchOf('a'.repeat(64))).toBeNull()
    expect(batchOf(undefined)).toBeNull()
  })

  it('show as one message, with the last (which has the text)', () => {
    const [r1, r2, r3] = batchReferenceIds(3)
    const before = msg({ message: 'hello' })
    const files = [
      msg({ referenceId: r1 }),
      msg({ referenceId: r2, timestamp: 1001 }),
      msg({ referenceId: r3, timestamp: 1002, message: 'Look' })
    ]
    const items = groupFileBatches([before, ...files, msg({ message: 'after' })])
    expect(items).toHaveLength(3)
    expect(items[1].msg).toBe(files[2])
    expect(items[1].group).toEqual(files)
  })

  it('only when one after the other, by the same person', () => {
    const [r1, r2] = batchReferenceIds(2)
    const between = groupFileBatches([
      msg({ referenceId: r1 }),
      msg({ message: 'in between', actorId: 'bob' }),
      msg({ referenceId: r2 })
    ])
    expect(between.map((i) => i.group)).toEqual([undefined, undefined, undefined])
    const other = groupFileBatches([msg({ referenceId: r1 }), msg({ referenceId: r2, actorId: 'bob' })])
    expect(other).toHaveLength(2)
  })

  it('leave deleted ones and other sendings apart', () => {
    const [a1, a2] = batchReferenceIds(2)
    const [b1, b2] = batchReferenceIds(2)
    const items = groupFileBatches([
      msg({ referenceId: a1 }),
      msg({ referenceId: a2, messageType: 'comment_deleted' }),
      msg({ referenceId: b1 }),
      msg({ referenceId: b2 })
    ])
    expect(items.map((i) => i.group?.length ?? 1)).toEqual([1, 1, 2])
  })
})
