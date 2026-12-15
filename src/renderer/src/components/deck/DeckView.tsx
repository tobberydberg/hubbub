import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlignLeft,
  Archive,
  CheckSquare,
  Clock,
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  GripVertical,
  ListChecks,
  MessageSquare,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Plus,
  SquareKanban,
  Trash2,
  Users,
  X
} from 'lucide-react'
import {
  dropIndex,
  hasDoneList,
  keyMove,
  shownBoards,
  sortStacks,
  stackKeyMove,
  type DeckBoard,
  type DeckCard,
  type DeckStack
} from '@renderer/lib/deck'
import { setApp } from '@renderer/store/app'
import {
  createCard,
  createStack,
  deleteStack,
  loadBoard,
  loadBoards,
  moveCardTo,
  openCard,
  openInDeckWeb,
  renameStack,
  setShowArchivedCards,
  showBoard,
  useDeck,
  type AccountDeck
} from '@renderer/sync/deck'
import { moveStackTo, openBoardDialog, setDoneList } from '@renderer/sync/deck-board'
import { Avatar } from '../common/Avatar'
import { Menu, MenuItem, MenuSeparator, anchorFrom, type Anchor } from '../common/Menu'
import { OfflineNotice } from '../common/PendingChanges'
import { announce } from '../common/a11y'
import { whenText } from '../tasks/TasksView'
import { askNewBoard } from './DeckSidebar'
import { DeckCardDetails } from './DeckCardDetails'
import { DeckSharing } from './DeckSharing'
import { DeckTags } from './DeckTags'
import { paced } from '@renderer/sync/pace'

// Deck: all your boards as tiles, or a board as its lists side by side, each with its cards (their tags,
// due date, people, comments), to add to, drag between and into place, and open beside the board. From
// the keyboard: the arrow keys go from card to card (← → to the list beside), Enter opens one, and Alt
// with an arrow moves it as dragging does. Those who may manage the board move lists too: by their
// heading, or by the handle beside a list's name with ← and →.

const DRAG_TYPE = 'application/x-hubbub-deck-card'
const LIST_DRAG_TYPE = 'application/x-hubbub-deck-list'

export function DeckView({ accountId }: { accountId: string }) {
  const state = useDeck((s) => s.accounts[accountId])
  const open = state?.open ?? null
  const board = state?.boards.find((b) => b.id === open)
  const dialog = state?.dialog
  const dialogBoard = dialog && state?.boards.find((b) => b.id === dialog.boardId)

  // Read again now and then while Deck shows (only what changed is read; less often while nobody looks)
  useEffect(() => {
    void loadBoards(accountId)
    const timer = setInterval(
      paced(() => void loadBoards(accountId)),
      60_000
    )
    return () => clearInterval(timer)
  }, [accountId])
  useEffect(() => {
    if (open !== null) void loadBoard(accountId, open)
  }, [accountId, open])

  return (
    <main className="center deck-view">
      <div className="deck-main">
        <OfflineNotice accountId={accountId} part="deck" />
        {open === null || !board ? (
          <BoardGrid accountId={accountId} state={state} />
        ) : (
          <BoardColumns accountId={accountId} board={board} state={state!} />
        )}
      </div>
      {board && state?.card != null && (
        <DeckCardDetails key={state.card} accountId={accountId} board={board} cardId={state.card} />
      )}
      {dialog?.kind === 'sharing' && dialogBoard && <DeckSharing accountId={accountId} board={dialogBoard} />}
      {dialog?.kind === 'tags' && dialogBoard && <DeckTags accountId={accountId} board={dialogBoard} />}
    </main>
  )
}

/** All boards, as tiles in their colors */
function BoardGrid({ accountId, state }: { accountId: string; state: AccountDeck | undefined }) {
  const { t } = useTranslation('deck')
  const archived = !!state?.showArchivedBoards
  const boards = shownBoards(state?.boards ?? [], archived)
  return (
    <>
      <header className="tasks-head">
        <h2>{archived ? t('deck.sidebar.archivedBoards') : t('deck.sidebar.boards')}</h2>
        <span className="tasks-count">{boards.length || ''}</span>
      </header>
      <div className="deck-grid-scroll">
        {!state || (state.loading && !state.boards.length) ? (
          <div className="empty-state">
            <div className="spinner" />
          </div>
        ) : !boards.length && archived ? (
          <div className="empty-state">
            <Archive size={40} strokeWidth={1.5} />
            <p>{t('deck.sidebar.noArchived')}</p>
          </div>
        ) : (
          <div className="deck-grid" role="list">
            {boards.map((b) => (
              <button
                key={b.id}
                role="listitem"
                className="deck-tile"
                style={{ ['--board-color' as string]: `#${b.color}` }}
                onClick={() => showBoard(accountId, b.id)}
              >
                <span className="deck-tile-band" />
                <span className="deck-tile-title">{b.title}</span>
                <span className="deck-tile-meta">
                  {b.shared && <Users size={13} aria-label={t('deck.sidebar.shared')} />}
                  {b.owner.name}
                </span>
              </button>
            ))}
            {!archived && (
              <button className="deck-tile new" onClick={() => askNewBoard(accountId)}>
                <Plus size={20} />
                <span className="deck-tile-title">{t('deck.sidebar.newBoard')}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </>
  )
}

/** A board: its lists side by side */
function BoardColumns({
  accountId,
  board,
  state
}: {
  accountId: string
  board: DeckBoard
  state: AccountDeck
}) {
  const { t } = useTranslation(['deck', 'common'])
  const stacks = useMemo(() => sortStacks(state.stacks[board.id] ?? []), [state.stacks, board.id])
  const archived = state.showArchivedCards ? (state.archived[board.id] ?? []) : []
  const editable = board.permissions.edit && !board.archived
  const [addingList, setAddingList] = useState(false)
  const [listName, setListName] = useState('')
  const [dragging, setDragging] = useState<number | null>(null)
  const [over, setOver] = useState<{ stackId: number; before: number | null } | null>(null)
  const [focusId, setFocusId] = useState<number | null>(null)
  const [listDrag, setListDrag] = useState<number | null>(null)
  const [listOver, setListOver] = useState<number | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const manage = board.permissions.manage && !board.archived
  const doneSupported = hasDoneList(stacks)

  /** Moves a list to a place, says where for a screen reader, and keeps the focus on its handle */
  const moveList = (stack: DeckStack, index: number): void =>
    void moveStackTo(accountId, board.id, stack.id, index).then((moved) => {
      if (!moved) return
      requestAnimationFrame(() =>
        root.current?.querySelector<HTMLElement>(`[data-list-grip="${stack.id}"]`)?.focus()
      )
      announce(t('deck2.lists.movedTo', { list: stack.title, n: index + 1, count: stacks.length }))
    })

  const focusCard = (id: number): void =>
    void requestAnimationFrame(() =>
      root.current?.querySelector<HTMLElement>(`.deck-card[data-card="${id}"]`)?.focus()
    )

  const drop = (e: DragEvent, stack: DeckStack, before: number | null): void => {
    e.preventDefault()
    e.stopPropagation()
    setOver(null)
    setDragging(null)
    const id = Number(e.dataTransfer.getData(DRAG_TYPE))
    if (!id || id === before) return
    void moveCardTo(accountId, board.id, id, stack.id, dropIndex(stack, id, before))
  }

  /** The arrow keys between cards, Alt with an arrow to move one, Enter to open it */
  const onCardKey = (e: KeyboardEvent<HTMLElement>, card: DeckCard): void => {
    const way = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[e.key] as
      'up' | 'down' | 'left' | 'right' | undefined
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      openCard(accountId, card.id)
      return
    }
    if (!way || e.ctrlKey || e.metaKey || e.shiftKey) return
    e.preventDefault()
    e.stopPropagation()
    const to = keyMove(stacks, card.id, way)
    if (!to) return
    if (e.altKey) {
      if (!editable) return
      const list = stacks.find((s) => s.id === to.stackId)
      void moveCardTo(accountId, board.id, card.id, to.stackId, to.index).then(() => {
        focusCard(card.id)
        announce(t('deck.a11y.movedTo', { list: list?.title ?? '', n: to.index + 1 }))
      })
      return
    }
    const list = stacks.find((s) => s.id === to.stackId)
    const next = list?.cards[Math.min(to.index, list.cards.length - 1)]
    if (next) {
      setFocusId(next.id)
      focusCard(next.id)
    }
  }
  // One Tab stop for the cards: the one last moved to, else the open one, else the first
  const firstId = stacks.find((s) => s.cards.length)?.cards[0]?.id ?? null
  const all = stacks.flatMap((s) => s.cards.map((c) => c.id))
  const stop = [focusId, state.card, firstId].find((id) => id !== null && all.includes(id)) ?? null

  const addList = async (): Promise<void> => {
    const name = listName.trim()
    if (!name) return
    if (await createStack(accountId, board.id, name)) {
      setListName('')
      setAddingList(false)
    }
  }

  return (
    <>
      <header className="tasks-head">
        <span className="task-list-dot big" style={{ background: `#${board.color}` }} />
        <h2>{board.title}</h2>
        {board.archived && <span className="tasks-origin view-only">{t('deck.board.archived')}</span>}
        {!board.permissions.edit && (
          <span className="tasks-origin view-only">{t('deck.board.viewOnly')}</span>
        )}
        <span className="spacer" />
        <label className="deck-switch">
          <input
            type="checkbox"
            checked={state.showArchivedCards}
            onChange={(e) => void setShowArchivedCards(accountId, e.target.checked)}
          />
          {t('deck.board.showArchived')}
        </label>
        <button
          className="btn btn-tertiary small"
          title={t('deck2.sharing.button')}
          onClick={() => openBoardDialog(accountId, { kind: 'sharing', boardId: board.id })}
        >
          <Users size={14} />{' '}
          {board.shares?.length
            ? t('deck2.sharing.count', { count: board.shares.length })
            : t('deck2.sharing.shareButton')}
        </button>
        <button
          className="btn btn-tertiary small"
          title={t('deck.board.openInNextcloudHint')}
          onClick={() => openInDeckWeb(accountId, board.id)}
        >
          <ExternalLink size={14} /> {t('deck.board.openInNextcloud')}
        </button>
      </header>
      <div className="deck-board" ref={root}>
        {!state.stacks[board.id] ? (
          <div className="empty-state">
            <div className="spinner" />
          </div>
        ) : (
          <>
            {stacks.map((s) => (
              <Column
                key={s.id}
                accountId={accountId}
                board={board}
                stack={s}
                archived={archived.find((a) => a.id === s.id)?.cards ?? []}
                editable={editable}
                openId={state.card}
                stop={stop}
                dragging={dragging}
                over={over?.stackId === s.id ? over.before : undefined}
                onDragStart={(e, card) => {
                  e.dataTransfer.setData(DRAG_TYPE, String(card.id))
                  e.dataTransfer.effectAllowed = 'move'
                  setDragging(card.id)
                }}
                onDragEnd={() => {
                  setDragging(null)
                  setOver(null)
                }}
                onDragOver={(e, before) => {
                  if (!editable || !e.dataTransfer.types.includes(DRAG_TYPE)) return
                  e.preventDefault()
                  e.stopPropagation()
                  e.dataTransfer.dropEffect = 'move'
                  if (over?.stackId !== s.id || over.before !== before) setOver({ stackId: s.id, before })
                }}
                onDrop={drop}
                onCardKey={onCardKey}
                onCardFocus={setFocusId}
                lists={
                  manage
                    ? {
                        index: stacks.indexOf(s),
                        count: stacks.length,
                        doneSupported,
                        dragging: listDrag === s.id,
                        // The side a list dragged here goes to: after it when coming from the left
                        dropSide:
                          listOver === s.id && listDrag !== null && listDrag !== s.id
                            ? stacks.findIndex((x) => x.id === listDrag) < stacks.indexOf(s)
                              ? 'after'
                              : 'before'
                            : null,
                        onDragStart: (e) => {
                          e.dataTransfer.setData(LIST_DRAG_TYPE, String(s.id))
                          e.dataTransfer.effectAllowed = 'move'
                          setListDrag(s.id)
                        },
                        onDragEnd: () => {
                          setListDrag(null)
                          setListOver(null)
                        },
                        onDragOver: (e) => {
                          if (!e.dataTransfer.types.includes(LIST_DRAG_TYPE)) return false
                          e.preventDefault()
                          e.dataTransfer.dropEffect = 'move'
                          if (listOver !== s.id) setListOver(s.id)
                          return true
                        },
                        onDrop: (e) => {
                          if (!e.dataTransfer.types.includes(LIST_DRAG_TYPE)) return false
                          e.preventDefault()
                          const id = Number(e.dataTransfer.getData(LIST_DRAG_TYPE))
                          setListDrag(null)
                          setListOver(null)
                          const moving = stacks.find((x) => x.id === id)
                          if (moving && id !== s.id) moveList(moving, stacks.indexOf(s))
                          return true
                        },
                        onMove: (way) => {
                          const to = stackKeyMove(stacks, s.id, way)
                          if (to !== null) moveList(s, to)
                        }
                      }
                    : null
                }
              />
            ))}
            {board.permissions.manage && !board.archived && (
              <div className="deck-column new">
                {addingList ? (
                  <div className="deck-add-list">
                    <input
                      className="input"
                      autoFocus
                      value={listName}
                      placeholder={t('deck.board.listName')}
                      aria-label={t('deck.board.listName')}
                      onChange={(e) => setListName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void addList()
                        if (e.key === 'Escape') setAddingList(false)
                      }}
                    />
                    <button className="btn btn-primary small" onClick={() => void addList()}>
                      {t('common:actions.add')}
                    </button>
                    <button
                      className="icon-btn small"
                      title={t('common:actions.cancel')}
                      onClick={() => setAddingList(false)}
                    >
                      <X size={14} />
                    </button>
                  </div>
                ) : (
                  <button className="deck-add-list-btn" onClick={() => setAddingList(true)}>
                    <Plus size={16} /> {t('deck.board.addList')}
                  </button>
                )}
              </div>
            )}
            {!stacks.length && !board.permissions.manage && (
              <div className="empty-state">
                <SquareKanban size={40} strokeWidth={1.5} />
                <p>{t('deck.board.empty')}</p>
              </div>
            )}
          </>
        )}
      </div>
    </>
  )
}

interface ColumnProps {
  accountId: string
  board: DeckBoard
  stack: DeckStack
  archived: DeckCard[]
  editable: boolean
  openId: number | null
  /** The card that is the board's Tab stop */
  stop: number | null
  dragging: number | null
  /** Where a card dragged over this list would go: before a card, or (null) last; undefined: not here */
  over: number | null | undefined
  onDragStart: (e: DragEvent, card: DeckCard) => void
  onDragEnd: () => void
  onDragOver: (e: DragEvent, before: number | null) => void
  onDrop: (e: DragEvent, stack: DeckStack, before: number | null) => void
  onCardKey: (e: KeyboardEvent<HTMLElement>, card: DeckCard) => void
  onCardFocus: (id: number) => void
  /** Moving the list and its "done" setting, for those who may manage the board (else null) */
  lists: ListMoves | null
}

interface ListMoves {
  /** Its place among the board's lists, and how many there are */
  index: number
  count: number
  /** The server's Deck has a "done" list to set */
  doneSupported: boolean
  dragging: boolean
  /** Where a list dragged over this one would go */
  dropSide: 'before' | 'after' | null
  onDragStart: (e: DragEvent) => void
  onDragEnd: () => void
  /** Whether it was a list dragged (else it's for the cards) */
  onDragOver: (e: DragEvent) => boolean
  onDrop: (e: DragEvent) => boolean
  onMove: (way: 'left' | 'right') => void
}

/** A list: its name, its cards, and a line to add one */
function Column(p: ColumnProps) {
  const { t } = useTranslation(['deck', 'common'])
  const { accountId, board, stack, editable, lists } = p
  const [menu, setMenu] = useState<Anchor | null>(null)
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const add = async (): Promise<void> => {
    const text = title.trim()
    if (!text) return
    setTitle('')
    if ((await createCard(accountId, board.id, stack.id, text)) === null) setTitle(text)
  }
  const rename = (): void =>
    setApp({
      modal: {
        type: 'ask-name',
        title: t('deck.list.renameTitle', { title: stack.title }),
        placeholder: t('deck.board.listName'),
        confirmLabel: t('deck.sidebar.renameConfirm'),
        initial: stack.title,
        onSubmit: (name) => renameStack(accountId, stack, name)
      }
    })
  return (
    <section
      className={`deck-column${p.over === null ? ' drop-end' : ''}${lists?.dragging ? ' deck2-list-dragging' : ''}${lists?.dropSide ? ` deck2-list-drop-${lists.dropSide}` : ''}`}
      aria-label={t('deck.list.label', { title: stack.title, count: stack.cards.length })}
      onDragOver={(e) => lists?.onDragOver(e) || p.onDragOver(e, null)}
      onDrop={(e) => lists?.onDrop(e) || p.onDrop(e, stack, null)}
    >
      <div
        className="deck-column-head"
        draggable={!!lists}
        onDragStart={(e) => {
          if (e.target !== e.currentTarget) return
          lists?.onDragStart(e)
        }}
        onDragEnd={lists?.onDragEnd}
      >
        {lists && (
          <button
            className="icon-btn small deck2-list-grip"
            data-list-grip={stack.id}
            title={t('deck2.lists.grip', { title: stack.title })}
            aria-label={t('deck2.lists.gripLabel', {
              title: stack.title,
              n: lists.index + 1,
              count: lists.count
            })}
            onKeyDown={(e) => {
              const way = { ArrowLeft: 'left', ArrowRight: 'right' }[e.key] as 'left' | 'right' | undefined
              if (!way || e.ctrlKey || e.metaKey || e.shiftKey) return
              e.preventDefault()
              e.stopPropagation()
              lists.onMove(way)
            }}
          >
            <GripVertical size={14} />
          </button>
        )}
        <h3 className="deck-column-title" title={stack.title}>
          {stack.title}
        </h3>
        {stack.doneColumn && <CheckSquare size={14} aria-label={t('deck.list.doneList')} />}
        <span className="tasks-count">{stack.cards.length || ''}</span>
        {board.permissions.manage && !board.archived && (
          <button
            className="icon-btn small"
            title={t('deck.list.actions')}
            onClick={(e) => setMenu(anchorFrom(e.currentTarget, 'right'))}
          >
            <MoreHorizontal size={16} />
          </button>
        )}
      </div>
      <div className="deck-cards" role="list">
        {stack.cards.map((c) => (
          <CardTile
            key={c.id}
            accountId={accountId}
            card={c}
            open={p.openId === c.id}
            stop={p.stop === c.id}
            draggable={editable}
            dragging={p.dragging === c.id}
            dropBefore={p.over === c.id}
            onOpen={() => openCard(accountId, p.openId === c.id ? null : c.id)}
            onDragStart={(e) => p.onDragStart(e, c)}
            onDragEnd={p.onDragEnd}
            onDragOver={(e) => p.onDragOver(e, c.id)}
            onDrop={(e) => p.onDrop(e, stack, c.id)}
            onKeyDown={(e) => p.onCardKey(e, c)}
            onFocus={() => p.onCardFocus(c.id)}
          />
        ))}
        {p.archived.map((c) => (
          <CardTile
            key={c.id}
            accountId={accountId}
            card={c}
            open={p.openId === c.id}
            stop={false}
            draggable={false}
            dragging={false}
            dropBefore={false}
            onOpen={() => openCard(accountId, p.openId === c.id ? null : c.id)}
          />
        ))}
      </div>
      {editable &&
        (adding ? (
          <div className="deck-add-card">
            <input
              className="input"
              autoFocus
              value={title}
              placeholder={t('deck.list.cardTitle')}
              aria-label={t('deck.list.cardTitle')}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void add()
                if (e.key === 'Escape') {
                  setAdding(false)
                  setTitle('')
                }
              }}
              onBlur={() => !title.trim() && setAdding(false)}
            />
          </div>
        ) : (
          <button className="deck-add-card-btn" onClick={() => setAdding(true)}>
            <Plus size={14} /> {t('deck.list.addCard')}
          </button>
        ))}
      {menu && (
        <Menu anchor={menu} onClose={() => setMenu(null)}>
          <MenuItem
            icon={<Pencil size={18} />}
            label={t('deck.list.rename')}
            onClick={() => {
              setMenu(null)
              rename()
            }}
          />
          {lists && (
            <>
              <MenuItem
                icon={<ArrowLeft size={18} />}
                label={t('deck2.lists.moveLeft')}
                disabled={lists.index === 0}
                onClick={() => {
                  setMenu(null)
                  lists.onMove('left')
                }}
              />
              <MenuItem
                icon={<ArrowRight size={18} />}
                label={t('deck2.lists.moveRight')}
                disabled={lists.index === lists.count - 1}
                onClick={() => {
                  setMenu(null)
                  lists.onMove('right')
                }}
              />
              {lists.doneSupported && (
                <MenuItem
                  icon={<ListChecks size={18} />}
                  label={t('deck2.lists.doneList')}
                  checked={!!stack.doneColumn}
                  onClick={() => {
                    setMenu(null)
                    void setDoneList(accountId, stack, !stack.doneColumn)
                  }}
                />
              )}
            </>
          )}
          <MenuSeparator />
          <MenuItem
            icon={<Trash2 size={18} />}
            label={t('deck.list.delete')}
            danger
            onClick={() => {
              setMenu(null)
              deleteStack(accountId, stack)
            }}
          />
        </Menu>
      )}
    </section>
  )
}

/** A card on the board: its title, tags, due date, people, comments and attachments */
function CardTile({
  accountId,
  card,
  open,
  stop,
  draggable,
  dragging,
  dropBefore,
  onOpen,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  onKeyDown,
  onFocus
}: {
  accountId: string
  card: DeckCard
  open: boolean
  stop: boolean
  draggable: boolean
  dragging: boolean
  dropBefore: boolean
  onOpen: () => void
  onDragStart?: (e: DragEvent) => void
  onDragEnd?: () => void
  onDragOver?: (e: DragEvent) => void
  onDrop?: (e: DragEvent) => void
  onKeyDown?: (e: KeyboardEvent<HTMLElement>) => void
  onFocus?: () => void
}) {
  const { t } = useTranslation('deck')
  const now = Date.now()
  const late = card.due !== null && !card.done && card.due < now
  return (
    <div
      role="listitem"
      className={`deck-card${open ? ' active' : ''}${card.done ? ' done' : ''}${card.archived ? ' archived' : ''}${dragging ? ' dragging' : ''}${dropBefore ? ' drop-before' : ''}`}
      data-card={card.id}
      tabIndex={stop ? 0 : -1}
      aria-current={open ? 'true' : undefined}
      aria-label={t('deck.card.label', { title: card.title })}
      draggable={draggable && !card.archived}
      onClick={onOpen}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      {card.labels.length > 0 && (
        <span className="deck-card-labels">
          {card.labels.map((l) => (
            <span key={l.id} className="deck-label" style={{ ['--label-color' as string]: `#${l.color}` }}>
              {l.title}
            </span>
          ))}
        </span>
      )}
      <span className="deck-card-title">
        {card.done && <CheckSquare size={14} aria-label={t('deck.card.done')} />}
        {card.title}
      </span>
      <span className="deck-card-meta">
        {card.due !== null && (
          <span className={`deck-due${late ? ' late' : ''}${card.done ? ' done' : ''}`}>
            <Clock size={12} /> {whenText(card.due, false, now)}
          </span>
        )}
        {card.archived && (
          <span>
            <Archive size={12} /> {t('deck.card.archived')}
          </span>
        )}
        {card.description.trim() && (
          <span title={t('deck.card.hasDescription')}>
            <AlignLeft size={12} aria-label={t('deck.card.hasDescription')} />
          </span>
        )}
        {card.comments > 0 && (
          <span title={t('deck.card.comments', { count: card.comments })}>
            <MessageSquare size={12} /> {card.comments}
          </span>
        )}
        {card.attachments > 0 && (
          <span title={t('deck.card.attachments', { count: card.attachments })}>
            <Paperclip size={12} /> {card.attachments}
          </span>
        )}
        {card.assigned.length > 0 && (
          <span className="deck-card-people">
            {card.assigned.slice(0, 3).map((u) => (
              <span key={u.uid} title={u.name}>
                <Avatar accountId={accountId} name={u.name} userId={u.uid} size={20} />
              </span>
            ))}
          </span>
        )}
      </span>
    </div>
  )
}
