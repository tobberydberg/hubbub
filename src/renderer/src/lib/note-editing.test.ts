import { describe, expect, it } from 'vitest'
import { afterSave, typingBase, type Typed } from './note-editing'

const a: Typed = { id: 1, content: 'Note A, typed', base: 'etag-a' }

describe('typingBase', () => {
  it('is the version open for a note not typed in yet', () => {
    expect(typingBase(undefined, 2, 'etag-b')).toBe('etag-b')
  })

  it('stays the version the note’s own typing started on', () => {
    expect(typingBase(a, 1, 'etag-a2')).toBe('etag-a')
  })

  it('is never another note’s version (its text still waiting after a failed save)', () => {
    expect(typingBase(a, 2, 'etag-b')).toBe('etag-b')
  })
})

describe('afterSave', () => {
  it('has nothing waiting when nothing was typed meanwhile', () => {
    expect(afterSave(a, a, 'etag-a2')).toEqual({ waiting: undefined, done: true })
    expect(afterSave(undefined, a, 'etag-a2')).toEqual({ waiting: undefined, done: true })
  })

  it('saves what was typed meanwhile next, over the version just saved', () => {
    const more = { ...a, content: 'Note A, typed on' }
    expect(afterSave(more, a, 'etag-a2')).toEqual({ waiting: { ...more, base: 'etag-a2' }, done: false })
  })

  it('leaves another note’s typing waiting, on its own version', () => {
    const b: Typed = { id: 2, content: 'Note B', base: 'etag-b' }
    expect(afterSave(b, a, 'etag-a2')).toEqual({ waiting: b, done: true })
  })
})
