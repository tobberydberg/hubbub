import { useEffect, useRef, useState, type DragEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Download,
  FileText,
  FolderOpen,
  Laptop,
  MoreHorizontal,
  Paperclip,
  Trash2,
  Upload
} from 'lucide-react'
import { media } from '@shared/ipc'
import type { DeckCard } from '@renderer/lib/deck'
import { attachmentFile, type DeckAttachment } from '@renderer/lib/deck-attachments'
import { dateLocale } from '@renderer/lib/locale'
import { formatBytes } from '@renderer/lib/messages'
import { opensOutside } from '@renderer/lib/open-outside'
import { setApp, useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import {
  attachFromFiles,
  downloadAttachment,
  loadAttachments,
  openAttachment,
  openAttachmentOnComputer,
  removeAttachment,
  uploadAttachments,
  useDeckAttachments
} from '@renderer/sync/deck-attachments'
import { openFile } from '@renderer/sync/file-browser'
import { useDefaultApp } from '@renderer/sync/files-outside'
import { FileTypeIcon } from '../channel/Attachments'
import { useDropTarget } from '../common/drop'
import { Menu, MenuItem, MenuSeparator, anchorFrom, type Anchor } from '../common/Menu'

// A card's attachments in its details: each with its picture or kind, size, who attached it and when, to
// open (as Files opens it), open in this computer's app, download or take off the card. Files are added
// from the computer (the button, or dropped here) or from your Nextcloud files (the picker, or a file
// dragged here from Files).

export function DeckAttachments({
  accountId,
  boardId,
  card,
  editable
}: {
  accountId: string
  boardId: number
  card: DeckCard
  editable: boolean
}) {
  const { t } = useTranslation(['deck', 'common'])
  const list = useDeckAttachments((s) => s.byCard[`${accountId}/${card.id}`])
  const up = useDeckAttachments((s) => s.uploading[`${accountId}/${card.id}`])
  const online = useApp((s) => s.accounts[accountId]?.status === 'online')
  const me = useApp((s) => s.accounts[accountId]?.info.userId)
  const input = useRef<HTMLInputElement>(null)
  const [menu, setMenu] = useState<{ anchor: Anchor; a: DeckAttachment } | null>(null)
  const [overFiles, setOverFiles] = useState(false)

  // Read when the card opens, and again when its count changes elsewhere
  useEffect(() => {
    void loadAttachments(accountId, boardId, card)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, boardId, card.id, card.attachments, online])

  const fromFiles = (): void =>
    setApp({
      modal: {
        type: 'pick-files',
        accountId,
        title: t('deck2.attachments.pickTitle', { title: card.title }),
        confirmLabel: t('deck2.attachments.attach'),
        onPick: (files) => void attachFromFiles(accountId, boardId, card, files)
      }
    })

  // A file dragged here from Files is attached from there
  const drop = useDropTarget(
    ['file'],
    (item) => {
      if (item.kind === 'file' && item.accountId === accountId)
        void attachFromFiles(accountId, boardId, card, [
          { path: item.path, name: item.name, folder: false, hasPreview: false, shareable: false }
        ])
    },
    editable && card.id > 0
  )
  // Files dragged from the computer are uploaded
  const computerFiles = (e: DragEvent): boolean =>
    editable && card.id > 0 && [...e.dataTransfer.types].includes('Files')

  const shown = list ?? []
  const uploading = up ?? []
  if (card.id < 0) return null
  return (
    <div
      className={`task-field column deck2-attachments${drop.over || overFiles ? ' drop-target' : ''}`}
      {...drop.props}
      onDragOver={(e) => {
        drop.props.onDragOver(e)
        if (!computerFiles(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        setOverFiles(true)
      }}
      onDragLeave={(e) => {
        drop.props.onDragLeave(e)
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOverFiles(false)
      }}
      onDrop={(e) => {
        setOverFiles(false)
        if (computerFiles(e) && e.dataTransfer.files.length) {
          e.preventDefault()
          e.stopPropagation()
          void uploadAttachments(accountId, boardId, card, [...e.dataTransfer.files])
          return
        }
        drop.props.onDrop(e)
      }}
    >
      <span className="task-field-label">
        <Paperclip size={13} /> {t('deck2.attachments.title')}
        {shown.length > 0 && <span className="tasks-count">{shown.length}</span>}
      </span>
      {!online && <p className="help">{t('deck2.attachments.offline')}</p>}
      {online && !list && card.attachments > 0 && <p className="help">{t('common:status.loading')}</p>}
      <div className="deck2-attachment-list" role="list">
        {shown.map((a) => (
          <div key={`${a.type}/${a.id}`} className="deck2-attachment" role="listitem">
            <span className="deck2-attachment-icon">
              {a.hasPreview && a.fileId && a.mime.startsWith('image/') ? (
                <img src={media.preview(accountId, a.fileId, 96)} alt="" />
              ) : (
                <FileTypeIcon mime={a.mime} />
              )}
            </span>
            <span className="deck2-attachment-text">
              <button
                className="deck2-attachment-name"
                title={t('deck2.attachments.open', { name: a.name })}
                onClick={() => openAttachment(accountId, boardId, card, a)}
              >
                {a.name}
              </button>
              <span className="deck2-attachment-sub">
                {[
                  formatBytes(a.size ?? undefined),
                  a.by.name,
                  a.at
                    ? new Date(a.at).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' })
                    : '',
                  // Not in anyone's Files: downloaded through Deck
                  a.type === 'file' ? '' : t('deck2.attachments.keptByDeck')
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
            <button
              className="icon-btn small"
              title={t('deck2.attachments.actions', { name: a.name })}
              onClick={(e) => setMenu({ anchor: anchorFrom(e.currentTarget, 'right'), a })}
            >
              <MoreHorizontal size={16} />
            </button>
          </div>
        ))}
        {uploading.map((name) => (
          <div key={`up/${name}`} className="deck2-attachment uploading" role="listitem">
            <span className="deck2-attachment-icon">
              <span className="spinner small" />
            </span>
            <span className="deck2-attachment-text">
              <span className="deck2-attachment-name">{name}</span>
              <span className="deck2-attachment-sub">{t('deck2.attachments.uploading')}</span>
            </span>
          </div>
        ))}
      </div>
      {editable && online && (
        <span className="deck2-attachment-add">
          <button className="link-btn" onClick={() => input.current?.click()}>
            <Upload size={14} /> {t('deck2.attachments.upload')}
          </button>
          <button className="link-btn" onClick={fromFiles}>
            <FolderOpen size={14} /> {t('deck2.attachments.fromFiles')}
          </button>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              const files = [...(e.target.files ?? [])]
              e.target.value = ''
              void uploadAttachments(accountId, boardId, card, files)
            }}
          />
        </span>
      )}
      {menu && (
        <AttachmentMenu
          accountId={accountId}
          boardId={boardId}
          card={card}
          attachment={menu.a}
          anchor={menu.anchor}
          // Deck lets those who may change the card take one off, and whoever attached their own file
          removable={editable || menu.a.by.id === me}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  )
}

function AttachmentMenu({
  accountId,
  boardId,
  card,
  attachment: a,
  anchor,
  removable,
  onClose
}: {
  accountId: string
  boardId: number
  card: DeckCard
  attachment: DeckAttachment
  anchor: Anchor
  removable: boolean
  onClose: () => void
}) {
  const { t } = useTranslation(['deck', 'files', 'common'])
  const f = attachmentFile(a)
  const file = f && !f.folder ? f : null
  const computerApp = useDefaultApp(file ? file.name : null)
  const outside = usePrefs((s) => !!file && opensOutside(file.name, s.filesOpenOutside))
  const run = (fn: () => void) => () => {
    onClose()
    fn()
  }
  return (
    <Menu anchor={anchor} onClose={onClose}>
      <MenuItem
        icon={f?.folder ? <FolderOpen size={18} /> : <FileText size={18} />}
        label={f ? t('common:actions.open') : t('files:menu.download')}
        onClick={run(() => openAttachment(accountId, boardId, card, a))}
      />
      {file && (
        // Both ways, whichever "Open" does (Settings → Desktop → Opening files)
        <MenuItem
          icon={<Laptop size={18} />}
          label={
            outside
              ? t('files:filesOpen.openHere')
              : computerApp
                ? t('files:filesOpen.openIn', { app: computerApp })
                : t('files:filesOpen.openInDefault')
          }
          hint={outside ? undefined : t('files:filesOpen.onComputer')}
          onClick={run(() =>
            outside ? openFile(accountId, file, { here: true }) : openAttachmentOnComputer(accountId, a)
          )}
        />
      )}
      {f && !f.folder && (
        <MenuItem
          icon={<Download size={18} />}
          label={t('files:menu.download')}
          onClick={run(() => void downloadAttachment(accountId, boardId, card, a))}
        />
      )}
      {removable && (
        <>
          <MenuSeparator />
          <MenuItem
            icon={<Trash2 size={18} />}
            danger
            label={t('deck2.attachments.remove')}
            onClick={run(() => removeAttachment(accountId, boardId, card, a))}
          />
        </>
      )}
    </Menu>
  )
}
