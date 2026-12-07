import {
  Download,
  File,
  FileArchive,
  FileAudio,
  FileImage,
  FilePen,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Presentation,
  ExternalLink,
  Link2,
  Globe,
  MoreHorizontal
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Menu, MenuItem, MenuSeparator, anchorFrom, type Anchor } from '../common/Menu'
import { copyText } from '@renderer/sync/actions'
import { copyPublicLink, downloadToComputer, fileLink, openInNextcloud } from '@renderer/sync/files'
import { isOfficeDocument, openOfficeDocument, useOfficeApp } from '@renderer/sync/office'
import { media } from '@shared/ipc'
import type { RichObjectParameter } from '@shared/talk-types'
import { formatBytes } from '@renderer/lib/messages'
import { setApp } from '@renderer/store/app'
import { isWhiteboard, openSharedWhiteboard } from '@renderer/sync/whiteboard'

export function FileTypeIcon({ mime }: { mime?: string }) {
  const m = mime ?? ''
  if (m.startsWith('image/')) return <FileImage size={20} />
  if (m.startsWith('video/')) return <FileVideo size={20} />
  if (m.startsWith('audio/')) return <FileAudio size={20} />
  if (m.includes('pdf') || m.startsWith('text/') || m.includes('document') || m.includes('word')) {
    return <FileText size={20} />
  }
  if (m.includes('sheet') || m.includes('excel') || m.includes('csv')) return <FileSpreadsheet size={20} />
  if (m.includes('presentation') || m.includes('powerpoint')) return <Presentation size={20} />
  if (m.includes('zip') || m.includes('tar') || m.includes('compressed')) return <FileArchive size={20} />
  return <File size={20} />
}

export function Attachments({
  accountId,
  token,
  files,
  cards
}: {
  accountId: string
  /** The conversation they're shared in (whiteboards open on its call's stage) */
  token?: string
  files: RichObjectParameter[]
  /** Several files sent together: each a card, pictures too (with a small preview) */
  cards?: boolean
}) {
  const { t } = useTranslation('chat')
  const [menu, setMenu] = useState<{ anchor: Anchor; file: RichObjectParameter } | null>(null)
  if (!files.length) return null
  const onMenu = (f: RichObjectParameter) => (e: React.MouseEvent) => {
    e.preventDefault()
    setMenu({ anchor: { x: e.clientX, y: e.clientY }, file: f })
  }
  // Download and More actions, shown on the file when pointed at, as in Mattermost
  const actions = (f: RichObjectParameter) => (
    <span className="attachment-actions">
      {typeof f.path === 'string' && (
        <button
          title={t('attachments.downloadFile', { name: f.name })}
          aria-label={t('attachments.downloadFile', { name: f.name })}
          onClick={(e) => {
            e.stopPropagation()
            void downloadToComputer(accountId, f.path as string, f.name)
          }}
        >
          <Download size={16} />
        </button>
      )}
      <button
        title={t('attachments.moreActions')}
        aria-label={t('attachments.moreActions')}
        onClick={(e) => {
          e.stopPropagation()
          setMenu({ anchor: anchorFrom(e.currentTarget, 'right'), file: f })
        }}
      >
        <MoreHorizontal size={16} />
      </button>
    </span>
  )
  return (
    <div className={`attachments${cards ? ' cards' : ''}`}>
      {menu && (
        <FileMenu accountId={accountId} file={menu.file} anchor={menu.anchor} onClose={() => setMenu(null)} />
      )}
      {files.map((f) => {
        const isImage = f['preview-available'] === 'yes' && (f.mimetype?.startsWith('image/') ?? false)
        const showImage = (): void =>
          setApp({
            modal: { type: 'image', src: media.preview(accountId, f.id, 2048), name: f.name, link: f.link }
          })
        if (isImage && !cards) {
          return (
            <span key={f.id} className="attachment-image-wrap">
              <img
                className="attachment-image"
                src={media.preview(accountId, f.id, 800)}
                alt={f.name}
                title={f.name}
                loading="lazy"
                onContextMenu={onMenu(f)}
                onClick={showImage}
              />
              {actions(f)}
            </span>
          )
        }
        // Voice messages and other sounds play right here
        if (f.mimetype?.startsWith('audio/') && typeof f.path === 'string') {
          return (
            <div key={f.id} className="attachment-audio" title={f.name} onContextMenu={onMenu(f)}>
              <span className="file-icon">
                <FileTypeIcon mime={f.mimetype} />
              </span>
              <audio controls preload="metadata" src={media.audio(accountId, f.path)} />
              {actions(f)}
            </div>
          )
        }
        const ext = f.name.includes('.') ? f.name.split('.').pop()?.toUpperCase() : ''
        const board = isWhiteboard({ name: f.name, mime: f.mimetype })
        const officeDoc = !board && isOfficeDocument({ name: f.name, mime: f.mimetype })
        const path = typeof f.path === 'string' ? f.path : undefined
        const open = (): void =>
          isImage
            ? showImage()
            : board && token
              ? openSharedWhiteboard(accountId, token, { fileId: f.id, name: f.name, path })
              : officeDoc
                ? openOfficeDocument(accountId, { fileId: f.id, name: f.name, path, mime: f.mimetype })
                : openInNextcloud(accountId, f.link ?? fileLink(accountId, f.id))
        return (
          <div
            key={f.id}
            className="attachment-file"
            role="button"
            tabIndex={0}
            onContextMenu={onMenu(f)}
            onClick={open}
            onKeyDown={(e) => {
              if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault()
                open()
              }
            }}
            title={
              isImage
                ? f.name
                : board
                  ? t('attachments.openWhiteboard', { name: f.name })
                  : officeDoc
                    ? t('attachments.openFile', { name: f.name })
                    : t('attachments.openInNextcloudFile', { name: f.name })
            }
          >
            {isImage ? (
              <img className="file-thumb" src={media.preview(accountId, f.id, 128)} alt="" loading="lazy" />
            ) : (
              <span className={`file-icon${board ? ' board' : ''}`}>
                {board ? <Presentation size={20} /> : <FileTypeIcon mime={f.mimetype} />}
              </span>
            )}
            <span className="file-text">
              <div className="file-name">{f.name}</div>
              <div className="file-meta">{[ext, formatBytes(f.size)].filter(Boolean).join(' · ')}</div>
            </span>
            {actions(f)}
          </div>
        )
      })}
    </div>
  )
}

/**
 * A file's actions, from right-clicking it or its More actions button: open it in Nextcloud (or
 * straight in Nextcloud Office), download it, or share a link to it
 */
function FileMenu({
  accountId,
  file,
  anchor,
  onClose
}: {
  accountId: string
  file: RichObjectParameter
  anchor: Anchor
  onClose: () => void
}) {
  const { t } = useTranslation('chat')
  const office = useOfficeApp(accountId, { name: file.name, mime: file.mimetype })
  const act = (fn: () => void) => () => {
    onClose()
    fn()
  }
  const link = file.link ?? fileLink(accountId, file.id)
  return (
    <Menu anchor={anchor} onClose={onClose}>
      <MenuItem
        icon={<FileText size={18} />}
        label={t('attachments.openInNextcloud')}
        hint={t('attachments.inAWindow')}
        onClick={act(() => openInNextcloud(accountId, link))}
      />
      {office && (
        <MenuItem
          icon={<FilePen size={18} />}
          label={t('attachments.openIn', { app: office.name })}
          hint={t('attachments.here')}
          onClick={act(() =>
            openOfficeDocument(accountId, {
              fileId: file.id,
              name: file.name,
              path: typeof file.path === 'string' ? file.path : undefined,
              mime: file.mimetype
            })
          )}
        />
      )}
      {typeof file.path === 'string' && (
        <MenuItem
          icon={<Download size={18} />}
          label={t('attachments.download')}
          hint={t('attachments.toDownloads')}
          onClick={act(() => void downloadToComputer(accountId, file.path as string, file.name))}
        />
      )}
      <MenuItem
        icon={<ExternalLink size={18} />}
        label={t('attachments.openInBrowser')}
        onClick={act(() => void window.hubbub.app.openExternal(link))}
      />
      <MenuSeparator />
      <MenuItem
        icon={<Link2 size={18} />}
        label={t('attachments.copyLink')}
        hint={t('attachments.forPeopleWhoCanSee')}
        onClick={act(() => void copyText(link, t('attachments.linkCopied')))}
      />
      {typeof file.path === 'string' && (
        <MenuItem
          icon={<Globe size={18} />}
          label={t('attachments.publicLink')}
          onClick={act(() => void copyPublicLink(accountId, file.path as string))}
        />
      )}
    </Menu>
  )
}
