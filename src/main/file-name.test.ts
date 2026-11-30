import { describe, expect, it } from 'vitest'
import { safeFileName } from './file-name'

describe('safeFileName', () => {
  it('keeps an ordinary name', () => {
    expect(safeFileName('Quarterly report (final).docx')).toBe('Quarterly report (final).docx')
  })
  it('never leaves the Downloads folder', () => {
    expect(safeFileName('../../etc/passwd')).toBe('passwd')
    expect(safeFileName('..\\..\\evil.bat')).toBe('evil.bat')
    expect(safeFileName('..')).toBe('download')
  })
  it('replaces characters files can’t have and hidden-file dots', () => {
    expect(safeFileName('a:b*c?.txt')).toBe('a_b_c_.txt')
    expect(safeFileName('.hidden ')).toBe('hidden')
    expect(safeFileName('')).toBe('download')
  })
})
