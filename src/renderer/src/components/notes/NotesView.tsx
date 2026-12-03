import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  CloudOff,
  Copy,
  Eye,
  ExternalLink,
  Folder,
  LoaderCircle,
  MoreHorizontal,
  NotebookPen,
  PanelLeft,
  Pencil,
  Search,
  Star,
  Trash2,
  X
} from 'lucide-react'
import type { Note } from '@renderer/api/notes'
import { useApp } from '@renderer/store/app'
import { useNotes } from '@renderer/store/notes'
import { copyText } from '@renderer/sync/actions'
import {
  deleteNote,
  openNote,
  saveNow,
  setNoteCategory,
  setNoteFavorite,
  typedText,
  typeInNote
} from '@renderer/sync/notes'
import { MessageText } from '../channel/MessageText'
import { useDropTarget } from '../common/drop'
import { dropInNotes } from '@renderer/sync/drops'
import { addShortcut } from '@renderer/sync/shortcuts'
import { anchorFrom, Menu, MenuItem, MenuSeparator, useMenuState } from '../common/Menu'

// Notes: the notes on the left (newest first, favorites on top), the one open on the right, to write in
// Markdown or read. What you write is saved by itself.

const when = (unix: number): string => {
  const d = new Date(unix * 1000)
  const today = new Date()
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric'
      })
}

export function NotesView({ accountId }: { accountId: string }) {
  const state = useNotes((s) => s.accounts[accountId])
  const [query, setQuery] = useState('')
  const list = useMemo(() => {
    const f = state?.filter ?? { kind: 'all' }
    const q = query.trim().toLowerCase()
    return (state?.notes ?? []).filter(
      (n) =>
        (f.kind === 'all' || (f.kind === 'favorites' ? n.favorite : n.category === f.name)) &&
        (!q || n.title.toLowerCase().includes(q) || n.category.toLowerCase().includes(q))
    )
  }, [state, query])

  // Leaving Notes saves what's typed
  useEffect(() => () => void saveNow(accountId), [accountId])

  const open = state?.open
  const openNoteMeta = state?.notes?.find((n) => n.id === open?.id)
  // A message, mail, file or person dragged here: added to the note open, or a new note
  const drop = useDropTarget(
    ['message', 'mail', 'file', 'person'],
    (item) => void dropInNotes(accountId, item)
  )
  return (
    <main className={`center notes-view${drop.over ? ' drop-target' : ''}`} {...drop.props}>
      <div className="contacts-list notes-list">
        <label className="files-search contacts-search">
          <Search size={14} />
          <input placeholder="Search notes" value={query} onChange={(e) => setQuery(e.target.value)} />
          {query && (
            <button title="Clear" onClick={() => setQuery('')}>
              <X size={14} />
            </button>
          )}
        </label>
        <div className="contacts-scroll">
          {!state?.notes ? (
            <div className="empty-state">
              <div className="spinner" />
            </div>
          ) : !list.length ? (
            <div className="contacts-none">{query ? 'No note matches' : 'No notes here yet'}</div>
          ) : (
            list.map((n) => (
              <button
                key={n.id}
                className={`notes-row${n.id === open?.id ? ' active' : ''}`}
                onClick={() => void openNote(accountId, n.id)}
              >
                <span className="notes-row-title">
                  {n.favorite && <Star size={12} className="files-star" />}
                  {n.title}
                </span>
                <span className="notes-row-sub">
                  {when(n.modified)}
                  {n.category && ` · ${n.category}`}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
      <div className="notes-editor">
        {open && openNoteMeta ? (
          <NoteEditor key={open.id} accountId={accountId} note={openNoteMeta} />
        ) : (
          <div className="empty-state">
            <NotebookPen size={56} strokeWidth={1.5} />
            <h2>Notes</h2>
            <p>Choose a note on the left, or write a new one. Notes are kept in Nextcloud Notes.</p>
          </div>
        )}
      </div>
    </main>
  )
}

function NoteEditor({ accountId, note }: { accountId: string; note: Note }) {
  const open = useNotes((s) => s.accounts[accountId]?.open)
  const saving = useNotes((s) => s.accounts[accountId]?.saving ?? 'saved')
  const serverUrl = useApp((s) => s.accounts[accountId]?.info.serverUrl ?? '')
  const [text, setText] = useState(() => typedText(accountId, note.id) ?? open?.content ?? '')
  const [preview, setPreview] = useState(false)
  const menu = useMenuState()
  const box = useRef<HTMLTextAreaElement>(null)
  const readonly = !!open?.readonly

  // A version read again (after a change elsewhere) replaces the text when nothing is typed on top of it
  useEffect(() => {
    if (open && typedText(accountId, note.id) === undefined) setText(open.content)
  }, [accountId, note.id, open?.etag, open?.content]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // A new, empty note: ready to type in
    if (!text) box.current?.focus()
    // Once, when the note opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="note">
      <header className="note-head">
        <div className="note-head-text">
          <div className="note-title">{note.title}</div>
          <div className="note-meta">
            {note.category && (
              <span className="note-category">
                <Folder size={12} /> {note.category}
              </span>
            )}
            <span className={`note-saving ${saving}`}>
              {saving === 'saving' ? (
                <>
                  <LoaderCircle size={12} className="spin" /> Saving…
                </>
              ) : saving === 'waiting' ? (
                'Not saved yet'
              ) : saving === 'failed' ? (
                <>
                  <CloudOff size={12} /> Not saved: kept on this computer
                  <button className="link-btn" onClick={() => void saveNow(accountId)}>
                    Try again
                  </button>
                </>
              ) : (
                <>
                  <Check size={12} /> Saved
                </>
              )}
            </span>
            {readonly && <span>Read only</span>}
          </div>
        </div>
        <button
          className={`icon-btn${note.favorite ? ' active' : ''}`}
          title={note.favorite ? 'Remove from favorites' : 'Add to favorites'}
          onClick={() => void setNoteFavorite(accountId, note, !note.favorite)}
        >
          <Star size={17} className={note.favorite ? 'files-star' : undefined} />
        </button>
        <button
          className={`icon-btn${preview ? ' active' : ''}`}
          title={preview ? 'Write' : 'Preview'}
          onClick={() => setPreview(!preview)}
        >
          {preview ? <Pencil size={17} /> : <Eye size={17} />}
        </button>
        <button
          className="icon-btn"
          title="More"
          onClick={(e) => menu.open(anchorFrom(e.currentTarget, 'right'), true)}
        >
          <MoreHorizontal size={18} />
        </button>
      </header>
      {preview ? (
        <div className="note-preview">
          {text.trim() ? <MessageText markdown={text} /> : <p className="note-empty">This note is empty.</p>}
        </div>
      ) : (
        <textarea
          ref={box}
          className="note-text"
          value={text}
          readOnly={readonly}
          spellCheck
          placeholder="Write in Markdown. The first line is the note’s title."
          onChange={(e) => {
            setText(e.target.value)
            typeInNote(accountId, note.id, e.target.value)
          }}
          onBlur={() => void saveNow(accountId)}
        />
      )}
      {menu.state && (
        <Menu anchor={menu.state.anchor} onClose={menu.close}>
          <MenuItem
            icon={<Folder size={18} />}
            label="Category…"
            onClick={() => {
              menu.close()
              setNoteCategory(accountId, note)
            }}
          />
          <MenuItem
            icon={<Copy size={18} />}
            label="Copy text"
            onClick={() => {
              menu.close()
              void copyText(text, 'Note copied')
            }}
          />
          <MenuItem
            icon={<PanelLeft size={18} />}
            label="Add to the left bar"
            onClick={() => {
              menu.close()
              addShortcut(accountId, { kind: 'note', noteId: note.id }, note.title)
            }}
          />
          <MenuItem
            icon={<ExternalLink size={18} />}
            label="Open in Nextcloud Notes"
            onClick={() => {
              menu.close()
              void window.hubbub.app.openNextcloud(
                accountId,
                `${serverUrl.replace(/\/+$/, '')}/apps/notes/note/${note.id}`
              )
            }}
          />
          {!readonly && (
            <>
              <MenuSeparator />
              <MenuItem
                icon={<Trash2 size={18} />}
                danger
                label="Delete"
                onClick={() => {
                  menu.close()
                  deleteNote(accountId, note)
                }}
              />
            </>
          )}
        </Menu>
      )}
    </div>
  )
}
