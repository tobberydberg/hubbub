import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Archive,
  ArchiveRestore,
  CalendarDays,
  ExternalLink,
  LayoutGrid,
  MoreHorizontal,
  Palette,
  Pencil,
  Plus,
  Tag,
  Trash2,
  Users
} from 'lucide-react'
import { shownBoards, type DeckBoard } from '@renderer/lib/deck'
import { t } from '@renderer/i18n'
import { setApp, useApp } from '@renderer/store/app'
import {
  createBoard,
  deckOf,
  deleteBoard,
  openInDeckWeb,
  setBoardCalendar,
  setShowArchivedBoards,
  showBoard,
  updateBoard,
  useDeck
} from '@renderer/sync/deck'
import { openBoardDialog } from '@renderer/sync/deck-board'
import { loadTasks } from '@renderer/sync/tasks'
import { CallWidget } from '../calls/CallWidget'
import { ColorPicker } from '../common/ColorPicker'
import { anchorFrom, Menu, MenuItem, MenuSeparator, Popover, type Anchor } from '../common/Menu'
import { CALENDAR_COLORS } from '../calendar/CalendarSourceDialog'
import { PartSettingsButton } from '../common/PartSettings'
import { SidebarHead } from '../sidebar/SidebarHead'

// Deck's sidebar: a new board, all boards, and your boards each with its color (marked when shared), to
// rename, recolor, edit its tags, share, show in Calendar and Tasks or not, archive or delete; the archived ones behind
// a switch.

/** Asks for a name, then makes a board (in the next of the calendar colors) and shows it */
export function askNewBoard(accountId: string): void {
  const n = deckOf(accountId).boards.length
  setApp({
    modal: {
      type: 'ask-name',
      title: t('deck:deck.sidebar.newBoard'),
      placeholder: t('deck:deck.sidebar.boardName'),
      confirmLabel: t('common:actions.create'),
      onSubmit: (name) =>
        createBoard(accountId, name, CALENDAR_COLORS[n % CALENDAR_COLORS.length].replace(/^#/, ''))
    }
  })
}

export function DeckSidebar({ accountId }: { accountId: string }) {
  const { t } = useTranslation(['deck', 'common'])
  const label = useApp((s) => s.accounts[accountId]?.info.label)
  const state = useDeck((s) => s.accounts[accountId])
  const [menu, setMenu] = useState<{ anchor: Anchor; board: DeckBoard } | null>(null)
  const [coloring, setColoring] = useState<{ anchor: Anchor; board: DeckBoard } | null>(null)
  const archivedShown = !!state?.showArchivedBoards
  const boards = shownBoards(state?.boards ?? [], archivedShown)
  const archivedCount = (state?.boards ?? []).filter((b) => b.archived).length
  const open = state?.open ?? null

  const rename = (board: DeckBoard): void =>
    setApp({
      modal: {
        type: 'ask-name',
        title: t('deck.sidebar.renameTitle', { title: board.title }),
        placeholder: t('deck.sidebar.boardName'),
        confirmLabel: t('deck.sidebar.renameConfirm'),
        initial: board.title,
        onSubmit: (title) => updateBoard(accountId, board, { title: title.trim() })
      }
    })

  return (
    <aside className="sidebar">
      <SidebarHead title={<span className="sidebar-header-title static">{label}</span>}>
        <PartSettingsButton part="deck" />
      </SidebarHead>
      <div className="sidebar-scroll cal-side ws-side">
        <button className="cal-new" onClick={() => askNewBoard(accountId)}>
          <Plus size={16} /> {t('deck.sidebar.newBoard')}
        </button>
        <div className="cal-section">
          <div className="cal-section-title">
            {archivedShown ? t('deck.sidebar.archivedBoards') : t('deck.sidebar.boards')}
          </div>
          <button
            className={`cal-item${open === null ? ' active' : ''}`}
            onClick={() => showBoard(accountId, null)}
          >
            <LayoutGrid size={16} />
            <span className="cal-item-name">{t('deck.sidebar.allBoards')}</span>
          </button>
          {boards.map((b) => (
            <div key={b.id} className="cal-item-row task-list-row">
              <button
                className={`cal-item${open === b.id ? ' active' : ''}`}
                aria-current={open === b.id ? 'page' : undefined}
                onClick={() => showBoard(accountId, b.id)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  setMenu({ anchor: { x: e.clientX, y: e.clientY }, board: b })
                }}
              >
                <span className="task-list-dot" style={{ background: `#${b.color}` }} />
                <span className="cal-item-name">{b.title}</span>
                <span className="task-list-badges">
                  {b.shared && <Users size={13} aria-label={t('deck.sidebar.shared')} />}
                </span>
              </button>
              <button
                className="cal-item-edit"
                title={t('deck.sidebar.boardActions')}
                onClick={(e) => setMenu({ anchor: anchorFrom(e.currentTarget), board: b })}
              >
                <MoreHorizontal size={14} />
              </button>
            </div>
          ))}
          {!boards.length && state && !state.loading && (
            <p className="cal-side-note">
              {archivedShown ? t('deck.sidebar.noArchived') : t('deck.sidebar.noBoards')}
            </p>
          )}
        </div>
        {(archivedCount > 0 || archivedShown) && (
          <button className="cal-item" onClick={() => setShowArchivedBoards(accountId, !archivedShown)}>
            <Archive size={16} />
            <span className="cal-item-name">
              {archivedShown ? t('deck.sidebar.hideArchived') : t('deck.sidebar.showArchived')}
            </span>
            {!archivedShown && <span className="cal-item-count">{archivedCount}</span>}
          </button>
        )}
        {state?.error && <p className="cal-side-note error">{state.error}</p>}
        <button className="cal-side-link" onClick={() => openInDeckWeb(accountId, open)}>
          <ExternalLink size={13} /> {t('deck.sidebar.openInNextcloud')}
        </button>
      </div>
      {menu && (
        <Menu anchor={menu.anchor} onClose={() => setMenu(null)}>
          {menu.board.permissions.manage && (
            <>
              <MenuItem
                icon={<Pencil size={18} />}
                label={t('deck.sidebar.menu.rename')}
                onClick={() => {
                  setMenu(null)
                  rename(menu.board)
                }}
              />
              <MenuItem
                icon={<Palette size={18} />}
                label={t('deck.sidebar.menu.color')}
                onClick={() => {
                  setMenu(null)
                  setColoring({ anchor: menu.anchor, board: menu.board })
                }}
              />
              <MenuItem
                icon={<Tag size={18} />}
                label={t('deck2.tags.menu')}
                onClick={() => {
                  setMenu(null)
                  openBoardDialog(accountId, { kind: 'tags', boardId: menu.board.id })
                }}
              />
            </>
          )}
          <MenuItem
            icon={<CalendarDays size={18} />}
            label={t('deck.sidebar.menu.inCalendar')}
            checked={menu.board.calendar !== false}
            onClick={() => {
              setMenu(null)
              void setBoardCalendar(accountId, menu.board, menu.board.calendar === false).then(
                (changed) => void (changed && loadTasks(accountId))
              )
            }}
          />
          <MenuItem
            icon={<Users size={18} />}
            label={
              menu.board.permissions.manage ? t('deck.sidebar.menu.share') : t('deck2.sharing.sharedWith')
            }
            onClick={() => {
              setMenu(null)
              openBoardDialog(accountId, { kind: 'sharing', boardId: menu.board.id })
            }}
          />
          {menu.board.permissions.manage && (
            <>
              <MenuSeparator />
              <MenuItem
                icon={menu.board.archived ? <ArchiveRestore size={18} /> : <Archive size={18} />}
                label={
                  menu.board.archived ? t('deck.sidebar.menu.unarchive') : t('deck.sidebar.menu.archive')
                }
                onClick={() => {
                  setMenu(null)
                  void updateBoard(accountId, menu.board, { archived: !menu.board.archived })
                }}
              />
              <MenuItem
                icon={<Trash2 size={18} />}
                label={t('deck.sidebar.menu.delete')}
                danger
                onClick={() => {
                  setMenu(null)
                  deleteBoard(accountId, menu.board)
                }}
              />
            </>
          )}
        </Menu>
      )}
      {coloring && (
        <Popover
          anchor={coloring.anchor}
          onClose={() => setColoring(null)}
          className="popover cal-color-menu"
        >
          <div className="smart-picker-title">
            {t('deck.sidebar.colorOf', { title: coloring.board.title })}
          </div>
          <ColorPicker
            colors={CALENDAR_COLORS}
            value={`#${coloring.board.color}`}
            onChange={(color) => {
              setColoring(null)
              void updateBoard(accountId, coloring.board, { color: color.replace(/^#/, '') })
            }}
          />
        </Popover>
      )}
      <CallWidget />
    </aside>
  )
}
