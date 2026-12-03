// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { Awareness } from 'y-protocols/awareness'
import { unsupportedMarkdown } from './markdown'
import { textDirection } from './schema'
import {
  applyMarkdown,
  awarenessMessage,
  docMarkdown,
  FIELD,
  initialState,
  readMessage,
  unknownParts,
  updateMessage
} from './ydoc'

const NOTE = `# Weekly sync

Some **bold**, *em*, ~~gone~~, __under__, ==marked== and \`code\` with a [link](https://example.com).
A second line in the same paragraph.

- one
- two
  - nested

1. first
2. second

* star bullets

- [ ] open task
- [x] done task

> quoted

\`\`\`js
const x = 1
\`\`\`

---

Line with break
after it.`

const docOf = (markdown: string): Y.Doc => {
  const doc = new Y.Doc()
  Y.applyUpdate(doc, initialState(markdown))
  return doc
}

describe('collab markdown', () => {
  it('reads and writes a note back as it was written', () => {
    expect(docMarkdown(docOf(NOTE))).toBe(NOTE)
  })

  it('makes the same first document wherever it is made', () => {
    expect(initialState(NOTE)).toEqual(initialState(NOTE))
  })

  it('keeps syntax written as text', () => {
    const text = 'A lone * star and [brackets] and 2 \\* 3'
    expect(docMarkdown(docOf(text))).toBe(text)
  })

  it('sets the writing direction as Text does', () => {
    expect(textDirection('Hello')).toBe('ltr')
    expect(textDirection('שלום')).toBe('rtl')
    expect(textDirection('123')).toBe(null)
    const p = docOf('Hello').getXmlFragment(FIELD).get(0) as Y.XmlElement
    expect(p.getAttribute('dir')).toBe('ltr')
  })

  it('says what only Text can show', () => {
    expect(unsupportedMarkdown(NOTE)).toBeNull()
    expect(unsupportedMarkdown('| a | b |\n|---|---|\n| 1 | 2 |')).toBe('a table')
    expect(unsupportedMarkdown('![x](y.png)')).toBe('an image')
    expect(unsupportedMarkdown('::: info\nhi\n:::')).toBe('a callout')
    expect(unsupportedMarkdown('Costs $5 and $6 today')).toBeNull()
    expect(unsupportedMarkdown('Math $x^2$ here')).toBe('math')
  })
})

describe('collab documents', () => {
  it('applies Markdown as a change to what differs, keeping what others wrote', () => {
    const base = initialState('# Notes\n\nFirst paragraph.\n\nSecond paragraph.')
    const mine = new Y.Doc()
    const theirs = new Y.Doc()
    Y.applyUpdate(mine, base)
    Y.applyUpdate(theirs, base)
    // They change the second paragraph, I change the first one (as raw Markdown)
    applyMarkdown(theirs, '# Notes\n\nFirst paragraph.\n\nSecond paragraph, edited by them.', 'them')
    applyMarkdown(mine, '# Notes\n\nFirst paragraph, edited by me.\n\nSecond paragraph.', 'me')
    Y.applyUpdate(mine, Y.encodeStateAsUpdate(theirs))
    Y.applyUpdate(theirs, Y.encodeStateAsUpdate(mine))
    const expected = '# Notes\n\nFirst paragraph, edited by me.\n\nSecond paragraph, edited by them.'
    expect(docMarkdown(mine)).toBe(expected)
    expect(docMarkdown(theirs)).toBe(expected)
  })

  it('merges changes made offline when back', () => {
    const base = initialState('Shared text\n\n- a\n- b')
    const online = new Y.Doc()
    const offline = new Y.Doc()
    Y.applyUpdate(online, base)
    Y.applyUpdate(offline, base)
    const server = Y.encodeStateVector(offline)
    applyMarkdown(online, 'Shared text\n\n- a\n- b\n- c', 'x')
    applyMarkdown(offline, 'Shared text, written offline\n\n- a\n- b', 'y')
    // Back: what the server lacks is sent, what it has is read
    Y.applyUpdate(online, Y.encodeStateAsUpdate(offline, server))
    Y.applyUpdate(offline, Y.encodeStateAsUpdate(online))
    expect(docMarkdown(offline)).toBe('Shared text, written offline\n\n- a\n- b\n- c')
    expect(docMarkdown(online)).toBe(docMarkdown(offline))
  })

  it('finds blocks and marks only Text knows', () => {
    const doc = new Y.Doc()
    const fragment = doc.getXmlFragment(FIELD)
    const table = new Y.XmlElement('table')
    const p = new Y.XmlElement('paragraph')
    const text = new Y.XmlText()
    fragment.insert(0, [table, p])
    p.insert(0, [text])
    text.insert(0, 'hi', { strong: true })
    text.insert(2, '!', { 'comment--abcdefgh': { id: 1 } })
    expect(unknownParts(Y.encodeStateAsUpdate(doc)).sort()).toEqual(['comment', 'table'])
    expect(unknownParts(initialState(NOTE))).toEqual([])
  })

  it('reads the messages it writes', () => {
    const doc = docOf('Hello')
    const update = Y.encodeStateAsUpdate(doc)
    const awareness = new Awareness(new Y.Doc())
    expect(readMessage(updateMessage(update), awareness, 'x')).toEqual(update)
    const theirs = new Awareness(new Y.Doc())
    theirs.setLocalStateField('user', { name: 'Bob', color: '#00f' })
    expect(readMessage(awarenessMessage(theirs), awareness, 'x')).toBeNull()
    expect(awareness.getStates().get(theirs.clientID)).toEqual({ user: { name: 'Bob', color: '#00f' } })
  })
})
