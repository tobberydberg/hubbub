import { describe, expect, it } from 'vitest'
import { zipSync, strToU8 } from 'fflate'
import { extractPlan, listZip, safeEntryPath, unpackEntry, zipTree } from './zip-entries'

describe('a zip’s entries', () => {
  it('extracts only names that stay in the folder', () => {
    expect(safeEntryPath('a/b.txt')).toBe('a/b.txt')
    expect(safeEntryPath('./a//b.txt')).toBe('a/b.txt')
    expect(safeEntryPath('dir/')).toBe('dir')
    expect(safeEntryPath('a\\b.txt')).toBe('a/b.txt')
    expect(safeEntryPath('../evil.txt')).toBeNull()
    expect(safeEntryPath('a/../../evil.txt')).toBeNull()
    expect(safeEntryPath('a\\..\\evil.txt')).toBeNull()
    expect(safeEntryPath('/etc/passwd')).toBeNull()
    expect(safeEntryPath('\\\\server\\x')).toBeNull()
    expect(safeEntryPath('C:\\x.txt')).toBeNull()
    expect(safeEntryPath('c:x.txt')).toBeNull()
    expect(safeEntryPath('a\0b')).toBeNull()
    expect(safeEntryPath('')).toBeNull()
    expect(safeEntryPath('./')).toBeNull()
  })

  const entries = [
    { name: 'logo.png', size: 100, folder: false },
    { name: 'fonts/', size: 0, folder: true },
    { name: 'fonts/a.ttf', size: 10, folder: false },
    { name: 'fonts/more/b.ttf', size: 20, folder: false },
    { name: 'docs/readme.txt', size: 5, folder: false },
    { name: '../escape.txt', size: 1, folder: false },
    { name: '__MACOSX/._logo.png', size: 4, folder: false },
    { name: '.DS_Store', size: 4, folder: false }
  ]

  it('lists them as folders and files, folders first, with what’s in them', () => {
    const tree = zipTree(entries)
    expect(tree.map((n) => [n.name, n.folder, n.size, n.files, !!n.unsafe])).toEqual([
      ['docs', true, 5, 1, false],
      ['fonts', true, 30, 2, false],
      ['../escape.txt', false, 1, 0, true],
      ['logo.png', false, 100, 0, false]
    ])
    expect(tree[1].children.map((c) => c.name)).toEqual(['more', 'a.ttf'])
    expect(tree[1].children[0].children[0].path).toBe('fonts/more/b.ttf')
  })

  it('plans the folders (parents first) and files, leaving the unsafe ones out', () => {
    const plan = extractPlan(entries)
    expect(plan.folders).toEqual(['docs', 'fonts', 'fonts/more'])
    expect(plan.files.map((f) => f.path)).toEqual([
      'logo.png',
      'fonts/a.ttf',
      'fonts/more/b.ttf',
      'docs/readme.txt'
    ])
    expect(plan.unsafe).toEqual(['../escape.txt'])
    expect(plan.refused).toBeUndefined()
  })

  it('extracts nothing past its caps', () => {
    expect(extractPlan(entries, { maxFiles: 3, maxBytes: 1e9 })).toMatchObject({
      refused: 'tooMany',
      files: []
    })
    expect(extractPlan(entries, { maxFiles: 100, maxBytes: 50 })).toMatchObject({
      refused: 'tooLarge',
      files: []
    })
    // The same name twice is written once
    expect(extractPlan([entries[0], entries[0]]).files).toHaveLength(1)
  })

  it('reads a real zip’s list and unpacks one entry at its size', () => {
    const data = zipSync({ 'a.txt': strToU8('hello'), 'dir/b.txt': strToU8('world!') })
    const list = listZip(data)
    expect(list).toEqual([
      { name: 'a.txt', size: 5, folder: false },
      { name: 'dir/b.txt', size: 6, folder: false }
    ])
    expect(new TextDecoder().decode(unpackEntry(data, 'dir/b.txt', 6)!)).toBe('world!')
    // Not the size it says: not unpacked
    expect(unpackEntry(data, 'dir/b.txt', 2)).toBeNull()
    expect(unpackEntry(data, 'missing', 1)).toBeNull()
    expect(() => listZip(strToU8('not a zip at all, just text'))).toThrow()
  })
})
