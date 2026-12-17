import { describe, expect, it } from 'vitest'
import { applyFormat, formatShortcut } from './markdown-format'
// The window's strings, in English, as when Hubbub starts
import '@renderer/i18n'

/** The text with the selection after formatting marked as [ ] */
function shown(value: string, a: number, b: number, kind: Parameters<typeof applyFormat>[3]): string {
  const r = applyFormat(value, a, b, kind)
  return r.value.slice(0, r.caret[0]) + '[' + r.value.slice(...r.caret) + ']' + r.value.slice(r.caret[1])
}

describe('applyFormat', () => {
  it('wraps the selection and keeps it chosen', () => {
    expect(shown('make it loud', 8, 12, 'bold')).toBe('make it **[loud]**')
    expect(shown('make it soft', 8, 12, 'italic')).toBe('make it *[soft]*')
    expect(shown('not this', 0, 3, 'strike')).toBe('~~[not]~~ this')
    expect(shown('run npm', 4, 7, 'code')).toBe('run `[npm]`')
  })
  it('puts a sample to type over where nothing is chosen', () => {
    expect(shown('Hi ', 3, 3, 'bold')).toBe('Hi **[bold]**')
    expect(shown('', 0, 0, 'italic')).toBe('*[italic]*')
    expect(shown('', 0, 0, 'strike')).toBe('~~[strikethrough]~~')
    expect(shown('', 0, 0, 'code')).toBe('`[code]`')
  })
  it('makes a code block of several lines', () => {
    expect(shown('a\nb', 0, 3, 'code')).toBe('```\n[a\nb]\n```')
  })
  it('makes a link and chooses its address to type over', () => {
    expect(shown('see docs', 4, 8, 'link')).toBe('see [docs]([url])')
    expect(shown('', 0, 0, 'link')).toBe('[text]([url])')
  })
  it('prefixes every line the selection touches', () => {
    expect(shown('one\ntwo\nthree', 5, 13, 'quote')).toBe('one\n> two\n> three[]')
    expect(shown('a\nb', 0, 3, 'ul')).toBe('- a\n- b[]')
    expect(shown('x\na\nb', 3, 3, 'ol')).toBe('x\n1. a[]\nb')
    expect(shown('a\nb', 0, 3, 'ol')).toBe('1. a\n2. b[]')
  })
})

describe('formatShortcut', () => {
  const key = (k: string, mods: { meta?: boolean; ctrl?: boolean; shift?: boolean } = {}) => ({
    key: k,
    metaKey: !!mods.meta,
    ctrlKey: !!mods.ctrl,
    shiftKey: !!mods.shift
  })
  it('is ⌘B and ⌘I on a Mac', () => {
    expect(formatShortcut(key('b', { meta: true }), true)).toBe('bold')
    expect(formatShortcut(key('i', { meta: true }), true)).toBe('italic')
    expect(formatShortcut(key('b', { ctrl: true }), true)).toBeNull()
  })
  it('is Ctrl+B and Ctrl+I elsewhere', () => {
    expect(formatShortcut(key('b', { ctrl: true }), false)).toBe('bold')
    expect(formatShortcut(key('i', { ctrl: true }), false)).toBe('italic')
    expect(formatShortcut(key('i', { meta: true }), false)).toBeNull()
  })
  it('leaves other keys alone', () => {
    expect(formatShortcut(key('b'), true)).toBeNull()
    expect(formatShortcut(key('b', { meta: true, shift: true }), true)).toBeNull()
    expect(formatShortcut(key('k', { meta: true }), true)).toBeNull()
  })
})
