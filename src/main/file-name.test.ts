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
  it('leaves no dots or spaces at the end, also after cutting a long name', () => {
    expect(safeFileName('setup.exe. . ')).toBe('setup.exe')
    expect(safeFileName(`${'a'.repeat(199)}. b`)).toBe('a'.repeat(199))
  })
  it('never is one of Windows’ device names', () => {
    expect(safeFileName('CON')).toBe('_CON')
    expect(safeFileName('nul.txt')).toBe('_nul.txt')
    expect(safeFileName('COM1')).toBe('_COM1')
    expect(safeFileName('lpt9.tar.gz')).toBe('_lpt9.tar.gz')
    expect(safeFileName('aux.')).toBe('_aux')
    expect(safeFileName('folder/PRN')).toBe('_PRN')
    // Only the whole name before the first dot counts
    expect(safeFileName('console.log')).toBe('console.log')
    expect(safeFileName('com10.txt')).toBe('com10.txt')
    expect(safeFileName('nullable')).toBe('nullable')
  })
})
