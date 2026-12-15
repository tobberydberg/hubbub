import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  CloudOff,
  Copy,
  Eye,
  ExternalLink,
  FileCode,
  FileText,
  Folder,
  LoaderCircle,
  Moon,
  MoreHorizontal,
  NotebookPen,
  PanelLeft,
  Pencil,
  Search,
  Star,
  Sun,
  SunMoon,
  Trash2,
  X
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { titleOf, type Note } from '@renderer/api/notes'
import { useApp } from '@renderer/store/app'
import { THEMES, resolveTheme } from '@renderer/lib/themes'
import { useNoteView, type NotePaper } from '@renderer/store/note-view'
import { useNotes } from '@renderer/store/notes'
import { usePrefs } from '@renderer/store/prefs'
import { copyText } from '@renderer/sync/actions'
import {
  deleteNote,
  keptNoteText,
  openNote,
  refreshWrittenNote,
  saveNow,
  setNoteCategory,
  setNoteFavorite,
  typedText,
  typeInNote
} from '@renderer/sync/notes'
import { MessageText } from '../channel/MessageText'
import { useDropTarget } from '../common/drop'
import { OfflineNotice } from '../common/PendingChanges'
import { useNotesKeys } from '../keys/view-keys'
import { dropInNotes } from '@renderer/sync/drops'
import { addShortcut } from '@renderer/sync/shortcuts'
import { keepYourVersion, liveKey, useLiveNotes } from '@renderer/sync/text-session'
import { anchorFrom, Menu, MenuItem, MenuSeparator, useMenuState } from '../common/Menu'
import { CollabEditor, CollabPeople, collabSaving, hasContent, useTextSession } from './CollabEditor'
import { RawMarkdown } from './RawMarkdown'
import { TextEditor, useTextEditor } from './TextEditor'
import { BetaBadge } from '@renderer/components/common/BetaBadge'
import { dateLocale } from '@renderer/lib/locale'
import { useRovingList } from '../common/roving'
import { paced } from '@renderer/sync/pace'

// Notes: the notes on the left (newest first, favorites on top), the one open on the right, in Hubbub's
// own editor (Markdown formats as you type, and others with the note, here or in Nextcloud Text, write
// along live), or, without Text on the server, as Markdown to write or read. A note with parts only Text's
// editor has (details, math, footnotes) opens in Text's editor, on the same paper. What you write is saved by itself. The open note
// shows on light or dark paper (Hubbub's theme by default), formatted or as its Markdown, both to write in.

/** The paper's colors: those of Hubbub's light and dark themes */
const PAPER: Record<NotePaper, React.CSSProperties> = Object.fromEntries(
  (['light', 'dark'] as const).map((p) => {
    const t = THEMES[p === 'light' ? 'denim' : 'onyx']
    return [
      p,
      {
        '--center-channel-bg': t.centerChannelBg,
        '--center-channel-color': t.centerChannelColor,
        '--link-color': t.linkColor,
        '--button-bg': t.buttonBg,
        '--mention-highlight-bg': t.mentionHighlightBg,
        colorScheme: p
      } as React.CSSProperties
    ]
  })
) as Record<NotePaper, React.CSSProperties>

const when = (unix: number): string => {
  const d = new Date(unix * 1000)
  const today = new Date()
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString(dateLocale(), {
        day: 'numeric',
        month: 'short',
        year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric'
      })
}

export function NotesView({ accountId }: { accountId: string }) {
  const { t } = useTranslation(['notes', 'common'])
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
  useNotesKeys(accountId, list)
  // One Tab stop for the list, on the open note; ↓ ↑ J K (useNotesKeys) open the next one and the focus goes
  // along
  const roving = useRovingList({
    item: '.notes-row',
    current: '.notes-row.active',
    noArrows: true,
    follow: true
  })

  // Leaving Notes saves what's typed
  useEffect(() => () => void saveNow(accountId), [accountId])

  const open = state?.open
  const openNoteMeta = state?.notes?.find((n) => n.id === open?.id)
  // The note open is named after its first line as it is now: the file can't be renamed while it's open
  // for writing together (Hubbub does once it's closed)
  const written = useLiveNotes((s) => (open ? s[liveKey(accountId, open.id)] : undefined)) ?? open?.content
  const openTitle = written?.trim() ? titleOf(written) : undefined
  // A message, mail, file or person dragged here: added to the note open, or a new note
  const drop = useDropTarget(
    ['message', 'mail', 'file', 'person'],
    (item) => void dropInNotes(accountId, item)
  )
  return (
    <main className={`center notes-view${drop.over ? ' drop-target' : ''}`} {...drop.props}>
      <div className="contacts-list notes-list">
        <OfflineNotice accountId={accountId} part="notes" />
        <label className="files-search contacts-search">
          <Search size={14} />
          <input placeholder={t('view.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
          {query && (
            <button title={t('view.clear')} onClick={() => setQuery('')}>
              <X size={14} />
            </button>
          )}
        </label>
        <div className="contacts-scroll" {...roving}>
          {!state?.notes ? (
            <div className="empty-state">
              <div className="spinner" />
            </div>
          ) : !list.length ? (
            <div className="contacts-none">{query ? t('view.noMatch') : t('view.none')}</div>
          ) : (
            list.map((n) => (
              <button
                key={n.id}
                className={`notes-row${n.id === open?.id ? ' active' : ''}`}
                onClick={() => void openNote(accountId, n.id)}
              >
                <span className="notes-row-title">
                  {n.favorite && <Star size={12} className="files-star" />}
                  {(n.id === open?.id && openTitle) || n.title}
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
          <NoteEditor key={open.id} accountId={accountId} note={openNoteMeta} title={openTitle} />
        ) : (
          <div className="empty-state">
            <NotebookPen size={56} strokeWidth={1.5} />
            <h2>{t('common:apps.notes')}</h2>
            <p>{t('view.emptyHint')}</p>
          </div>
        )}
      </div>
    </main>
  )
}

function NoteEditor({ accountId, note, title }: { accountId: string; note: Note; title?: string }) {
  const { t } = useTranslation(['notes', 'common'])
  const open = useNotes((s) => s.accounts[accountId]?.open)
  const saving = useNotes((s) => s.accounts[accountId]?.saving ?? 'saved')
  const serverUrl = useApp((s) => s.accounts[accountId]?.info.serverUrl ?? '')
  const [text, setText] = useState(() => typedText(accountId, note.id) ?? open?.content ?? '')
  const [preview, setPreview] = useState(false)
  const menu = useMenuState()
  const box = useRef<HTMLTextAreaElement>(null)
  const readonly = !!open?.readonly
  const titleNow = useRef(title || note.title)
  titleNow.current = title || note.title
  // Written together in Hubbub's editor (a note made offline isn't a file yet: the plain editor until it is)
  const collab = useTextSession(accountId, note.id < 0 ? null : note.id, {
    label: () => t('editor.wroteIn', { title: titleNow.current }),
    keepCopy: (markdown) => keepYourVersion(accountId, markdown, note.category),
    seed: () => keptNoteText(accountId, note.id),
    // Named after its first line before and after (not while it's open)
    prepare: () => refreshWrittenNote(accountId, note.id),
    after: () => void refreshWrittenNote(accountId, note.id)
  })
  const view = collab?.view
  const live = useLiveNotes((s) => s[liveKey(accountId, note.id)])
  const plain = !collab || view?.status === 'none'
  // Parts only Text's editor has: the note in Text's editor, inside the window
  const { url: textUrl, failed } = useTextEditor(
    accountId,
    view?.status === 'fallback' ? { noteId: note.id } : null
  )
  const inCollab = !!collab && !plain && view?.status !== 'fallback' && view?.status !== 'error'

  // What's written shows in the list (its title is the first line), now and then
  useEffect(() => {
    if (!inCollab && view?.status !== 'fallback') return
    const timer = setInterval(
      paced(() => {
        if (document.visibilityState === 'visible') void refreshWrittenNote(accountId, note.id)
      }),
      10_000
    )
    return () => clearInterval(timer)
  }, [accountId, note.id, inCollab, view?.status])

  // A version read again (after a change elsewhere) replaces the text, or what's typed merged with it
  useEffect(() => {
    if (open?.id === note.id) setText(typedText(accountId, note.id) ?? open.content)
  }, [accountId, note.id, open?.etag, open?.content]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // A new, empty note: ready to type in
    if (!text) box.current?.focus()
    // Once, when the note opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const state = view && inCollab ? collabSaving(view) : null
  // Light or dark paper, as chosen, else as Hubbub's theme
  const { paper, markdown, set: setNoteView } = useNoteView()
  const appDark = resolveTheme(usePrefs((s) => s.theme)).dark
  const shown: NotePaper = paper ?? (appDark ? 'dark' : 'light')
  return (
    <div className={`note${paper ? ' note-paper' : ''}`} style={paper ? PAPER[paper] : undefined}>
      <header className="note-head">
        <div className="note-head-text">
          <div className="note-title">{title || note.title}</div>
          <div className="note-meta">
            {note.category && (
              <span className="note-category">
                <Folder size={12} /> {note.category}
              </span>
            )}
            {view?.status === 'fallback' ? (
              <span className="note-saving saved">{t('status.savedByText')}</span>
            ) : state ? (
              <span className={`note-saving ${state}`}>
                {state === 'opening' ? (
                  <>
                    <LoaderCircle size={12} className="spin" /> {t('status.opening')}
                  </>
                ) : state === 'saving' ? (
                  <>
                    <LoaderCircle size={12} className="spin" /> {t('common:status.saving')}
                  </>
                ) : state === 'offline' ? (
                  <>
                    <CloudOff size={12} /> {t('status.offlineSent')}
                  </>
                ) : (
                  <>
                    <Check size={12} /> {t('status.saved')}
                  </>
                )}
              </span>
            ) : (
              plain && (
                <span className={`note-saving ${saving}`}>
                  {saving === 'saving' ? (
                    <>
                      <LoaderCircle size={12} className="spin" /> {t('common:status.saving')}
                    </>
                  ) : saving === 'waiting' ? (
                    t('status.notSavedYet')
                  ) : saving === 'offline' ? (
                    <>
                      <CloudOff size={12} /> {t('status.offlineSaved')}
                    </>
                  ) : saving === 'failed' ? (
                    <>
                      <CloudOff size={12} /> {t('status.notSaved')}
                      <button className="link-btn" onClick={() => void saveNow(accountId)}>
                        {t('common:actions.tryAgain')}
                      </button>
                    </>
                  ) : (
                    <>
                      <Check size={12} /> {t('status.saved')}
                    </>
                  )}
                </span>
              )
            )}
            {(readonly || (inCollab && view?.readOnly)) && <span>{t('status.readOnly')}</span>}
            {inCollab && view && <CollabPeople others={view.others} />}
            {inCollab && <BetaBadge />}
          </div>
        </div>
        <button
          className={`icon-btn${note.favorite ? ' active' : ''}`}
          title={note.favorite ? t('view.unfavorite') : t('view.favorite')}
          onClick={() => void setNoteFavorite(accountId, note, !note.favorite)}
        >
          <Star size={17} className={note.favorite ? 'files-star' : undefined} />
        </button>
        {inCollab && (
          <button
            className={`icon-btn${markdown ? ' active' : ''}`}
            title={markdown ? t('view.formatted') : t('view.markdown')}
            aria-pressed={markdown}
            onClick={() => setNoteView({ markdown: !markdown })}
          >
            {markdown ? <FileText size={17} /> : <FileCode size={17} />}
          </button>
        )}
        <button
          className="icon-btn"
          title={shown === 'dark' ? t('view.lightPaper') : t('view.darkPaper')}
          onClick={() => setNoteView({ paper: shown === 'dark' ? 'light' : 'dark' })}
        >
          {shown === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
        </button>
        {plain && (
          <button
            className={`icon-btn${preview ? ' active' : ''}`}
            title={preview ? t('view.write') : t('view.preview')}
            onClick={() => setPreview(!preview)}
          >
            {preview ? <Pencil size={17} /> : <Eye size={17} />}
          </button>
        )}
        <button
          className="icon-btn"
          title={t('view.more')}
          onClick={(e) => menu.open(anchorFrom(e.currentTarget, 'right'), true)}
        >
          <MoreHorizontal size={18} />
        </button>
      </header>
      {inCollab && collab ? (
        view?.status === 'offline' && !hasContent(collab.session) ? (
          <p className="note-problem">{t('view.notKeptYet')}</p>
        ) : view?.status === 'opening' && !hasContent(collab.session) ? (
          <div className="note-live-wait">
            <div className="spinner" />
          </div>
        ) : markdown ? (
          <RawMarkdown session={collab.session} readOnly={readonly || view?.readOnly} />
        ) : (
          <CollabEditor
            className="note-collab"
            session={collab.session}
            readOnly={readonly || view?.readOnly}
            placeholder={t('view.placeholderCollab')}
            autoFocus={!text}
          />
        )
      ) : view?.status === 'error' ? (
        <p className="note-problem">{view.reason}</p>
      ) : view?.status === 'fallback' ? (
        <>
          <p className="note-fallback">{t('view.fallback', { reason: view.reason })}</p>
          {textUrl ? (
            <TextEditor
              className="note-live"
              accountId={accountId}
              url={textUrl}
              onError={failed}
              theme={shown}
            />
          ) : textUrl === null ? (
            <p className="note-problem">{t('view.textFailed')}</p>
          ) : (
            <div className="note-live-wait">
              <div className="spinner" />
            </div>
          )}
        </>
      ) : !plain ? (
        <div className="note-live-wait">
          <div className="spinner" />
        </div>
      ) : preview ? (
        <div className="note-preview">
          {text.trim() ? <MessageText markdown={text} /> : <p className="note-empty">{t('view.empty')}</p>}
        </div>
      ) : (
        <textarea
          ref={box}
          className="note-text"
          value={text}
          readOnly={readonly}
          spellCheck
          placeholder={t('view.placeholderPlain')}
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
            label={t('menu.category')}
            onClick={() => {
              menu.close()
              setNoteCategory(accountId, note)
            }}
          />
          <MenuItem
            icon={<Copy size={18} />}
            label={t('menu.copyText')}
            onClick={() => {
              menu.close()
              void copyText(live ?? text, t('menu.copied'))
            }}
          />
          {paper && (
            <MenuItem
              icon={<SunMoon size={18} />}
              label={t('menu.paperAsTheme')}
              onClick={() => {
                menu.close()
                setNoteView({ paper: null })
              }}
            />
          )}
          <MenuItem
            icon={<PanelLeft size={18} />}
            label={t('menu.addToLeftBar')}
            onClick={() => {
              menu.close()
              addShortcut(accountId, { kind: 'note', noteId: note.id }, note.title)
            }}
          />
          <MenuItem
            icon={<ExternalLink size={18} />}
            label={t('menu.openInNextcloud')}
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
                label={t('common:actions.delete')}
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
