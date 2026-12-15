import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FilePen } from 'lucide-react'
import { media } from '@shared/ipc'
import { READ_LIMIT } from '@renderer/lib/preview-kind'
import { canEdit, editItem } from '@renderer/sync/preview'
import { MailFrame } from '../mail/MailFrame'
import { FileCard, NotShown, Spinner, useBytes, type ViewProps } from './parts'
import { ZoomImage } from './ImageView'
import { XlsxView } from './TableView'

// Office documents in the file viewer, read only, with "Open to edit" as before: the server's picture of
// the document when Nextcloud can make one; else a Word document (.docx) made into HTML here (made safe as a
// mail is, and shown in a frame where nothing runs) and a workbook (.xlsx) as tables; other kinds get a card.

/** "Open to edit": in the server's office app (a mail's attachment: in this computer's app) */
function EditButton({ item }: Pick<ViewProps, 'item'>) {
  const { t } = useTranslation('files')
  if (!canEdit(item)) return null
  return (
    <button className="btn btn-primary" onClick={() => editItem(item)}>
      <FilePen size={16} /> {t('preview.openToEdit')}
    </button>
  )
}

/** The server's picture of the document (its first page), when Nextcloud can make one */
const serverPicture = (props: ViewProps): string | null => {
  const s = props.item.source
  return s.kind === 'files' && s.fileId && props.item.hasPreview
    ? media.preview(s.accountId, s.fileId, 2048)
    : null
}

function ServerPicture(props: ViewProps & { src: string; onBackdrop: () => void }) {
  const { t } = useTranslation('files')
  return (
    <div className="fv-office">
      <div className="fv-office-bar">
        <span>{t('preview.readOnly')}</span>
        <EditButton item={props.item} />
      </div>
      <ZoomImage
        src={props.src}
        name={props.item.name}
        register={props.register}
        onBackdrop={props.onBackdrop}
      />
    </div>
  )
}

export function OfficeView(props: ViewProps & { onBackdrop: () => void }) {
  const { t } = useTranslation('files')
  const picture = serverPicture(props)
  if (picture) return <ServerPicture {...props} src={picture} />
  if (props.kind === 'docx') return <DocxView {...props} />
  if (props.kind === 'xlsx')
    return (
      <div className="fv-office">
        <div className="fv-office-bar">
          <span>{t('preview.readOnly')}</span>
          <EditButton item={props.item} />
        </div>
        <XlsxView {...props} />
      </div>
    )
  return (
    <FileCard item={props.item} kind={props.kind} note={t('preview.noOfficePreview')}>
      <EditButton item={props.item} />
    </FileCard>
  )
}

function DocxView(props: ViewProps) {
  const { t } = useTranslation('files')
  const bytes = useBytes(props.item, READ_LIMIT.docx)
  const [html, setHtml] = useState<string | Error | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const { register } = props
  useEffect(() => register({ scroller: () => scroller.current }), [register])
  useEffect(() => {
    if (bytes.state !== 'ready') return
    let current = true
    setHtml(null)
    void (async () => {
      try {
        const mammoth = (await import('mammoth')).default
        const data = bytes.data
        const out = await mammoth.convertToHtml({
          arrayBuffer: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
        })
        // Made safe in the main process, as a mail's HTML is
        const safe = await window.hubbub.preview.safeHtml(out.value)
        if (current) setHtml(safe)
      } catch (err) {
        if (current) setHtml(err instanceof Error ? err : new Error(String(err)))
      }
    })()
    return () => {
      current = false
    }
  }, [bytes])
  if (bytes.state !== 'ready')
    return bytes.state === 'loading' ? <Spinner /> : <NotShown {...props} bytes={bytes} />
  if (html === null) return <Spinner />
  if (html instanceof Error) return <NotShown {...props} bytes={{ state: 'error', error: html.message }} />
  return (
    <div className="fv-office">
      <div className="fv-office-bar">
        <span>{t('preview.readOnlyHere')}</span>
        <EditButton item={props.item} />
      </div>
      <div className="fv-doc fv-paper-scroll" ref={scroller} tabIndex={-1}>
        <div className="fv-paper">
          <MailFrame html={html} plain={false} />
        </div>
      </div>
    </div>
  )
}
