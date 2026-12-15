import { describe, expect, it } from 'vitest'
import { zipSync, strToU8 } from 'fflate'
import { columnOf, readXlsx, serialDate } from './xlsx'

const NS =
  'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'

function book(sheets: Record<string, string>, extra: Record<string, string> = {}): Uint8Array {
  const names = Object.keys(sheets)
  return zipSync({
    'xl/workbook.xml': strToU8(
      `<workbook ${NS}><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<Relationships>${names.map((_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/s${i + 1}.xml"/>`).join('')}</Relationships>`
    ),
    ...Object.fromEntries(
      names.map((n, i) => [
        `xl/worksheets/s${i + 1}.xml`,
        strToU8(`<worksheet ${NS}><sheetData>${sheets[n]}</sheetData></worksheet>`)
      ])
    ),
    ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, strToU8(v)]))
  })
}

describe('Excel workbooks as tables', () => {
  it('reads each sheet’s values: shared, inline and formula strings, numbers, booleans', () => {
    const data = book(
      {
        Budget:
          '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>' +
          '<row r="2"><c r="A2" t="inlineStr"><is><t>Desk &amp; chair</t></is></c><c r="B2"><v>12.5</v></c><c r="C2" t="b"><v>1</v></c></row>' +
          '<row r="4"><c r="A4" t="str"><f>A1</f><v>Item</v></c><c r="B4" t="e"><v>#DIV/0!</v></c></row>',
        Empty: '<row r="1"><c r="A1"/></row>'
      },
      {
        'xl/sharedStrings.xml':
          '<sst><si><t>Item</t></si><si><r><t>Co</t></r><r><t xml:space="preserve">st</t></r></si></sst>'
      }
    )
    const sheets = readXlsx(data)
    expect(sheets.map((s) => s.name)).toEqual(['Budget', 'Empty'])
    expect(sheets[0].rows).toEqual([
      ['Item', '', 'Cost'],
      ['Desk & chair', '12.5', 'TRUE'],
      [],
      ['Item', '#DIV/0!']
    ])
    expect(sheets[0].total).toBe(3)
    expect(sheets[1].rows).toEqual([])
  })

  it('shows numbers in a date format as dates', () => {
    const data = book(
      {
        Dates:
          '<row r="1"><c r="A1" s="1"><v>46372</v></c><c r="B1" s="2"><v>46372.5</v></c><c r="C1"><v>46372</v></c></row>'
      },
      {
        'xl/styles.xml':
          '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="yyyy-mm-dd hh:mm"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/></cellXfs></styleSheet>'
      }
    )
    expect(readXlsx(data)[0].rows[0]).toEqual(['2026-12-16', '2026-12-16 12:00', '46372'])
  })

  it('keeps only so many rows', () => {
    const rows = Array.from(
      { length: 5 },
      (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>${i}</v></c></row>`
    ).join('')
    const s = readXlsx(book({ S: rows }), 2)[0]
    expect(s.rows).toEqual([['0'], ['1']])
    expect(s.total).toBe(5)
    expect(s.truncated).toBe(true)
  })

  it('throws for a zip that isn’t a workbook', () => {
    expect(() => readXlsx(zipSync({ 'a.txt': strToU8('x') }))).toThrow('Not a workbook')
  })

  it('reads cell references and date numbers', () => {
    expect(columnOf('A1')).toBe(0)
    expect(columnOf('Z9')).toBe(25)
    expect(columnOf('AA10')).toBe(26)
    expect(serialDate(25569)).toBe('1970-01-01')
  })
})
