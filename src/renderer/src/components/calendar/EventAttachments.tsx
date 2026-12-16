import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRight, FolderOpen, Paperclip, Upload, X } from 'lucide-react'
import { FolderIcon } from '../common/FolderIcon'
import type { EventAttachment } from '@renderer/lib/caldav'
import { crumbs, folderBadge, parseFolder, type DavFile } from '@renderer/lib/files'
import { showToast, useApp } from '@renderer/store/app'
import { trackedUpload } from '@renderer/store/uploads'
import { openInNextcloud } from '@renderer/sync/files'
import { FileTypeIcon } from '../channel/Attachments'
import { UploadProgressList } from '../common/UploadProgress'

// Files attached to an event, as in Nextcloud Calendar: uploaded from the computer into your Calendar
// folder, or chosen from your Nextcloud files. The event keeps a link to each; shared with the invitees
// by link when it's saved (see the event dialog).

import { useDropTarget } from '../common/drop'

const FOLDER = '/Calendar'

const errorText = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

export const baseName = (a: EventAttachment): string => a.name.split('/').pop() || a.name

/** An attachment for a file of yours: linked to it in Nextcloud, by its path */
function attachmentFor(server: string, f: DavFile): EventAttachment {
  return {
    url: `${server.replace(/\/+$/, '')}/f/${f.fileId}`,
    name: f.path,
    mime: f.mime,
    fileId: f.fileId,
    hasPreview: f.hasPreview
  }
}

export function EventAttachments({
  accountId,
  attachments,
  onChange
}: {
  accountId: string
  attachments: EventAttachment[]
  onChange: (next: EventAttachment[]) => void
}) {
  const { t } = useTranslation(['calendar', 'common'])
  const server = useApp((s) => s.accounts[accountId]?.info.serverUrl ?? '')
  const userId = useApp((s) => s.accounts[accountId]?.info.userId ?? '')
  const input = useRef<HTMLInputElement>(null)
  const [picking, setPicking] = useState(false)
  // The latest list, for uploads that finish after others changed it
  const current = useRef(attachments)
  current.current = attachments

  const add = (a: EventAttachment): void => {
    if (current.current.some((x) => (x.fileId && x.fileId === a.fileId) || x.name === a.name)) {
      showToast(t('attachments.already', { name: baseName(a) }))
      return
    }
    onChange([...current.current, a])
  }

  const upload = async (files: File[]): Promise<void> => {
    // The Calendar folder, as Nextcloud Calendar keeps attachments; made when missing
    await window.hubbub.filesChange(accountId, { kind: 'mkdir', path: FOLDER }).catch(() => undefined)
    for (const file of files) {
      try {
        const res = await trackedUpload(
          {
            accountId,
            remotePath: `${FOLDER}/${file.name}`,
            data: await file.arrayBuffer(),
            contentType: file.type || undefined
          },
          { kind: 'event' },
          file.name
        )
        if (res.cancelled) continue
        if (!res.ok) throw new Error(res.error ?? `HTTP ${res.status}`)
        const listed = parseFolder(await window.hubbub.filesList(accountId, FOLDER), userId)
        const f = listed.find((x) => x.path === res.path)
        if (!f?.fileId) throw new Error(t('attachments.notFound'))
        add(attachmentFor(server, f))
      } catch (err) {
        showToast(t('attachments.failed', { name: file.name, error: errorText(err) }), 'error')
      }
    }
  }

  // A file dragged here from Files: attached, linked to it in Nextcloud
  const drop = useDropTarget(['file'], (item) => {
    if (item.kind !== 'file' || !item.fileId) return
    add({
      url: `${server.replace(/\/+$/, '')}/f/${item.fileId}`,
      name: item.path,
      mime: item.mime,
      fileId: String(item.fileId),
      hasPreview: false
    })
  })

  return (
    <div className={`ev-attachments${drop.over ? ' drop-target' : ''}`} {...drop.props}>
      {attachments.map((a) => (
        <div key={a.fileId ?? a.url} className="ev-attachment">
          <span className="file-icon">
            <FileTypeIcon mime={a.mime} />
          </span>
          <button
            className="ev-attachment-name"
            title={t('attachments.open', { name: baseName(a) })}
            onClick={() =>
              a.url.startsWith(server)
                ? openInNextcloud(accountId, a.url)
                : void window.hubbub.app.openExternal(a.url)
            }
          >
            {baseName(a)}
          </button>
          {a.sharedTypes?.split(',').includes('3') && (
            <span className="ev-attachment-note">{t('attachments.sharedByLink')}</span>
          )}
          <button
            className="icon-btn small"
            title={t('attachments.remove')}
            onClick={() => onChange(attachments.filter((x) => x !== a))}
          >
            <X size={14} />
          </button>
        </div>
      ))}
      <UploadProgressList
        accountId={accountId}
        match={(u) => u.target.kind === 'event'}
        className="ev-uploads"
      />
      <div className="ev-attachment-add">
        <button className="link-btn" onClick={() => input.current?.click()}>
          <Upload size={14} /> {t('attachments.upload')}
        </button>
        <button className="link-btn" onClick={() => setPicking(!picking)}>
          <FolderOpen size={14} /> {picking ? t('attachments.closeFiles') : t('attachments.chooseFiles')}
        </button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])]
            e.target.value = ''
            void upload(files)
          }}
        />
      </div>
      {picking && (
        <FilePicker
          accountId={accountId}
          userId={userId}
          onPick={(f) => {
            add(attachmentFor(server, f))
            setPicking(false)
          }}
        />
      )}
    </div>
  )
}

/** Your Nextcloud files, folder by folder, to choose one (inside the dialog: a dialog can't open another) */
function FilePicker({
  accountId,
  userId,
  onPick
}: {
  accountId: string
  userId: string
  onPick: (f: DavFile) => void
}) {
  const { t } = useTranslation(['calendar', 'common'])
  const [path, setPath] = useState('/')
  const [entries, setEntries] = useState<DavFile[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    setEntries(null)
    setError(null)
    window.hubbub
      .filesList(accountId, path)
      .then((xml) => current && setEntries(parseFolder(xml, userId)))
      .catch((err: unknown) => current && setError(errorText(err)))
    return () => {
      current = false
    }
  }, [accountId, userId, path])
  return (
    <div className="ev-picker">
      <div className="files-crumbs">
        {crumbs(path).map((c, i, all) => (
          <span key={c.path} className="files-crumb">
            <button onClick={() => setPath(c.path)} disabled={i === all.length - 1}>
              {i === 0 ? t('attachments.allFiles') : c.name}
            </button>
            {i < all.length - 1 && <ChevronRight size={13} />}
          </span>
        ))}
      </div>
      <div className="files-picker-list">
        {error && <div className="files-empty">{error}</div>}
        {!error && !entries && <div className="files-empty">{t('common:status.loading')}</div>}
        {entries?.length === 0 && <div className="files-empty">{t('attachments.empty')}</div>}
        {entries?.map((f) => (
          <button
            key={f.path}
            className="files-picker-item"
            onClick={() => (f.folder ? setPath(f.path) : f.fileId && onPick(f))}
            title={
              f.folder ? t('attachments.open', { name: f.name }) : t('attachments.attach', { name: f.name })
            }
          >
            {f.folder ? <FolderIcon size={18} badge={folderBadge(f)} /> : <Paperclip size={16} />}
            <span>{f.name}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
