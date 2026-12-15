import { describe, expect, it } from 'vitest'
import { detectSeparator, parseCsv } from './csv'

describe('csv files as tables', () => {
  it('finds the separator', () => {
    expect(detectSeparator('a,b,c\n1,2,3\n')).toBe(',')
    expect(detectSeparator('a;b;c\n1;2,5;3\n4;5,1;6')).toBe(';')
    expect(detectSeparator('a\tb\n1\t2\n')).toBe('\t')
    expect(detectSeparator('"x,y";b\n"1,2";3\n')).toBe(';')
    expect(detectSeparator('just text\n')).toBe(',')
    expect(detectSeparator('a,b', 'data.tsv')).toBe('\t')
  })

  it('reads quoted fields: separators, doubled quotes and line breaks inside them', () => {
    const t = parseCsv('\uFEFFName,Note\r\n"Test, Alice","Said ""hi"""\r\n"Bob","two\nlines"\r\n')
    expect(t.rows).toEqual([
      ['Name', 'Note'],
      ['Test, Alice', 'Said "hi"'],
      ['Bob', 'two\nlines']
    ])
    expect(t.total).toBe(3)
    expect(t.truncated).toBe(false)
    expect(t.separator).toBe(',')
  })

  it('keeps empty fields, a last line without a line break and old Mac line breaks', () => {
    expect(parseCsv('a;;c\r1;2;\r3', { separator: ';' }).rows).toEqual([
      ['a', '', 'c'],
      ['1', '2', ''],
      ['3']
    ])
    expect(parseCsv('').rows).toEqual([])
    expect(parseCsv('a,b\n\nc,d\n').rows).toEqual([['a', 'b'], [''], ['c', 'd']])
  })

  it('keeps only so many rows, and counts them all', () => {
    const text = Array.from({ length: 10 }, (_, i) => `${i},x`).join('\n')
    const t = parseCsv(text, { maxRows: 3 })
    expect(t.rows).toHaveLength(3)
    expect(t.total).toBe(10)
    expect(t.truncated).toBe(true)
  })

  it('reads a tab-separated file by its name', () => {
    expect(parseCsv('a\tb,c\n1\t2', { name: 'x.tsv' }).rows).toEqual([
      ['a', 'b,c'],
      ['1', '2']
    ])
  })
})
