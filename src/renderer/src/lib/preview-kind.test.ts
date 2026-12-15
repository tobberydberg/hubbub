import { describe, expect, it } from 'vitest'
import { READ_LIMIT, badgeOf, codeLanguage, endingOf, previewKind, tooLarge } from './preview-kind'

describe('what the file viewer shows a file as', () => {
  it('tells the kind by the ending', () => {
    const cases: [string, string][] = [
      ['photo.JPG', 'image'],
      ['scan.heic', 'image'],
      ['logo.svg', 'svg'],
      ['Report.pdf', 'pdf'],
      ['clip.mov', 'video'],
      ['voice.ogg', 'audio'],
      ['README.md', 'markdown'],
      ['script.py', 'text'],
      ['server.log', 'text'],
      ['data.csv', 'csv'],
      ['data.tsv', 'csv'],
      ['Budget.xlsx', 'xlsx'],
      ['Minutes.docx', 'docx'],
      ['Deck.pptx', 'office'],
      ['Old.doc', 'office'],
      ['Offer.eml', 'eml'],
      ['archive.zip', 'zip'],
      ['invite.ics', 'ics'],
      ['card.vcf', 'vcf'],
      ['Launch.key', 'other'],
      ['setup.exe', 'other'],
      ['LICENSE', 'text'],
      ['Dockerfile', 'text']
    ]
    for (const [name, kind] of cases) expect([name, previewKind(name)]).toEqual([name, kind])
  })

  it('tells the kind by the type when the ending says nothing', () => {
    expect(previewKind('download', 'application/pdf')).toBe('pdf')
    expect(previewKind('attachment-1', 'image/png')).toBe('image')
    expect(previewKind('x', 'image/svg+xml; charset=utf-8')).toBe('svg')
    expect(previewKind('x', 'video/mp4')).toBe('video')
    expect(previewKind('x', 'audio/mpeg')).toBe('audio')
    expect(previewKind('x', 'text/markdown')).toBe('markdown')
    expect(previewKind('x', 'text/csv')).toBe('csv')
    expect(previewKind('x', 'message/rfc822')).toBe('eml')
    expect(previewKind('x', 'application/zip')).toBe('zip')
    expect(previewKind('x', 'text/calendar')).toBe('ics')
    expect(previewKind('x', 'text/vcard')).toBe('vcf')
    expect(previewKind('x', 'application/json')).toBe('text')
    expect(previewKind('x', 'text/plain')).toBe('text')
    expect(previewKind('x', 'application/vnd.oasis.opendocument.text')).toBe('office')
    expect(previewKind('x', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')).toBe('xlsx')
    expect(previewKind('x', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')).toBe(
      'docx'
    )
    expect(previewKind('x', 'application/octet-stream')).toBe('other')
    expect(previewKind('x')).toBe('other')
  })

  it('lets the ending win over a vague type', () => {
    expect(previewKind('server.log', 'application/octet-stream')).toBe('text')
    expect(previewKind('Notes.md', 'text/plain')).toBe('markdown')
  })

  it('reads the ending of a path', () => {
    expect(endingOf('/a.b/file.TXT')).toBe('txt')
    expect(endingOf('.bashrc')).toBe('')
    expect(endingOf('noext')).toBe('')
  })

  it('colours code by language', () => {
    expect(codeLanguage('a.py')).toBe('python')
    expect(codeLanguage('a.tsx')).toBe('typescript')
    expect(codeLanguage('Dockerfile')).toBe('dockerfile')
    expect(codeLanguage('Makefile')).toBe('makefile')
    expect(codeLanguage('notes.txt')).toBeUndefined()
  })

  it('reads only so much of a file; videos and sounds stream', () => {
    expect(tooLarge('text', 50 * 1024 * 1024)).toBe(false)
    expect(tooLarge('text', 50 * 1024 * 1024 + 1)).toBe(true)
    expect(tooLarge('csv', 60 * 1024 * 1024)).toBe(true)
    expect(tooLarge('docx', 51 * 1024 * 1024)).toBe(true)
    expect(tooLarge('video', 5e9)).toBe(false)
    expect(tooLarge('text', undefined)).toBe(false)
    expect(READ_LIMIT.other).toBe(0)
  })

  it('badges a file with its ending and a colour for its kind', () => {
    expect(badgeOf('Report.pdf', 'pdf')).toEqual({ label: 'PDF', color: '#d64545' })
    expect(badgeOf('Deck.pptx', 'office').label).toBe('PPTX')
    expect(badgeOf('Old.odt', 'office').color).toBe('#2b6cd4')
    expect(badgeOf('Old.ods', 'office').color).toBe('#1f8a4c')
    expect(badgeOf('Model.blend', 'other').label).toBe('BLEN')
    expect(badgeOf('README', 'text').label).toBe('TEXT')
    expect(badgeOf('x', 'other').label).toBe('FILE')
    for (const k of ['video', 'audio', 'eml', 'zip', 'ics', 'vcf', 'image', 'csv', 'docx'] as const)
      expect(badgeOf(`a.${k}`, k).color).toMatch(/^#/)
  })
})
