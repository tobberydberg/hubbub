import { describe, expect, it } from 'vitest'
import { noteLines } from './update-notes'

describe('noteLines', () => {
  it('finds bullets with their depth, numbered items, headings and gaps', () => {
    const text = [
      'Hubbub 0.18.0 keeps chatting when the connection goes.',
      '',
      "What's new",
      '',
      'Chat',
      '• Chat without a connection:',
      '  • Messages wait and go by themselves.',
      'Fixed',
      ' 1. Dark mail follows the theme.',
      '',
      'The full list is in CHANGELOG.md.'
    ].join('\n')
    expect(noteLines(text)).toEqual([
      { text: 'Hubbub 0.18.0 keeps chatting when the connection goes.', depth: 0 },
      { text: '', depth: 0 },
      { text: "What's new", depth: 0, heading: true },
      { text: '', depth: 0 },
      { text: 'Chat', depth: 0, heading: true },
      { text: 'Chat without a connection:', depth: 0, marker: '•' },
      { text: 'Messages wait and go by themselves.', depth: 1, marker: '•' },
      // Not after a gap: a line of the text before
      { text: 'Fixed', depth: 0 },
      { text: 'Dark mail follows the theme.', depth: 0, marker: '1.' },
      { text: '', depth: 0 },
      { text: 'The full list is in CHANGELOG.md.', depth: 0 }
    ])
  })

  it('takes neither a long line, nor the last one, for a heading', () => {
    const long = 'A paragraph that goes on for longer than any heading would ever be written'
    expect(noteLines(`${long}\n\nShort`)).toEqual([
      { text: long, depth: 0 },
      { text: '', depth: 0 },
      { text: 'Short', depth: 0 }
    ])
  })
})
