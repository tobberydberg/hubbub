// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import {
  FONTS,
  SIZES,
  addStyle,
  blockOf,
  clearColour,
  editTable,
  fontIdOf,
  fontStack,
  fontsToSpans,
  legacySize,
  mailHtml,
  overflowing,
  pxOfLegacy,
  tableHtml
} from './mail-format'

const dom = (html: string): HTMLElement => {
  const div = document.createElement('div')
  div.innerHTML = html
  return div
}

describe('fonts and sizes', () => {
  it('knows a font by its list, quoted or not, or by its first name', () => {
    expect(fontIdOf('Arial, Helvetica, sans-serif')).toBe('sans')
    expect(fontIdOf('"Times New Roman", Times, serif')).toBe('serif')
    expect(fontIdOf("'Courier New', monospace")).toBe('courier')
    expect(fontIdOf('Georgia')).toBe('georgia')
    expect(fontIdOf('Comic Sans MS')).toBeNull()
    expect(fontIdOf('')).toBeNull()
  })
  it('every font starts with one Windows has (Outlook takes only the first)', () => {
    for (const f of FONTS)
      expect(['Arial', 'Georgia', 'Verdana', "'Times New Roman'", "'Courier New'"]).toContain(
        f.stack.split(',')[0]
      )
  })
  it('an unknown font id is the first', () => {
    expect(fontStack('nope')).toBe(FONTS[0].stack)
    expect(fontStack('georgia')).toBe('Georgia, serif')
  })
  it('maps pixels to the size command and back', () => {
    expect(legacySize(14)).toBe('3')
    expect(legacySize(15)).toBe('3')
    expect(legacySize(100)).toBe('7')
    expect(SIZES.map((px) => pxOfLegacy(legacySize(px)))).toEqual([...SIZES])
    expect(pxOfLegacy('8')).toBeNull()
    expect(pxOfLegacy('+1')).toBeNull()
  })
  it('reads the paragraph style', () => {
    expect(blockOf('h2')).toBe('h2')
    expect(blockOf('<PRE>')).toBe('pre')
    expect(blockOf('p')).toBe('div')
    expect(blockOf('')).toBe('div')
  })
})

describe('colours', () => {
  it('turns <font> into a styled span', () => {
    const root = dom('<font color="#d64545" face="Georgia, serif" size="5">hi <b>there</b></font>')
    fontsToSpans(root)
    expect(root.innerHTML).toBe(
      '<span style="font-family:Georgia, serif;color:#d64545;font-size:18px">hi <b>there</b></span>'
    )
  })
  it('takes "Automatic" off again, and spans that do nothing then', () => {
    const root = dom(
      '<font color="#010203">a</font><span style="background-color: rgb(1, 2, 3)">b</span><span style="color: rgb(1, 2, 3); font-weight: bold">c</span><span style="background-color: transparent">d</span>'
    )
    clearColour(root)
    expect(root.innerHTML).toBe('ab<span style="font-weight:bold">c</span>d')
  })
  it('adds to a style without changing what it has', () => {
    const el = dom('<h1 style="font-size: 30px">x</h1>').firstElementChild!
    addStyle(el, 'font-size:24px;font-weight:bold')
    expect(el.getAttribute('style')).toBe('font-weight:bold;font-size:30px')
  })
})

describe('tables', () => {
  it('puts every border inline', () => {
    const root = dom(tableHtml(2, 3))
    const table = root.querySelector('table')!
    expect(table.rows).toHaveLength(2)
    expect(table.rows[0].cells).toHaveLength(3)
    expect(table.getAttribute('style')).toContain('border-collapse:collapse')
    for (const td of root.querySelectorAll('td'))
      expect(td.getAttribute('style')).toContain('border:1px solid')
    // A line after it, to go on writing below
    expect(root.lastElementChild?.outerHTML).toBe('<div><br></div>')
  })
  it('keeps the size within reason', () => {
    const root = dom(tableHtml(0, 50))
    expect(root.querySelector('table')!.rows).toHaveLength(1)
    expect(root.querySelector('tr')!.cells).toHaveLength(10)
  })
  const grid = (): HTMLTableElement => dom(tableHtml(2, 2)).querySelector('table')!
  it('adds rows and columns next to a cell', () => {
    const t = grid()
    const cell = t.rows[0].cells[1]
    const below = editTable(cell, 'rowBelow')
    expect(t.rows).toHaveLength(3)
    expect(below).toBe(t.rows[1].cells[1])
    expect(below?.getAttribute('style')).toBe(cell.getAttribute('style'))
    editTable(cell, 'rowAbove')
    expect(t.rows).toHaveLength(4)
    expect(t.rows[1].cells[1]).toBe(cell)
    const right = editTable(cell, 'colRight')
    expect([...t.rows].map((r) => r.cells.length)).toEqual([3, 3, 3, 3])
    expect(right).toBe(t.rows[1].cells[2])
    editTable(cell, 'colLeft')
    expect(t.rows[1].cells[2]).toBe(cell)
  })
  it('takes rows and columns away, and the table with the last', () => {
    const root = dom(tableHtml(2, 2))
    const t = root.querySelector('table')!
    const next = editTable(t.rows[0].cells[0], 'deleteRow')
    expect(t.rows).toHaveLength(1)
    expect(next).toBe(t.rows[0].cells[0])
    editTable(t.rows[0].cells[1], 'deleteCol')
    expect(t.rows[0].cells).toHaveLength(1)
    expect(editTable(t.rows[0].cells[0], 'deleteCol')).toBeNull()
    expect(root.querySelector('table')).toBeNull()
  })
  it('takes a whole table away', () => {
    const root = dom(tableHtml(3, 3))
    expect(editTable(root.querySelector('td')!, 'deleteTable')).toBeNull()
    expect(root.querySelector('table')).toBeNull()
  })
  it('does nothing outside a table', () => {
    const td = document.createElement('td')
    expect(editTable(td, 'rowBelow')).toBeNull()
  })
})

describe('mailHtml', () => {
  it('gives headings, code, lines and quotes their look inline', () => {
    const out = mailHtml('<h1>Title</h1><pre>code</pre><hr><blockquote>q</blockquote>')
    expect(out).toContain('<h1 style="font-size:24px;font-weight:bold;line-height:1.25;margin:16px 0 8px">')
    expect(out).toMatch(
      /<pre style="font-family:'Courier New', Courier, monospace;[^"]*background-color:#f4f5f7/
    )
    expect(out).toMatch(/<hr style="border:0;border-top:1px solid #c8ccd2/)
    expect(out).toMatch(/<blockquote style="margin:0 0 0 8px;padding-left:10px;border-left:3px solid/)
  })
  it('keeps an indent (a blockquote with its own margin) as it is', () => {
    const out = mailHtml('<blockquote style="margin: 0 0 0 40px; border: none; padding: 0px;">x</blockquote>')
    expect(out).toContain('margin: 0 0 0 40px')
    expect(out).not.toContain('border-left')
  })
  it('sends colours, fonts and sizes as styles, never <font>', () => {
    const out = mailHtml(
      '<div><font color="#2d72c4">blue</font> <span style="background-color: rgb(201, 162, 39);">marked</span> <font face="Verdana, Geneva, sans-serif" size="6">big</font></div>'
    )
    expect(out).not.toContain('<font')
    expect(out).toContain('<span style="color:#2d72c4">blue</span>')
    expect(out).toContain('background-color: rgb(201, 162, 39)')
    expect(out).toContain('<span style="font-family:Verdana, Geneva, sans-serif;font-size:24px">big</span>')
  })
  it('keeps alignment and tables inline', () => {
    const out = mailHtml(`<div style="text-align: center;">mid</div>${tableHtml(1, 2)}`)
    expect(out).toContain('<div style="text-align: center;">mid</div>')
    expect(out).toContain('border-collapse:collapse')
    expect((out.match(/<td style="border:1px solid #c8ccd2/g) ?? []).length).toBe(2)
  })
  it('sends no class names; a draft keeps only Hubbub’s own', () => {
    const html = '<div class="hubbub-signature x">-- <br>Me</div><p class="MsoNormal">p</p>'
    expect(mailHtml(html)).not.toContain('class=')
    const draft = mailHtml(html, { keepMarks: true })
    expect(draft).toContain('class="hubbub-signature"')
    expect(draft).toContain('<p>p</p>')
  })
  it('puts your text in the default font, and leaves the quoted message as it is', () => {
    const html =
      '<div>Hi</div><div><br></div><div class="hubbub-quote">On Monday, Bob wrote:</div><blockquote type="cite"><div>old</div></blockquote>'
    const out = mailHtml(html, { font: 'georgia', size: 16 })
    expect(out).toBe(
      '<div style="font-family:Georgia, serif;font-size:16px"><div>Hi</div><div><br></div></div><div>On Monday, Bob wrote:</div><blockquote type="cite" style="margin:0 0 0 8px;padding-left:10px;border-left:3px solid #c8ccd2"><div>old</div></blockquote>'
    )
  })
  it('puts a forward’s text in the default font up to the forwarded message', () => {
    const html = '<div>FYI</div><div><br></div><div class="hubbub-quote">Forwarded</div><div>theirs</div>'
    const out = mailHtml(html, { font: 'sans', size: 14 })
    expect(
      out.startsWith('<div style="font-family:Arial, Helvetica, sans-serif;font-size:14px"><div>FYI</div>')
    ).toBe(true)
    expect(out.endsWith('<div>Forwarded</div><div>theirs</div>')).toBe(true)
  })
  it('wraps a new message whole, and a draft opened again only once', () => {
    const once = mailHtml('<div>Hello</div><div>there</div>', { font: 'verdana', size: 12 })
    expect(once).toBe(
      '<div style="font-family:Verdana, Geneva, sans-serif;font-size:12px"><div>Hello</div><div>there</div></div>'
    )
    expect(mailHtml(once, { font: 'verdana', size: 12 })).toBe(once)
  })
  it('leaves an empty message alone', () => {
    expect(mailHtml('', { font: 'sans', size: 14 })).toBe('')
  })
})

describe('overflowing', () => {
  const tools = [
    { key: 'undo', width: 28, rank: 9 },
    { key: 'block', width: 100, rank: 1 },
    { key: 'bold', width: 28, rank: 2 },
    { key: 'table', width: 28, rank: 20 }
  ]
  it('hides nothing when all fit', () => {
    expect(overflowing(tools, 184, 28).size).toBe(0)
  })
  it('hides the least used first, keeping room for ⋯', () => {
    expect([...overflowing(tools, 183, 28)].sort()).toEqual(['table', 'undo'])
    expect([...overflowing(tools, 160, 28)].sort()).toEqual(['table', 'undo'])
    expect([...overflowing(tools, 150, 28)].sort()).toEqual(['bold', 'table', 'undo'])
  })
  it('keeps the order of use: once one doesn’t fit, none after it shows', () => {
    const t = [
      { key: 'a', width: 50, rank: 1 },
      { key: 'b', width: 80, rank: 2 },
      { key: 'c', width: 10, rank: 3 }
    ]
    expect([...overflowing(t, 120, 20)].sort()).toEqual(['b', 'c'])
  })
})

describe('mailHtml without a page', () => {
  it('leaves the HTML as it is', () => {
    vi.stubGlobal('DOMParser', undefined)
    try {
      expect(mailHtml('<font color="red">x</font>', { font: 'sans' })).toBe('<font color="red">x</font>')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
