import {
  File,
  FileArchive,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Presentation,
  ExternalLink,
  Link2,
  Globe
} from 'lucide-react'
import { useState } from 'react'
import { Menu, MenuItem, type Anchor } from '../common/Menu'
import { copyText } from '@renderer/sync/actions'
import { copyPublicLink, fileLink, openInNextcloud } from '@renderer/sync/files'
import { media } from '@shared/ipc'
import type { RichObjectParameter } from '@shared/talk-types'
import { formatBytes } from '@renderer/lib/messages'
import { setApp } from '@renderer/store/app'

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

export function Attachments({ accountId, files }: { accountId: string; files: RichObjectParameter[] }) {
  const [menu, setMenu] = useState<{ anchor: Anchor; file: RichObjectParameter } | null>(null)
  if (!files.length) return null
  const onMenu = (f: RichObjectParameter) => (e: React.MouseEvent) => {
    e.preventDefault()
    setMenu({ anchor: { x: e.clientX, y: e.clientY }, file: f })
  }
  return (
    <div className="attachments">
      {menu && (
        <FileMenu accountId={accountId} file={menu.file} anchor={menu.anchor} onClose={() => setMenu(null)} />
      )}
      {files.map((f) => {
        const isImage = f['preview-available'] === 'yes' && (f.mimetype?.startsWith('image/') ?? false)
        if (isImage) {
          return (
            <img
              key={f.id}
              className="attachment-image"
              src={media.preview(accountId, f.id, 800)}
              alt={f.name}
              title={f.name}
              loading="lazy"
              onContextMenu={onMenu(f)}
              onClick={() =>
                setApp({
                  modal: {
                    type: 'image',
                    src: media.preview(accountId, f.id, 2048),
                    name: f.name,
                    link: f.link
                  }
                })
              }
            />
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
            </div>
          )
        }
        const ext = f.name.includes('.') ? f.name.split('.').pop()?.toUpperCase() : ''
        return (
          <button
            key={f.id}
            className="attachment-file"
            onContextMenu={onMenu(f)}
            onClick={() => openInNextcloud(accountId, f.link ?? fileLink(accountId, f.id))}
            title={`Open ${f.name}`}
          >
            <span className="file-icon">
              <FileTypeIcon mime={f.mimetype} />
            </span>
            <span style={{ minWidth: 0 }}>
              <div className="file-name">{f.name}</div>
              <div className="file-meta">{[ext, formatBytes(f.size)].filter(Boolean).join(' · ')}</div>
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** Right-click on a file in a message: open it (here or in the browser), or share a link to it */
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
  const act = (fn: () => void) => () => {
    onClose()
    fn()
  }
  const link = file.link ?? fileLink(accountId, file.id)
  return (
    <Menu anchor={anchor} onClose={onClose}>
      <MenuItem
        icon={<FileText size={18} />}
        label="Open"
        hint="in Nextcloud, in a window"
        onClick={act(() => openInNextcloud(accountId, link))}
      />
      <MenuItem
        icon={<ExternalLink size={18} />}
        label="Open in browser"
        onClick={act(() => void window.hubbub.app.openExternal(link))}
      />
      <MenuItem
        icon={<Link2 size={18} />}
        label="Copy link"
        hint="for people who can see it"
        onClick={act(() => void copyText(link, 'Link copied'))}
      />
      {typeof file.path === 'string' && (
        <MenuItem
          icon={<Globe size={18} />}
          label="Create a public link and copy it"
          onClick={act(() => void copyPublicLink(accountId, file.path as string))}
        />
      )}
    </Menu>
  )
}
