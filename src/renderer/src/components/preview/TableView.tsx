import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { parseCsv } from '@renderer/lib/csv'
import { READ_LIMIT } from '@renderer/lib/preview-kind'
import { readXlsx, type Sheet } from '@renderer/lib/xlsx'
import { FindBar, NotShown, Spinner, decodeText, useBytes, useFind, type ViewProps } from './parts'

// Tables in the file viewer: a csv file, or each sheet of an Excel workbook (picked above it), read only.
// Only so many rows are shown; a note says how many there are in all.

const MAX_ROWS = 2000

export function CsvView(props: ViewProps) {
  const { t } = useTranslation('files')
  const bytes = useBytes(props.item, READ_LIMIT.csv)
  const table = useMemo(
    () =>
      bytes.state === 'ready'
        ? parseCsv(decodeText(bytes.data), { maxRows: MAX_ROWS, name: props.item.name })
        : null,
    [bytes, props.item.name]
  )
  if (bytes.state === 'loading') return <Spinner />
  if (!table) return <NotShown item={props.item} kind={props.kind} bytes={bytes} />
  return (
    <Table
      register={props.register}
      rows={table.rows}
      note={
        table.truncated ? t('preview.rowsCut', { shown: table.rows.length, count: table.total }) : undefined
      }
    />
  )
}

export function XlsxView(props: ViewProps) {
  const { t } = useTranslation('files')
  const bytes = useBytes(props.item, READ_LIMIT.xlsx)
  const [sheet, setSheet] = useState(0)
  const book = useMemo((): Sheet[] | Error | null => {
    if (bytes.state !== 'ready') return null
    try {
      return readXlsx(bytes.data, MAX_ROWS)
    } catch (err) {
      return err instanceof Error ? err : new Error(String(err))
    }
  }, [bytes])
  if (bytes.state === 'loading') return <Spinner />
  if (!book) return <NotShown item={props.item} kind={props.kind} bytes={bytes} />
  if (book instanceof Error || !book.length)
    return (
      <NotShown
        item={props.item}
        kind={props.kind}
        bytes={{ state: 'error', error: book instanceof Error ? book.message : t('preview.noSheets') }}
      />
    )
  const shown = book[Math.min(sheet, book.length - 1)]
  return (
    <Table
      key={sheet}
      register={props.register}
      rows={shown.rows}
      note={
        shown.truncated ? t('preview.rowsCut', { shown: shown.rows.length, count: shown.total }) : undefined
      }
      tools={
        book.length > 1 && (
          <label className="fv-sheets">
            <span>{t('preview.sheet')}</span>
            <select className="input" value={sheet} onChange={(e) => setSheet(Number(e.target.value))}>
              {book.map((s, i) => (
                <option key={i} value={i}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )
      }
    />
  )
}

/** Column names as a spreadsheet has them: A … Z, AA … */
const columnName = (i: number): string => {
  let n = i + 1
  let s = ''
  while (n > 0) {
    const r = (n - 1) % 26
    s = String.fromCharCode(65 + r) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

function Table({
  rows,
  note,
  tools,
  register
}: {
  rows: string[][]
  note?: string
  tools?: React.ReactNode
  register: ViewProps['register']
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const find = useFind(scroller, rows)
  useEffect(() => register({ find: find.show, scroller: () => scroller.current }), [register, find.show])
  const columns = useMemo(() => rows.reduce((n, r) => Math.max(n, r.length), 0), [rows])
  return (
    <div className="fv-doc-wrap">
      <div className="fv-doc-tools">
        {tools}
        {note && <span className="fv-doc-label">{note}</span>}
        <FindBar find={find} />
      </div>
      <div className="fv-table-scroll" ref={scroller} tabIndex={-1}>
        <table className="fv-table">
          <thead>
            <tr>
              <th />
              {Array.from({ length: columns }, (_, i) => (
                <th key={i}>{columnName(i)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <th>{i + 1}</th>
                {Array.from({ length: columns }, (_, c) => (
                  <td key={c}>{r[c] ?? ''}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
