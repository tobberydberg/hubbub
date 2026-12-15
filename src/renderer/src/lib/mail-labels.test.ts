import { describe, expect, it } from 'vitest'
import {
  LABEL_COLORS,
  OUTLOOK_PRESETS,
  batches,
  cleanColor,
  defaultLabelColor,
  fromOutlookColor,
  labelChips,
  labelMatches,
  labelRows,
  nearestLabelColor,
  toOutlookColor
} from './mail-labels'

const hex = (id: string): string => LABEL_COLORS.find((c) => c.id === id)!.hex

describe('cleanColor', () => {
  it('takes #rgb, #rrggbb and #rrggbbaa as #rrggbb', () => {
    expect(cleanColor('#ABC')).toBe('#aabbcc')
    expect(cleanColor(' #D64545 ')).toBe('#d64545')
    expect(cleanColor('#d6454580')).toBe('#d64545')
  })

  it('is undefined for anything else', () => {
    expect(cleanColor('red')).toBeUndefined()
    expect(cleanColor('#12345')).toBeUndefined()
    expect(cleanColor(undefined)).toBeUndefined()
    expect(cleanColor('')).toBeUndefined()
  })
})

describe('defaultLabelColor', () => {
  it('gives the shared labels their usual colours', () => {
    expect(defaultLabelColor('$label1')).toBe(hex('red'))
    expect(defaultLabelColor('$Label4')).toBe(hex('blue'))
  })

  it('is the same for the same name, whatever its case', () => {
    expect(defaultLabelColor('Project X')).toBe(defaultLabelColor('project x'))
    expect(defaultLabelColor('Invoice')).toBe(defaultLabelColor('Invoice'))
  })

  it('is one of ours, never grey', () => {
    const names = ['a', 'b', 'Customer', 'Invoice', 'Project X', 'Kund', 'Ärende', '🙂', '']
    for (const n of names) {
      const c = defaultLabelColor(n)
      expect(LABEL_COLORS.map((x) => x.hex)).toContain(c)
      expect(c).not.toBe(hex('grey'))
    }
  })

  it('spreads names over the colours', () => {
    const seen = new Set(Array.from({ length: 60 }, (_, i) => defaultLabelColor(`label ${i}`)))
    expect(seen.size).toBeGreaterThanOrEqual(5)
  })
})

describe('nearestLabelColor', () => {
  it('finds ours for our own colours', () => {
    for (const c of LABEL_COLORS) expect(nearestLabelColor(c.hex)).toBe(c.id)
  })

  it('finds the nearest for others', () => {
    expect(nearestLabelColor('#ff0000')).toBe('red')
    expect(nearestLabelColor('#00ff00')).toBe('green')
    expect(nearestLabelColor('#0000ff')).toBe('blue')
    expect(nearestLabelColor('#ffcc00')).toBe('yellow')
    expect(nearestLabelColor('#808080')).toBe('grey')
  })

  it('is grey for what isn’t a colour', () => {
    expect(nearestLabelColor('nope')).toBe('grey')
  })
})

describe('Outlook colours', () => {
  it('maps the main presets to ours', () => {
    expect(fromOutlookColor('preset0')).toBe(hex('red'))
    expect(fromOutlookColor('preset1')).toBe(hex('orange'))
    expect(fromOutlookColor('preset3')).toBe(hex('yellow'))
    expect(fromOutlookColor('preset4')).toBe(hex('green'))
    expect(fromOutlookColor('preset7')).toBe(hex('blue'))
    expect(fromOutlookColor('preset8')).toBe(hex('purple'))
    expect(fromOutlookColor('preset9')).toBe(hex('pink'))
    expect(fromOutlookColor('preset12')).toBe(hex('grey'))
    expect(fromOutlookColor('Preset15')).toBe(hex('red'))
  })

  it('maps every preset to one of ours', () => {
    for (const p of Object.keys(OUTLOOK_PRESETS))
      expect(LABEL_COLORS.map((x) => x.hex)).toContain(fromOutlookColor(p))
  })

  it('has no colour for none', () => {
    expect(fromOutlookColor('none')).toBeUndefined()
    expect(fromOutlookColor(undefined)).toBeUndefined()
  })

  it('goes back to the same preset for each of ours', () => {
    for (const c of LABEL_COLORS) expect(fromOutlookColor(toOutlookColor(c.hex))).toBe(c.hex)
  })
})

describe('labelChips', () => {
  it('shows up to three', () => {
    expect(labelChips(['a', 'b', 'c'])).toEqual({ shown: ['a', 'b', 'c'], more: [] })
    expect(labelChips([])).toEqual({ shown: [], more: [] })
  })

  it('puts the rest behind +N', () => {
    expect(labelChips(['a', 'b', 'c', 'd', 'e'])).toEqual({ shown: ['a', 'b', 'c'], more: ['d', 'e'] })
    expect(labelChips(['a', 'b', 'c', 'd'])).toEqual({ shown: ['a', 'b', 'c'], more: ['d'] })
  })
})

describe('labelRows', () => {
  it('joins labels with the same name across accounts', () => {
    const rows = labelRows([
      { account: 'a', keyword: '$label1', name: 'Important', color: '#d64545', count: 4 },
      { account: 'ms:b', keyword: 'Important', name: 'important', color: '#d9822b', count: 2 },
      { account: 'a', keyword: 'To_do', name: 'To_do', color: '#2d72c4', count: 7 }
    ])
    expect(rows.map((r) => r.name)).toEqual(['Important', 'To_do'])
    expect(rows[0].entries.map((e) => e.account)).toEqual(['a', 'ms:b'])
    expect(rows[0].color).toBe('#d64545')
    expect(rows[0].count).toBe(6)
  })

  it('has no count when an account can’t say', () => {
    const rows = labelRows([
      { account: 'a', keyword: 'x', name: 'X', color: '#000000', count: 1 },
      { account: 'b', keyword: 'x', name: 'X', color: '#000000' }
    ])
    expect(rows[0].count).toBeUndefined()
  })

  it('leaves out nameless labels and the same one twice', () => {
    const rows = labelRows([
      { account: 'a', keyword: 'x', name: ' ', color: '#000000' },
      { account: 'a', keyword: 'y', name: 'Y', color: '#000000' },
      { account: 'a', keyword: 'y', name: 'Y', color: '#000000' }
    ])
    expect(rows).toHaveLength(1)
    expect(rows[0].entries).toHaveLength(1)
  })

  it('sorts by name', () => {
    const rows = labelRows([
      { account: 'a', keyword: 'b', name: 'beta', color: '#000000' },
      { account: 'a', keyword: 'a', name: 'Alpha', color: '#000000' }
    ])
    expect(rows.map((r) => r.name)).toEqual(['Alpha', 'beta'])
  })
})

describe('batches', () => {
  it('splits into runs', () => {
    expect(batches([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(batches([], 2)).toEqual([])
    expect(batches([1, 2], 0)).toEqual([[1], [2]])
  })
})

describe('labelMatches', () => {
  it('finds a keyword by itself or by its name with spaces, in any case', () => {
    expect(labelMatches('Project_Y', 'Project_Y')).toBe(true)
    expect(labelMatches('Project_Y', 'project y')).toBe(true)
    expect(labelMatches('Project_Y', ' Project  Y ')).toBe(true)
    expect(labelMatches('Project_Y', 'Project')).toBe(false)
  })
})
