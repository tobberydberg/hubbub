import { useEffect, useRef, useState, type DragEvent, type MouseEvent } from 'react'
import {
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  Globe,
  LayoutGrid,
  Link,
  List,
  MoreHorizontal,
  Pencil,
  Presentation,
  RefreshCw,
  Search,
  Share2,
  Star,
  Trash2,
  PanelLeft,
  Upload,
  Users,
  X
} from 'lucide-react'
import { media } from '@shared/ipc'
import { crumbs } from '@renderer/lib/files'
import { startDrag } from '@renderer/lib/drag'
import { formatBytes } from '@renderer/lib/messages'
import { usePrefs } from '@renderer/store/prefs'
import { useFiles, updateFiles, type FileRow, type FilesPlace } from '@renderer/store/files'
import {
  copyFileLink,
  deleteFiles,
  moveFiles,
  openFile,
  openPlace,
  reloadFiles,
  renameFile,
  openSharing,
  setFavorite,
  shareInConversation,
  uploadFiles
} from '@renderer/sync/file-browser'
import { copyPublicLink, downloadToComputer, fileLink, openInNextcloud } from '@renderer/sync/files'
import { openDocumentInBrowser, openOfficeDocument, useOfficeApp } from '@renderer/sync/office'
import { isWhiteboard, openWhiteboardWindow } from '@renderer/sync/whiteboard'
import { FileTypeIcon } from '../channel/Attachments'
import { SharePanel } from './SharePanel'
import { addShortcut } from '@renderer/sync/shortcuts'
import { UploadProgressList } from '../common/UploadProgress'
import { Menu, MenuItem, MenuSeparator, type Anchor } from '../common/Menu'
import { dateLocale } from '@renderer/lib/locale'

// Files: a folder of yours, or a list across your files (Recent, Favorites, the shares, Whiteboards, a
// search), as a list or a grid of pictures. Double-click opens; right-click or ⋯ for the rest. Files
// dropped from the computer are uploaded into the folder shown.

const TITLES: Record<Exclude<FilesPlace['kind'], 'folder'>, string> = {
  recent: 'Recent',
  favorites: 'Favorites',
  'shared-with-you': 'Shared with you',
  'shared-by-you': 'Shared by you',
  whiteboards: 'Whiteboards',
  search: 'Search'
}

const SUBTITLES: Record<Exclude<FilesPlace['kind'], 'folder' | 'search'>, string> = {
  recent: 'Files changed in the last 60 days',
  favorites: 'Files and folders you marked with a star',
  'shared-with-you': 'What others shared with you',
  'shared-by-you': 'What you shared with people, groups, conversations and by link',
  whiteboards: 'Your whiteboards, wherever they are'
}

const formatDate = (ms: number | undefined): string => {
  if (!ms) return ''
  const d = new Date(ms)
  const today = new Date()
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString(dateLocale(), {
        day: 'numeric',
        month: 'short',
        year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric'
      })
}

export function FilesView({ accountId }: { accountId: string }) {
  const state = useFiles((s) => s.accounts[accountId])
  const layout = usePrefs((s) => s.filesLayout)
  const setPrefs = usePrefs((s) => s.set)
  const [query, setQuery] = useState('')
  const [dropping, setDropping] = useState(false)
  const [menu, setMenu] = useState<{ anchor: Anchor; files: FileRow[] } | null>(null)
  const lastClicked = useRef<string | null>(null)
  const place = state?.place ?? { kind: 'folder', path: '/' }
  const entries = state?.entries ?? null
  const selected = new Set(state?.selected ?? [])

  // Searching as you type, after a pause; an empty search goes back to where you were
  const before = useRef<FilesPlace | null>(null)
  useEffect(() => {
    const q = query.trim()
    if (!q) {
      if (place.kind === 'search') openPlace(accountId, before.current ?? { kind: 'folder', path: '/' })
      return
    }
    const timer = setTimeout(() => {
      if (place.kind !== 'search') before.current = place
      openPlace(accountId, { kind: 'search', query: q })
    }, 300)
    return () => clearTimeout(timer)
    // Only the query starts a search
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, accountId])
  useEffect(() => {
    if (place.kind !== 'search') setQuery('')
  }, [place.kind])

  const select = (e: MouseEvent, f: FileRow): void => {
    updateFiles(accountId, (s) => {
      if (e.metaKey || e.ctrlKey) {
        s.selected = s.selected.includes(f.path)
          ? s.selected.filter((p) => p !== f.path)
          : [...s.selected, f.path]
      } else if (e.shiftKey && lastClicked.current && entries) {
        const a = entries.findIndex((x) => x.path === lastClicked.current)
        const b = entries.findIndex((x) => x.path === f.path)
        s.selected = entries.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.path)
      } else {
        s.selected = [f.path]
      }
    })
    if (!e.shiftKey) lastClicked.current = f.path
  }

  const chosen = (f: FileRow): FileRow[] =>
    selected.has(f.path) && selected.size > 1 ? (entries ?? []).filter((x) => selected.has(x.path)) : [f]

  const openMenu = (e: MouseEvent, f: FileRow, fromButton = false): void => {
    e.preventDefault()
    e.stopPropagation()
    if (!selected.has(f.path)) updateFiles(accountId, (s) => void (s.selected = [f.path]))
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    setMenu({
      anchor: fromButton ? { x: r.right, y: r.bottom, alignRight: true } : { x: e.clientX, y: e.clientY },
      files: chosen(f)
    })
  }

  const onDrop = (e: DragEvent): void => {
    e.preventDefault()
    setDropping(false)
    const files = [...e.dataTransfer.files]
    if (files.length) void uploadFiles(accountId, files)
  }
  const dragging = (e: DragEvent): boolean => [...e.dataTransfer.types].includes('Files')

  const selectedRows = (entries ?? []).filter((f) => selected.has(f.path))
  const showsOwner = place.kind === 'shared-with-you'
  const showsSharedWith = place.kind === 'shared-by-you'
  const showsFolder = place.kind !== 'folder'

  return (
    <main
      className="center files-view"
      onDragOver={(e) => {
        if (!dragging(e)) return
        e.preventDefault()
        setDropping(true)
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDropping(false)
      }}
      onDrop={onDrop}
    >
      <header className="channel-header">
        <div className="ch-main">
          {place.kind === 'folder' ? (
            <div className="files-crumbs big">
              {crumbs(place.path).map((c, i, all) => (
                <span key={c.path} className="files-crumb">
                  <button
                    onClick={() => openPlace(accountId, { kind: 'folder', path: c.path })}
                    disabled={i === all.length - 1}
                  >
                    {i === 0 ? 'All files' : c.name}
                  </button>
                  {i < all.length - 1 && <ChevronRight size={16} />}
                </span>
              ))}
            </div>
          ) : (
            <>
              <div className="ch-title-row">
                <span className="ch-title">
                  {place.kind === 'search' ? `Search: “${place.query}”` : TITLES[place.kind]}
                </span>
              </div>
              {place.kind !== 'search' && <div className="ch-meta">{SUBTITLES[place.kind]}</div>}
            </>
          )}
        </div>
        <label className="files-search">
          <Search size={14} />
          <input
            placeholder="Search your files"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
          />
          {query && (
            <button title="Clear" onClick={() => setQuery('')}>
              <X size={14} />
            </button>
          )}
        </label>
        {place.kind !== 'search' && (
          <button
            className="icon-btn"
            title="Add this to the left bar"
            onClick={() =>
              addShortcut(
                accountId,
                place.kind === 'folder'
                  ? { kind: 'folder', path: place.path }
                  : { kind: 'files-list', list: place.kind },
                place.kind === 'folder'
                  ? place.path === '/'
                    ? 'All files'
                    : (place.path.split('/').pop() ?? 'Folder')
                  : TITLES[place.kind]
              )
            }
          >
            <PanelLeft size={17} />
          </button>
        )}
        <button
          className="icon-btn"
          title={layout === 'grid' ? 'Show as a list' : 'Show as a grid'}
          onClick={() => setPrefs({ filesLayout: layout === 'grid' ? 'list' : 'grid' })}
        >
          {layout === 'grid' ? <List size={18} /> : <LayoutGrid size={18} />}
        </button>
        <button className="icon-btn" title="Refresh" onClick={() => void reloadFiles(accountId)}>
          <RefreshCw size={17} />
        </button>
      </header>

      {selectedRows.length > 1 && (
        <div className="files-selection">
          <span>{selectedRows.length} selected</span>
          <button className="ev-btn light" onClick={() => moveFiles(accountId, selectedRows, false)}>
            <FolderInput size={15} /> Move
          </button>
          <button className="ev-btn light" onClick={() => moveFiles(accountId, selectedRows, true)}>
            <Copy size={15} /> Copy
          </button>
          <button className="ev-btn light danger" onClick={() => deleteFiles(accountId, selectedRows)}>
            <Trash2 size={15} /> Delete
          </button>
          <button
            className="icon-btn small"
            title="Clear the selection"
            onClick={() => updateFiles(accountId, (s) => void (s.selected = []))}
          >
            <X size={15} />
          </button>
        </div>
      )}

      <div className="files-main">
        <div
          className={`files-body${layout === 'grid' ? ' grid' : ''}`}
          onClick={(e) =>
            e.target === e.currentTarget && updateFiles(accountId, (s) => void (s.selected = []))
          }
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget) return
            if (e.key === 'Enter' && selectedRows.length === 1) openFile(accountId, selectedRows[0])
            if ((e.key === 'Delete' || (e.key === 'Backspace' && e.metaKey)) && selectedRows.length)
              deleteFiles(accountId, selectedRows)
          }}
          tabIndex={0}
        >
          {state?.error && !entries?.length ? (
            <div className="empty-state">
              <FolderOpen size={48} strokeWidth={1.5} />
              <p>{state.error}</p>
            </div>
          ) : !entries ? (
            <div className="empty-state">
              <div className="spinner" />
            </div>
          ) : !entries.length ? (
            <div className="empty-state">
              {place.kind === 'whiteboards' ? (
                <Presentation size={48} strokeWidth={1.5} />
              ) : (
                <FolderOpen size={48} strokeWidth={1.5} />
              )}
              <h2>{place.kind === 'search' ? 'Nothing found' : 'Nothing here yet'}</h2>
              {place.kind === 'folder' && <p>Drop files here to upload them, or use New.</p>}
            </div>
          ) : layout === 'grid' ? (
            entries.map((f) => (
              <div
                key={f.path}
                className={`files-tile${selected.has(f.path) ? ' selected' : ''}`}
                draggable={!f.folder}
                onDragStart={(e) => dragFile(e, accountId, f)}
                onClick={(e) => select(e, f)}
                onDoubleClick={() => openFile(accountId, f)}
                onContextMenu={(e) => openMenu(e, f)}
                title={f.name}
              >
                <div className="files-tile-thumb">
                  <Thumb accountId={accountId} f={f} size={256} />
                </div>
                <div className="files-tile-name">
                  {f.favorite && <Star size={12} className="files-star" />}
                  <span>{f.name}</span>
                </div>
                <button className="files-more" title="More" onClick={(e) => openMenu(e, f, true)}>
                  <MoreHorizontal size={16} />
                </button>
              </div>
            ))
          ) : (
            <div className={`files-table${showsFolder ? ' with-extra' : ''}`} role="grid">
              <div className="files-row head" role="row">
                <span className="files-col-name">Name</span>
                {showsOwner && <span className="files-col-extra">Shared by</span>}
                {showsSharedWith && <span className="files-col-extra">Shared with</span>}
                {showsFolder && !showsOwner && !showsSharedWith && (
                  <span className="files-col-extra">Folder</span>
                )}
                <span className="files-col-size">Size</span>
                <span className="files-col-date">Changed</span>
                <span className="files-col-more" />
              </div>
              {entries.map((f) => (
                <div
                  key={f.path}
                  role="row"
                  className={`files-row${selected.has(f.path) ? ' selected' : ''}`}
                  draggable={!f.folder}
                  onDragStart={(e) => dragFile(e, accountId, f)}
                  onClick={(e) => select(e, f)}
                  onDoubleClick={() => openFile(accountId, f)}
                  onContextMenu={(e) => openMenu(e, f)}
                >
                  <span className="files-col-name">
                    <span className="files-icon">
                      <Thumb accountId={accountId} f={f} size={64} />
                    </span>
                    <button
                      className="files-name"
                      onClick={(e) => {
                        // A click on the name opens it, as in Nextcloud Files
                        if (e.metaKey || e.ctrlKey || e.shiftKey) return
                        e.stopPropagation()
                        openFile(accountId, f)
                      }}
                    >
                      {f.name}
                    </button>
                    {f.favorite && <Star size={13} className="files-star" />}
                    {!!f.shareTypes?.length && place.kind === 'folder' && (
                      <button
                        title="Shared: who has it"
                        className="files-shared"
                        onClick={(e) => {
                          e.stopPropagation()
                          openSharing(accountId, f)
                        }}
                      >
                        <Share2 size={13} />
                      </button>
                    )}
                  </span>
                  {showsOwner && <span className="files-col-extra">{f.owner?.name}</span>}
                  {showsSharedWith && (
                    <span className="files-col-extra" title={f.sharedWith?.join(', ')}>
                      {f.sharedWith?.join(', ')}
                    </span>
                  )}
                  {showsFolder && !showsOwner && !showsSharedWith && (
                    <span className="files-col-extra">
                      <button
                        className="files-folder-link"
                        onClick={(e) => {
                          e.stopPropagation()
                          openPlace(accountId, {
                            kind: 'folder',
                            path: f.path.split('/').slice(0, -1).join('/') || '/'
                          })
                        }}
                      >
                        {f.path.split('/').slice(0, -1).join('/') || 'All files'}
                      </button>
                    </span>
                  )}
                  <span className="files-col-size">{f.folder && !f.size ? '' : formatBytes(f.size)}</span>
                  <span className="files-col-date">{formatDate(f.modified)}</span>
                  <span className="files-col-more">
                    <button className="files-more" title="More" onClick={(e) => openMenu(e, f, true)}>
                      <MoreHorizontal size={16} />
                    </button>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {state?.sharing && <SharePanel key={state.sharing.path} accountId={accountId} file={state.sharing} />}
      </div>

      <UploadProgressList
        accountId={accountId}
        match={(u) => u.target.kind === 'files'}
        className="upload-files"
      />

      {dropping && (
        <div className="files-drop">
          <Upload size={32} />
          <span>
            Drop to upload into{' '}
            {place.kind === 'folder' && place.path !== '/' ? place.path.split('/').pop() : 'All files'}
          </span>
        </div>
      )}

      {menu && (
        <FileMenu
          accountId={accountId}
          anchor={menu.anchor}
          files={menu.files}
          inFolder={place.kind === 'folder'}
          onClose={() => setMenu(null)}
        />
      )}
    </main>
  )
}

/** A picture of the file when Nextcloud has one, else its kind */
function Thumb({ accountId, f, size }: { accountId: string; f: FileRow; size: number }) {
  const [failed, setFailed] = useState(false)
  if (f.folder) return <Folder size={size > 100 ? 48 : 20} className="files-folder-icon" />
  if (isWhiteboard(f)) return <Presentation size={size > 100 ? 44 : 20} className="files-board-icon" />
  if (f.hasPreview && f.fileId && !failed)
    return (
      <img
        src={media.preview(accountId, f.fileId, size)}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
      />
    )
  return size > 100 ? (
    <span className="files-kind-big">
      <FileTypeIcon mime={f.mime} />
    </span>
  ) : (
    <FileTypeIcon mime={f.mime} />
  )
}

function FileMenu({
  accountId,
  anchor,
  files,
  inFolder,
  onClose
}: {
  accountId: string
  anchor: Anchor
  files: FileRow[]
  /** Shown in its folder already (not in a list across folders) */
  inFolder: boolean
  onClose: () => void
}) {
  const f = files[0]
  const office = useOfficeApp(accountId, f.folder ? null : f)
  const run = (fn: () => void) => () => {
    onClose()
    fn()
  }
  if (files.length > 1) {
    return (
      <Menu anchor={anchor} onClose={onClose}>
        <MenuItem
          icon={<FolderInput size={18} />}
          label={`Move ${files.length} items…`}
          onClick={run(() => moveFiles(accountId, files, false))}
        />
        <MenuItem
          icon={<Copy size={18} />}
          label={`Copy ${files.length} items…`}
          onClick={run(() => moveFiles(accountId, files, true))}
        />
        <MenuItem
          icon={<Download size={18} />}
          label="Download"
          onClick={run(() => {
            for (const x of files.filter((x) => !x.folder)) void downloadToComputer(accountId, x.path, x.name)
          })}
        />
        <MenuSeparator />
        <MenuItem
          icon={<Trash2 size={18} />}
          danger
          label={`Delete ${files.length} items`}
          onClick={run(() => deleteFiles(accountId, files))}
        />
      </Menu>
    )
  }
  const may = f.may ?? { delete: true, rename: true, move: true, create: true }
  return (
    <Menu anchor={anchor} onClose={onClose}>
      <MenuItem
        icon={
          f.folder ? (
            <FolderOpen size={18} />
          ) : isWhiteboard(f) ? (
            <Presentation size={18} />
          ) : (
            <FileText size={18} />
          )
        }
        label="Open"
        onClick={run(() => openFile(accountId, f))}
      />
      {isWhiteboard(f) && f.fileId && (
        <MenuItem
          icon={<ExternalLink size={18} />}
          label="Open in a window"
          onClick={run(() => openWhiteboardWindow(accountId, f.fileId!))}
        />
      )}
      {office && f.fileId && (
        <MenuItem
          icon={<FileText size={18} />}
          label={`Open in ${office.name}`}
          hint="here"
          onClick={run(() =>
            openOfficeDocument(accountId, { fileId: f.fileId!, name: f.name, path: f.path, mime: f.mime })
          )}
        />
      )}
      {!f.folder && !isWhiteboard(f) && f.fileId && (
        <MenuItem
          icon={<ExternalLink size={18} />}
          label="Open in Nextcloud"
          hint="in a window"
          onClick={run(() => openInNextcloud(accountId, fileLink(accountId, f.fileId!)))}
        />
      )}
      {!f.folder && f.fileId && (
        <MenuItem
          icon={<Globe size={18} />}
          label="Open in browser"
          onClick={run(() => openDocumentInBrowser(accountId, f.fileId!))}
        />
      )}
      {!inFolder && (
        <MenuItem
          icon={<Folder size={18} />}
          label="Show in its folder"
          onClick={run(() =>
            openPlace(accountId, { kind: 'folder', path: f.path.split('/').slice(0, -1).join('/') || '/' })
          )}
        />
      )}
      {!f.folder && (
        <MenuItem
          icon={<Download size={18} />}
          label="Download"
          onClick={run(() => void downloadToComputer(accountId, f.path, f.name))}
        />
      )}
      <MenuSeparator />
      {(!f.owner || f.shareable) && (
        <MenuItem
          icon={<Users size={18} />}
          label="Sharing…"
          hint="who has it"
          onClick={run(() => openSharing(accountId, f))}
        />
      )}
      {f.shareable && (
        <MenuItem
          icon={<Share2 size={18} />}
          label="Share in a conversation…"
          onClick={run(() => shareInConversation(accountId, f))}
        />
      )}
      {f.fileId && (
        <MenuItem
          icon={<Link size={18} />}
          label="Copy link"
          onClick={run(() => copyFileLink(accountId, f))}
        />
      )}
      {f.shareable && (
        <MenuItem
          icon={<Link size={18} />}
          label="Copy public link"
          onClick={run(() => void copyPublicLink(accountId, f.path))}
        />
      )}
      <MenuItem
        icon={<Star size={18} />}
        label={f.favorite ? 'Remove from favorites' : 'Add to favorites'}
        onClick={run(() => void setFavorite(accountId, f, !f.favorite))}
      />
      {(f.folder || f.fileId) && (
        <MenuItem
          icon={<PanelLeft size={18} />}
          label="Add to the left bar"
          onClick={run(() =>
            addShortcut(
              accountId,
              f.folder
                ? { kind: 'folder', path: f.path }
                : isWhiteboard(f)
                  ? { kind: 'whiteboard', fileId: f.fileId!, path: f.path }
                  : { kind: 'file', path: f.path, fileId: f.fileId!, mime: f.mime },
              f.name.replace(/\.whiteboard$/i, '')
            )
          )}
        />
      )}
      <MenuSeparator />
      {may.rename && (
        <MenuItem icon={<Pencil size={18} />} label="Rename…" onClick={run(() => renameFile(accountId, f))} />
      )}
      {may.move && (
        <MenuItem
          icon={<FolderInput size={18} />}
          label="Move…"
          onClick={run(() => moveFiles(accountId, [f], false))}
        />
      )}
      <MenuItem
        icon={<Copy size={18} />}
        label="Copy…"
        onClick={run(() => moveFiles(accountId, [f], true))}
      />
      {may.delete && (
        <MenuItem
          icon={<Trash2 size={18} />}
          danger
          label="Delete"
          onClick={run(() => deleteFiles(accountId, [f]))}
        />
      )}
    </Menu>
  )
}

/** A file dragged to a conversation, a mail being written, an event or Follow up */
function dragFile(e: DragEvent, accountId: string, f: FileRow): void {
  startDrag(e, {
    kind: 'file',
    accountId,
    path: f.path,
    name: f.name,
    ...(f.mime ? { mime: f.mime } : {}),
    ...(f.size !== undefined ? { size: f.size } : {}),
    ...(f.fileId ? { fileId: Number(f.fileId) } : {})
  })
}
