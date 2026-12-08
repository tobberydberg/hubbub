import { describe, expect, it } from 'vitest'
import {
  fromKept,
  keptCompose,
  readKeptNotes,
  retryDelay,
  saveStatus,
  worthKeeping,
  writtenPrint,
  type WrittenParts
} from './mail-draft'

const parts = (more: Partial<WrittenParts> = {}): WrittenParts => ({
  to: [{ email: 'anna@example.test' }],
  cc: [],
  bcc: [],
  subject: 'Re: Minutes',
  text: 'Hello\n\n-- \nAlice',
  attachments: [],
  ...more
})

describe('whether a message being written is worth keeping', () => {
  it('is when something was written since it opened', () => {
    const start = writtenPrint(parts())
    expect(worthKeeping({ ...parts(), saved: 'changed' }, start)).toBe(false)
    expect(worthKeeping({ ...parts({ text: 'Hello there\n\n-- \nAlice' }), saved: 'changed' }, start)).toBe(
      true
    )
    expect(worthKeeping({ ...parts({ subject: 'Other' }), saved: 'changed' }, start)).toBe(true)
    expect(worthKeeping({ ...parts({ cc: [{ email: 'ben@example.test' }] }), saved: 'changed' }, start)).toBe(
      true
    )
    expect(worthKeeping({ ...parts({ attachments: [{ name: 'a.pdf' }] }), saved: 'changed' }, start)).toBe(
      true
    )
  })

  it('isn’t for a line break more or less, or other case in an address', () => {
    const start = writtenPrint(parts())
    const same = parts({ text: 'Hello\n\n\n-- \nAlice\n', to: [{ email: 'Anna@Example.test' }] })
    expect(worthKeeping({ ...same, saved: 'changed' }, start)).toBe(false)
  })

  it('isn’t when nothing was done in the composer', () => {
    expect(worthKeeping({ ...parts({ subject: 'Changed' }), saved: 'new' }, writtenPrint(parts()))).toBe(
      false
    )
  })

  it('always is for a draft (saved, or opened from Drafts)', () => {
    expect(worthKeeping({ ...parts(), saved: 'new', draft: { kind: 'nextcloud', id: 1 } })).toBe(true)
    expect(worthKeeping({ ...parts(), saved: 'saved', replaces: {} }, writtenPrint(parts()))).toBe(true)
  })

  it('without a start, is when anything is written at all', () => {
    const empty = parts({ to: [], subject: '', text: ' ' })
    expect(worthKeeping({ ...empty, saved: 'changed' })).toBe(false)
    expect(worthKeeping({ ...empty, text: 'x', saved: 'changed' })).toBe(true)
    expect(worthKeeping({ ...empty, links: [{ url: 'https://x' }], saved: 'changed' })).toBe(true)
  })
})

describe('what the composer says about saving', () => {
  it('says saving, saved at a time, or retrying', () => {
    expect(saveStatus({ saved: 'new' })).toEqual({ kind: 'none' })
    expect(saveStatus({ saved: 'saving' })).toEqual({ kind: 'saving' })
    expect(saveStatus({ saved: 'failed' })).toEqual({ kind: 'retrying' })
    expect(saveStatus({ saved: 'saved', draft: {}, savedAt: 5 })).toEqual({ kind: 'saved', at: 5 })
    expect(saveStatus({ saved: 'saved', draft: {} })).toEqual({ kind: 'saved' })
    // Sent back unsaved, or nothing to save
    expect(saveStatus({ saved: 'saved' })).toEqual({ kind: 'none' })
  })

  it('keeps the time of the last save while more is written', () => {
    expect(saveStatus({ saved: 'changed', draft: {}, savedAt: 5 })).toEqual({ kind: 'saved', at: 5 })
    expect(saveStatus({ saved: 'changed' })).toEqual({ kind: 'unsaved' })
  })

  it('waits longer after each failed save, up to two minutes', () => {
    expect([1, 2, 3, 4, 5, 9].map(retryDelay)).toEqual([10_000, 20_000, 40_000, 80_000, 120_000, 120_000])
  })
})

describe('keeping it on this computer', () => {
  const compose = {
    id: 'c1',
    accountId: 'acc',
    to: [{ email: 'anna@example.test' }],
    startHtml: '<p>Hi</p>',
    text: 'Hi',
    sending: true,
    progress: { sent: 1, total: 2 },
    saved: 'saving' as const,
    minimized: false,
    attachments: [
      {
        uid: 'u1',
        kind: 'file' as const,
        name: 'a.txt',
        type: 'text/plain',
        data: new Uint8Array([1, 2, 255])
      },
      { uid: 'u2', kind: 'nextcloud' as const, name: 'b.pdf', type: 'application/pdf', path: '/b.pdf' }
    ]
  }

  it('keeps it as text, and reads it back as it was, put aside', () => {
    const kept = JSON.parse(JSON.stringify(keptCompose(compose)))
    expect(kept).toMatchObject({ sending: false, saved: 'changed' })
    expect(kept.progress).toBeUndefined()
    const back = fromKept<typeof compose>(kept)!
    expect(back).toMatchObject({ id: 'c1', startHtml: '<p>Hi</p>', minimized: true, sending: false })
    expect([...(back.attachments[0] as { data: Uint8Array }).data]).toEqual([1, 2, 255])
    expect(back.attachments[1]).toEqual(compose.attachments[1])
  })

  it('keeps a save that went through as saved', () => {
    expect(keptCompose({ ...compose, saved: 'saved' }).saved).toBe('saved')
    expect(keptCompose({ ...compose, saved: 'failed' }).saved).toBe('changed')
  })

  it('reads nothing from what isn’t a message being written', () => {
    for (const x of [null, 'text', { id: 1 }, { id: 'a', accountId: 'b', startHtml: '', text: '' }])
      expect(fromKept(x)).toBeNull()
  })

  it('reads the list of messages kept, leaving out what isn’t one', () => {
    expect(readKeptNotes('[{"accountId":"a","id":"1"},{"id":2},null]')).toEqual([{ accountId: 'a', id: '1' }])
    expect(readKeptNotes('{"a":1}')).toEqual([])
    expect(readKeptNotes('not json')).toEqual([])
    expect(readKeptNotes(null)).toEqual([])
  })
})
