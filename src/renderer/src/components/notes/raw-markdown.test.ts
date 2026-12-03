// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { applyMarkdown, docMarkdown, initialState } from '@renderer/lib/collab/ydoc'
import { movedPosition } from './RawMarkdown'

describe('raw Markdown', () => {
  it('keeps the cursor in place when others write before or after it', () => {
    const before = 'Hello world'
    // Written after the cursor (at 5): stays
    expect(movedPosition(before, 'Hello world, again', 5)).toBe(5)
    // Written before it: moves along
    expect(movedPosition(before, 'Oh, Hello world', 5)).toBe(9)
    expect(movedPosition(before, 'Hello world', 3)).toBe(3)
  })

  it('applies an edit in raw Markdown without undoing what others wrote meanwhile', () => {
    const base = initialState('# Plan\n\n- [ ] first\n- [ ] second')
    const mine = new Y.Doc()
    const theirs = new Y.Doc()
    Y.applyUpdate(mine, base)
    Y.applyUpdate(theirs, base)
    // They tick a task in the formatted editor; I add a line in the Markdown
    applyMarkdown(theirs, '# Plan\n\n- [x] first\n- [ ] second', 'them')
    applyMarkdown(mine, '# Plan\n\n- [ ] first\n- [ ] second\n- [ ] third', 'me')
    Y.applyUpdate(mine, Y.encodeStateAsUpdate(theirs))
    expect(docMarkdown(mine)).toBe('# Plan\n\n- [x] first\n- [ ] second\n- [ ] third')
  })
})
