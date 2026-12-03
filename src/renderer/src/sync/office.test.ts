import { describe, expect, it, vi } from 'vitest'

vi.mock('@renderer/api/nextcloud', () => ({ nextcloud: () => ({}) }))
vi.mock('@renderer/api/talk', () => ({ talk: () => ({}) }))
vi.mock('@renderer/store/app', () => ({ placeRhsIn: () => undefined, setApp: () => undefined, useApp: {} }))
vi.mock('./files', () => ({ fileLink: () => '' }))

const { chooseOfficeApp, isOfficeDocument } = await import('./office')

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const ODS = 'application/vnd.oasis.opendocument.spreadsheet'

const app = (id: 'richdocuments' | 'eurooffice' | 'onlyoffice', mimes: string[]) => ({
  id,
  name: id,
  mimes: new Set(mimes),
  direct: true
})

describe('isOfficeDocument', () => {
  it('knows documents, spreadsheets and presentations by ending or type', () => {
    for (const name of ['a.docx', 'b.XLSX', 'c.pptx', 'd.odt', 'e.ods', 'f.odp', 'g.doc', 'h.rtf'])
      expect(isOfficeDocument({ name })).toBe(true)
    expect(isOfficeDocument({ name: 'report', mime: DOCX })).toBe(true)
    expect(isOfficeDocument({ name: 'sheet', mime: ODS })).toBe(true)
  })

  it('leaves other files alone', () => {
    for (const name of ['a.pdf', 'b.md', 'c.txt', 'd.png', 'e.whiteboard', 'f.csv'])
      expect(isOfficeDocument({ name })).toBe(false)
  })
})

describe('chooseOfficeApp', () => {
  const office = app('richdocuments', [DOCX, ODS])
  const euro = app('eurooffice', [DOCX])

  it('takes the first app that opens the type, in the order preferred', () => {
    expect(chooseOfficeApp([office, euro], { name: 'a.docx', mime: DOCX })).toBe(office)
    expect(chooseOfficeApp([euro, office], { name: 'b.ods', mime: ODS })).toBe(office)
  })

  it('takes the first app for a document whose type is not known', () => {
    expect(chooseOfficeApp([euro, office], { name: 'a.docx' })).toBe(euro)
    expect(chooseOfficeApp([euro], { name: 'a.docx', mime: 'application/octet-stream' })).toBe(euro)
  })

  it('has none without an office app, or for a type no app opens', () => {
    expect(chooseOfficeApp([], { name: 'a.docx', mime: DOCX })).toBeNull()
    expect(chooseOfficeApp([euro], { name: 'b.ods', mime: ODS })).toBeNull()
    expect(chooseOfficeApp([office], { name: 'c.pdf', mime: 'application/pdf' })).toBeNull()
  })
})
