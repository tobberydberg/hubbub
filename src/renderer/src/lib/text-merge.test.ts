import { describe, expect, it } from 'vitest'
import { mergeText } from './text-merge'

const base = ['# Sync', '', '## Agenda', '', '1. Budget', '', '## Notes', '', '', '## Action items', ''].join(
  '\n'
)

describe('mergeText', () => {
  it('takes the one that changed when the other did not', () => {
    expect(mergeText(base, base, `${base}x`)).toBe(`${base}x`)
    expect(mergeText(base, `${base}y`, base)).toBe(`${base}y`)
    expect(mergeText(base, 'same', 'same')).toBe('same')
  })

  it('keeps changes to different lines from both', () => {
    const mine = base.replace('1. Budget', '1. Budget for Q1')
    const theirs = base.replace('## Action items\n', '## Action items\n- [ ] Send the slides · Bob')
    expect(mergeText(base, mine, theirs)).toBe(
      base
        .replace('1. Budget', '1. Budget for Q1')
        .replace('## Action items\n', '## Action items\n- [ ] Send the slides · Bob')
    )
  })

  it('keeps lines both added at the same place, theirs first', () => {
    const mine = base.replace('## Notes\n\n', '## Notes\n\nMine\n')
    const theirs = base.replace('## Notes\n\n', '## Notes\n\nTheirs\n')
    expect(mergeText(base, mine, theirs)).toBe(base.replace('## Notes\n\n', '## Notes\n\nTheirs\nMine\n'))
  })

  it('takes the same change once', () => {
    const both = base.replace('1. Budget', '1. Hiring')
    expect(mergeText(base, `${both}\nmine`, both)).toBe(`${both}\nmine`)
  })

  it('gives up when the same line changed in two ways', () => {
    expect(mergeText(base, base.replace('1. Budget', '1. A'), base.replace('1. Budget', '1. B'))).toBeNull()
  })

  it('gives up when a line one removed was changed by the other', () => {
    expect(mergeText(base, base.replace('1. Budget\n', ''), base.replace('1. Budget', '1. B'))).toBeNull()
  })

  it('keeps an addition next to a change to the line after it', () => {
    const lines = ['a', 'b', 'c']
    expect(mergeText(lines.join('\n'), 'a\nnew\nb\nc', 'a\nB\nc')).toBe('a\nnew\nB\nc')
  })
})
