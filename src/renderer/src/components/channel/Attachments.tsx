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
import { FolderIcon } from '../common/FolderIcon'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Menu, MenuItem, MenuSeparator, anchorFrom, type Anchor } from '../common/Menu'
import { copyText } from '@renderer/sync/actions'
import { copyPublicLink, downloadToComputer, fileLink, openInNextcloud } from '@renderer/sync/files'
import { openOfficeDocument, useOfficeApp } from '@renderer/sync/office'
import { media } from '@shared/ipc'
import type { RichObjectParameter } from '@shared/talk-types'
import { formatBytes } from '@renderer/lib/messages'
import { openChatFile, previewChatFile } from '@renderer/sync/preview'
import { isWhiteboard } from '@renderer/sync/whiteboard'
import { isPicture, pictureGrid, tilePreviewSize, type PictureGrid } from '@renderer/lib/picture-grid'
import { usePrefs } from '@renderer/store/prefs'

export function FileTypeIcon({ mime }: { mime?: string }) {
  const m = mime ?? ''
  if (m === 'httpd/unix-directory') return <FolderIcon size={22} />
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
  /**
   * Several files sent together: each a card, pictures too (with a small preview), or with the grid chosen
   * (Settings → Appearance → Conversations), the pictures as tiles over the other files' cards
   */
  cards?: boolean
}) {
  const { t } = useTranslation('chat')
  const [menu, setMenu] = useState<{ anchor: Anchor; file: RichObjectParameter } | null>(null)
  const groupedPictures = usePrefs((s) => s.groupedPictures)
  const grid = pictureGrid(files, !!cards, groupedPictures)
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
  // In the file viewer, stepping through what the conversation shared
  const showImage = (f: RichObjectParameter) => (): void => previewChatFile(accountId, token, f)
  /** A file as a card, a player, or (`large`) a picture at its size */
  const file = (f: RichObjectParameter, large: boolean) => {
    const isImage = isPicture(f)
    if (isImage && large) {
      return (
        <span key={f.id} className="attachment-image-wrap">
          <img
            className="attachment-image"
            src={media.preview(accountId, f.id, 800)}
            alt={f.name}
            title={f.name}
            loading="lazy"
            onContextMenu={onMenu(f)}
            onClick={showImage(f)}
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
    const open = (): void => (isImage ? showImage(f)() : openChatFile(accountId, token, f))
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
              : t('attachments.openFile', { name: f.name })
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
  }
  const menuOpen = menu && (
    <FileMenu accountId={accountId} file={menu.file} anchor={menu.anchor} onClose={() => setMenu(null)} />
  )
  if (!grid) {
    return (
      <div className={`attachments${cards ? ' cards' : ''}`}>
        {menuOpen}
        {files.map((f) => file(f, !cards))}
      </div>
    )
  }
  // The pictures (one alone large, as if sent alone), then the other files' cards under them
  return (
    <div className="attachments">
      {menuOpen}
      {grid.tiles.length === 1 ? (
        file(grid.tiles[0], true)
      ) : (
        <PictureTiles
          accountId={accountId}
          grid={grid}
          onOpen={(f) => showImage(f)()}
          onMenu={onMenu}
          actions={actions}
        />
      )}
      {grid.rest.length > 0 && (
        <div className="attachments cards attachment-rest">{grid.rest.map((f) => file(f, false))}</div>
      )}
    </div>
  )
}

/**
 * Pictures sent together as tiles, two by two (of three, the third across); of more than four, the fourth
 * says how many more and opens the first of them. Pointing at a tile shows its name and size, Download and
 * More actions; right-clicking it, the same menu as a file card's.
 */
function PictureTiles({
  accountId,
  grid,
  onOpen,
  onMenu,
  actions
}: {
  accountId: string
  grid: PictureGrid
  onOpen: (f: RichObjectParameter) => void
  onMenu: (f: RichObjectParameter) => (e: React.MouseEvent) => void
  actions: (f: RichObjectParameter) => React.ReactNode
}) {
  const { t } = useTranslation('chat')
  return (
    <div className="attachment-grid">
      {grid.tiles.map((f, i) => {
        const wide = grid.wide && i === 2
        // Of more than four, the last tile shown opens the first not shown
        const more = i === grid.tiles.length - 1 && grid.more > 0 ? (grid.next ?? null) : null
        const open = (): void => onOpen(more ?? f)
        const size = formatBytes(f.size)
        return (
          <div
            key={f.id}
            className={`attachment-tile${wide ? ' wide' : ''}${more ? ' more' : ''}`}
            role="button"
            tabIndex={0}
            aria-label={more ? t('attachments.morePictures', { count: grid.more }) : f.name}
            onContextMenu={more ? undefined : onMenu(f)}
            onClick={open}
            onKeyDown={(e) => {
              if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault()
                open()
              }
            }}
          >
            <img src={media.preview(accountId, f.id, tilePreviewSize(wide))} alt="" loading="lazy" />
            {more ? (
              <span className="tile-more" aria-hidden="true">
                +{grid.more}
              </span>
            ) : (
              <>
                <span className="tile-caption" aria-hidden="true">
                  <span className="tile-name">{f.name}</span>
                  {size && <span className="tile-size">{` · ${size}`}</span>}
                </span>
                {actions(f)}
              </>
            )}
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
