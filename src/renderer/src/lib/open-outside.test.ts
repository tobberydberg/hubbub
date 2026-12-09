import { describe, expect, it } from 'vitest'
import {
  GROUP_EXAMPLE,
  OPEN_GROUPS,
  canOpenOutside,
  extensionOf,
  openGroupOf,
  opensOutside
} from './open-outside'

describe('the kinds of files that can open in the computer’s app', () => {
  it('tells the kind by the name', () => {
    expect(openGroupOf('Report.DOCX')).toBe('documents')
    expect(openGroupOf('Budget 2026.xlsx')).toBe('spreadsheets')
    expect(openGroupOf('Deck.pptx')).toBe('presentations')
    expect(openGroupOf('Talk.key')).toBe('presentations')
    expect(openGroupOf('scan.pdf')).toBe('pdf')
    expect(openGroupOf('photo.HEIC')).toBe('images')
    expect(openGroupOf('clip.mov')).toBe('media')
  })

  it('leaves text and Markdown in Hubbub, and never names a program as a kind', () => {
    for (const name of [
      'notes.md',
      'readme.txt',
      'data.csv',
      'setup.exe',
      'run.sh',
      'Budget.xlsm',
      'README',
      'a.zip'
    ])
      expect(openGroupOf(name), name).toBeNull()
    // A program dressed as a document
    expect(openGroupOf('invoice.pdf.exe')).toBeNull()
    expect(openGroupOf('Deck.pptx.')).toBe('presentations')
  })

  it('opens outside only the kinds chosen', () => {
    const choice = { presentations: true, pdf: false }
    expect(opensOutside('Deck.pptx', choice)).toBe(true)
    expect(opensOutside('scan.pdf', choice)).toBe(false)
    expect(opensOutside('Report.docx', choice)).toBe(false)
    expect(opensOutside('notes.md', { documents: true })).toBe(false)
    expect(opensOutside('Deck.pptx', {})).toBe(false)
  })

  it('can open any file of a known harmless kind outside when asked, never a program', () => {
    expect(canOpenOutside('notes.md')).toBe(true)
    expect(canOpenOutside('a.zip')).toBe(true)
    expect(canOpenOutside('Tool.app')).toBe(false)
    expect(canOpenOutside('x.command')).toBe(false)
    expect(extensionOf('a/b/Deck.PPTX')).toBe('pptx')
  })

  it('has an example of each kind that is of that kind', () => {
    for (const g of OPEN_GROUPS) expect(openGroupOf(`x.${GROUP_EXAMPLE[g]}`)).toBe(g)
  })
})
