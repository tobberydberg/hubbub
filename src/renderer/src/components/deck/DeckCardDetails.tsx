import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Editor } from '@tiptap/core'
import Placeholder from '@tiptap/extension-placeholder'
import { Archive, ArchiveRestore, ExternalLink, Pencil, Send, Tag, Trash2, X } from 'lucide-react'
import { docToMarkdown, markdownToHtml } from '@renderer/lib/collab/markdown'
import { noteExtensions } from '@renderer/lib/collab/schema'
import { findCard, sortStacks, type DeckBoard } from '@renderer/lib/deck'
import { dateLocale } from '@renderer/lib/locale'
import { useApp } from '@renderer/store/app'
import {
  addComment,
  archiveCard,
  deleteCard,
  deleteComment,
  moveCardTo,
  openCard,
  openInDeckWeb,
  saveCard,
  setCardDone,
  toggleAssignee,
  toggleLabel,
  useDeck
} from '@renderer/sync/deck'
import { openBoardDialog } from '@renderer/sync/deck-board'
import { Avatar } from '../common/Avatar'
import { DeckAttachments } from './DeckAttachments'

// A card's details beside the board: its title, whether it's done, its list, due date, tags, the people
// it's assigned to, its description (Markdown, written as in Notes), its attachments and its comments.

export function DeckCardDetails({
  accountId,
  board,
  cardId
}: {
  accountId: string
  board: DeckBoard
  cardId: number
}) {
  const { t } = useTranslation(['deck', 'common'])
  const stacks = useDeck((s) => s.accounts[accountId]?.stacks[board.id])
  const archived = useDeck((s) => s.accounts[accountId]?.archived[board.id])
  const comments = useDeck((s) => s.accounts[accountId]?.comments[cardId])
  const me = useApp((s) => s.accounts[accountId]?.info.userId)
  const card = findCard(stacks ?? [], cardId) ?? findCard(archived ?? [], cardId)
  const [title, setTitle] = useState(card?.title ?? '')
  const [comment, setComment] = useState('')
  useEffect(() => setTitle(card?.title ?? ''), [card?.title])
  if (!card) return null
  const editable = board.permissions.edit && !board.archived && !card.archived
  const lists = sortStacks(stacks ?? [])

  const send = async (): Promise<void> => {
    const text = comment.trim()
    if (!text) return
    setComment('')
    if (!(await addComment(accountId, board.id, card.id, text))) setComment(text)
  }

  return (
    <aside className="task-details deck-details" aria-label={t('deck.card.details')}>
      <div className="task-details-head">
        <input
          type="checkbox"
          className="task-check"
          checked={card.done !== null}
          disabled={!editable}
          aria-label={card.done ? t('deck.card.markNotDone') : t('deck.card.markDone')}
          style={{ accentColor: `#${board.color}` }}
          onChange={() => void setCardDone(accountId, board.id, card, card.done === null)}
        />
        <input
          className="task-details-title"
          value={title}
          disabled={!editable}
          aria-label={t('deck.card.title')}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() =>
            title.trim() && title !== card.title && void saveCard(accountId, board.id, card, { title })
          }
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        <button
          className="icon-btn"
          title={t('common:actions.close')}
          onClick={() => openCard(accountId, null)}
        >
          <X size={18} />
        </button>
      </div>
      <div className="task-details-body">
        {card.archived && (
          <p className="tasks-view-only small">
            <Archive size={13} /> {t('deck.card.archivedNote')}
          </p>
        )}
        <fieldset className="task-fields" disabled={!editable}>
          <label className="task-field">
            <span className="task-field-label">{t('deck.card.list')}</span>
            <select
              className="input"
              value={card.stackId}
              onChange={(e) => {
                const to = lists.find((s) => s.id === Number(e.target.value))
                if (to) void moveCardTo(accountId, board.id, card.id, to.id, to.cards.length)
              }}
            >
              {lists.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </label>
          <DueField due={card.due} onChange={(due) => void saveCard(accountId, board.id, card, { due })} />
        </fieldset>
        <div className="task-field column">
          <span className="task-field-label">
            <Tag size={13} /> {t('deck.card.tags')}
          </span>
          <span className="deck-chips">
            {board.labels.map((l) => {
              const on = card.labels.some((x) => x.id === l.id)
              return (
                <button
                  key={l.id}
                  className={`deck-label toggle-chip${on ? ' on' : ''}`}
                  style={{ ['--label-color' as string]: `#${l.color}` }}
                  aria-pressed={on}
                  disabled={!editable}
                  onClick={() => void toggleLabel(accountId, board.id, card, l.id)}
                >
                  {l.title}
                </button>
              )
            })}
            {!board.labels.length && <span className="help">{t('deck.card.noTags')}</span>}
            {board.permissions.manage && !board.archived && (
              <button
                className="link-btn deck2-edit-tags"
                onClick={() => openBoardDialog(accountId, { kind: 'tags', boardId: board.id })}
              >
                <Pencil size={12} /> {board.labels.length ? t('deck2.tags.edit') : t('deck2.tags.make')}
              </button>
            )}
          </span>
        </div>
        <div className="task-field column">
          <span className="task-field-label">{t('deck.card.assigned')}</span>
          <span className="deck-chips">
            {board.users
              .filter((u) => u.type === 0)
              .map((u) => {
                const on = card.assigned.some((x) => x.uid === u.uid)
                return (
                  <button
                    key={u.uid}
                    className={`deck-person toggle-chip${on ? ' on' : ''}`}
                    aria-pressed={on}
                    disabled={!editable}
                    onClick={() => void toggleAssignee(accountId, board.id, card, u.uid)}
                  >
                    <Avatar accountId={accountId} name={u.name} userId={u.uid} size={18} />
                    {u.uid === me ? t('deck.card.me', { name: u.name }) : u.name}
                  </button>
                )
              })}
          </span>
        </div>
        <div className="task-field column">
          <span className="task-field-label">{t('deck.card.description')}</span>
          <Description
            key={card.id}
            markdown={card.description}
            editable={editable}
            onSave={(description) => void saveCard(accountId, board.id, card, { description })}
          />
        </div>
        <DeckAttachments
          accountId={accountId}
          boardId={board.id}
          card={card}
          editable={board.permissions.edit && !board.archived}
        />
        <div className="deck-comments">
          <div className="task-field-label">{t('deck.card.commentsTitle')}</div>
          {card.id > 0 && (
            <div className="deck-comment-add">
              <textarea
                className="input"
                rows={2}
                value={comment}
                placeholder={t('deck.card.commentPlaceholder')}
                aria-label={t('deck.card.commentPlaceholder')}
                onChange={(e) => setComment(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send()
                }}
              />
              <button
                className="icon-btn"
                title={t('deck.card.sendComment')}
                disabled={!comment.trim()}
                onClick={() => void send()}
              >
                <Send size={16} />
              </button>
            </div>
          )}
          {(comments ?? []).map((c) => (
            <div key={c.id} className="deck-comment">
              <Avatar accountId={accountId} name={c.actorName} userId={c.actorId} size={24} />
              <div className="deck-comment-body">
                <div className="deck-comment-head">
                  <strong>{c.actorName}</strong>
                  <span className="deck-comment-time">
                    {new Date(c.at).toLocaleString(dateLocale(), COMMENT_TIME)}
                  </span>
                  {c.actorId === me && (
                    <button
                      className="icon-btn small"
                      title={t('deck.card.deleteComment')}
                      onClick={() => void deleteComment(accountId, board.id, card.id, c.id)}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
                <div className="deck-comment-text">{c.message}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="task-details-foot deck-details-foot">
        {board.permissions.edit && !board.archived && (
          <>
            <button
              className="btn btn-tertiary small"
              onClick={() => void archiveCard(accountId, board.id, card, !card.archived)}
            >
              {card.archived ? <ArchiveRestore size={14} /> : <Archive size={14} />}{' '}
              {card.archived ? t('deck.card.unarchive') : t('deck.card.archive')}
            </button>
            <button
              className="btn btn-tertiary danger small"
              onClick={() => deleteCard(accountId, board.id, card)}
            >
              <Trash2 size={14} /> {t('deck.card.delete')}
            </button>
          </>
        )}
        <span className="spacer" />
        {card.id > 0 && (
          <button
            className="btn btn-tertiary small"
            title={t('deck.card.openInNextcloud')}
            onClick={() => openInDeckWeb(accountId, board.id, card.id)}
          >
            <ExternalLink size={14} />
          </button>
        )}
      </div>
    </aside>
  )
}

/** When a comment was written: "9 Dec 14:05" */
const COMMENT_TIME: Intl.DateTimeFormatOptions = {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit'
}

const pad = (n: number): string => String(n).padStart(2, '0')

/** A due date with its time (Deck's always have one): changed when either is */
function DueField({ due, onChange }: { due: number | null; onChange: (due: number | null) => void }) {
  const { t } = useTranslation('deck')
  const d = due !== null ? new Date(due) : null
  const date = d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : ''
  const time = d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : ''
  const at = (day: string, hm: string): number | null => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
    if (!m) return null
    // A day without a time yet: midday, so it's the same day wherever it's read
    const tm = /^(\d{2}):(\d{2})$/.exec(hm)
    const [h, min] = tm ? [Number(tm[1]), Number(tm[2])] : [12, 0]
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), h, min).getTime()
  }
  return (
    <label className="task-field">
      <span className="task-field-label">{t('deck.card.due')}</span>
      <span className="task-when">
        <input
          type="date"
          className="input"
          value={date}
          aria-label={t('deck.card.dueDay')}
          onChange={(e) => onChange(e.target.value ? at(e.target.value, time) : null)}
        />
        <input
          type="time"
          className="input"
          value={time}
          aria-label={t('deck.card.dueTime')}
          disabled={!date}
          onChange={(e) => e.target.value && onChange(at(date, e.target.value))}
        />
        {date && (
          <button className="icon-btn small" title={t('deck.card.noDue')} onClick={() => onChange(null)}>
            <X size={14} />
          </button>
        )}
      </span>
    </label>
  )
}

/** A card's description: Markdown, formatted as it's written (as in Notes), saved when you leave it */
function Description({
  markdown,
  editable,
  onSave
}: {
  markdown: string
  editable: boolean
  onSave: (markdown: string) => void
}) {
  const { t } = useTranslation('deck')
  const host = useRef<HTMLDivElement>(null)
  const [editor, setEditor] = useState<Editor | null>(null)
  const saved = useRef(markdown)
  const save = useRef(onSave)
  save.current = onSave

  useEffect(() => {
    if (!host.current) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const e = new Editor({
      element: host.current,
      extensions: [
        ...noteExtensions(),
        Placeholder.configure({ placeholder: t('deck.card.descriptionPlaceholder') })
      ],
      content: markdownToHtml(markdown),
      editable,
      editorProps: {
        attributes: {
          class: 'collab-doc deck-description',
          spellcheck: 'true',
          'aria-label': t('deck.card.description')
        },
        // A link opens in the browser with ⌘ or Ctrl held (a click alone places the cursor in it)
        handleClick: (_view, _pos, event) => {
          const a = (event.target as HTMLElement | null)?.closest('a')
          const href = a?.getAttribute('href')
          if (!href || !(event.metaKey || event.ctrlKey || !editable)) return false
          if (/^https?:\/\//i.test(href)) void window.hubbub.app.openExternal(href)
          return true
        }
      },
      // Saved after a pause in writing, and when you leave it
      onUpdate: () => {
        clearTimeout(timer)
        timer = setTimeout(() => flush(), 1500)
      },
      onBlur: () => flush()
    })
    const flush = (): void => {
      clearTimeout(timer)
      if (e.isDestroyed) return
      const next = e.isEmpty ? '' : docToMarkdown(e.state.doc).trim()
      if (next !== saved.current.trim()) {
        saved.current = next
        save.current(next)
      }
    }
    setEditor(e)
    return () => {
      // Another card, or the details closed: what was written is saved first
      flush()
      e.destroy()
      setEditor(null)
    }
    // A new editor for another card (the component is keyed by it)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The description as changed elsewhere, while it isn't being written in
  useEffect(() => {
    if (!editor || editor.isFocused || markdown.trim() === saved.current.trim()) return
    saved.current = markdown
    editor.commands.setContent(markdownToHtml(markdown))
  }, [editor, markdown])

  useEffect(() => {
    editor?.setEditable(editable)
  }, [editor, editable])

  return <div ref={host} className="collab-editor deck-description-host" />
}
