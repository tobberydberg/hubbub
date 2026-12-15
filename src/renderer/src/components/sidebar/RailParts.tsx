import { useState, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Globe,
  Pencil,
  Pin,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  X
} from 'lucide-react'
import {
  intoDock,
  MORE_AT_FIRST,
  modeOrder,
  moveAmong,
  outOfDock,
  placeBy,
  placeMore,
  type RailStyle
} from '@renderer/lib/rail'
import { usePrefs } from '@renderer/store/prefs'
import {
  addShortcut,
  editShortcut,
  openShortcut,
  removeShortcut,
  shortcutsOf
} from '@renderer/sync/shortcuts'
import { Menu, MenuItem, MenuSeparator, Popover, type Anchor } from '../common/Menu'
import { useSpringLoad } from '../common/drop'
import { announce } from '../common/a11y'
import { openPartSettings, usePartSettingsLabel } from '../common/PartSettings'
import { ShortcutIcon } from './ShortcutIcons'
import { countText, openRailSettings, type RailItem } from './rail-items'

// What the bar and the dock have in common: a button (its icon, its name when chosen, its badge), dragging
// and Alt+arrows to move it, its right-click menu (open, move it under More or back, up, down, its settings),
// and what More opens: on the bar, the apps and shortcuts put under it, each with a pin to put it back; under
// the dock, those that didn't fit, in your order.

const DRAG_TYPE = 'application/x-hubbub-mode'

/**
 * Alt+↑ or Alt+↓ (and in a row of buttons, Alt+← →), for moving what has the focus: -1 up or left, 1 down
 * or right, 0 for other keys
 */
export const moveKey = (e: KeyboardEvent, across = false): -1 | 1 | 0 => {
  if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return 0
  if (e.key === 'ArrowUp' || (across && e.key === 'ArrowLeft')) return -1
  if (e.key === 'ArrowDown' || (across && e.key === 'ArrowRight')) return 1
  return 0
}

export interface DragProps {
  id: string
  over: string | null
  onDragStart: (e: DragEvent, id: string) => void
  onDragOver: (e: DragEvent, id: string) => void
  onDrop: (e: DragEvent, id: string) => void
  onDragEnd: () => void
  /** Alt+arrows: one place up or down */
  onMove: (id: string, d: -1 | 1) => void
}

/** Where the buttons are: in the order with those shown on the bar (or in the dock), and under More */
export interface RailSplit {
  /** All shown, in order */
  shown: string[]
  /** On the bar, or in the dock */
  on: string[]
  more: string[]
}

/**
 * Moving the buttons, for a server: dragging, Alt+arrows and the menu's Move up and down among those beside
 * it (on the bar or under More; the dock's are one list), and under More or back. `root` is where the
 * buttons are, to keep the focus on one moved.
 */
export function useRailMoves(
  accountId: string,
  style: RailStyle,
  split: RailSplit,
  root: () => HTMLElement | null
) {
  const { t } = useTranslation()
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const order = (): string[] =>
    modeOrder(
      usePrefs.getState().railOrder,
      shortcutsOf(accountId).map((s) => s.id)
    )
  const under = (id: string): boolean => split.more.includes(id)
  /** Those it moves up and down among */
  const beside = (id: string): string[] =>
    style === 'dock' ? split.shown : under(id) ? split.more : split.on
  const keepFocus = (id: string, said: string): void => {
    requestAnimationFrame(() => {
      root()
        ?.querySelector<HTMLElement>(`[data-mode="${CSS.escape(id)}"]`)
        ?.focus()
      announce(said)
    })
  }

  const moves = {
    dragging,
    canMove: (id: string, d: -1 | 1): boolean => {
      const list = beside(id)
      const at = list.indexOf(id)
      return at >= 0 && !!list[at + d]
    },
    move: (id: string, d: -1 | 1): void => {
      const next = moveAmong(order(), id, beside(id), d)
      if (!next) return
      usePrefs.getState().set({ railOrder: next })
      keepFocus(id, t(d < 0 ? 'a11y.movedUp' : 'a11y.movedDown'))
    },
    /** Whether it can go under More (or back): in the dock, only when something is under More */
    canToggle: (id: string): boolean => style === 'bar' || under(id) || split.more.length > 0,
    toggleMore: (id: string): void => {
      const toMore = !under(id)
      const prefs = usePrefs.getState()
      if (style === 'bar') prefs.set(placeMore(prefs.railMore, prefs.railPlaced, id, toMore))
      else {
        const next = toMore ? outOfDock(order(), id, split.more) : intoDock(order(), id, split.on)
        // One that starts under More (Activity) is placed, or put back there
        const placed = MORE_AT_FIRST.includes(id)
          ? placeMore(prefs.railMore, prefs.railPlaced, id, toMore)
          : {}
        prefs.set({ ...(next ? { railOrder: next } : {}), ...placed })
      }
      announce(
        toMore ? t('rail.movedUnderMore') : t(style === 'bar' ? 'rail.movedToBar' : 'rail.movedToDock')
      )
    },
    drag: (id: string): DragProps => ({
      id,
      over,
      onDragStart: (e, which) => {
        e.dataTransfer.setData(DRAG_TYPE, which)
        e.dataTransfer.effectAllowed = 'move'
        setDragging(which)
      },
      onDragOver: (e, which) => {
        if (!dragging || !e.dataTransfer.types.includes(DRAG_TYPE)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        setOver(which === dragging ? null : which)
      },
      onDrop: (e, which) => {
        e.preventDefault()
        const moved = e.dataTransfer.getData(DRAG_TYPE)
        setDragging(null)
        setOver(null)
        if (!moved || moved === which) return
        // Dropped on a button: it goes in that one's place, the others move along
        const now = order()
        const prefs = usePrefs.getState()
        // In the dock, one that starts under More (Activity) dropped among the dock's is placed there
        const placed =
          style === 'dock' && MORE_AT_FIRST.includes(moved) && split.on.includes(which)
            ? placeMore(prefs.railMore, prefs.railPlaced, moved, false)
            : {}
        prefs.set({
          railOrder: placeBy(now, moved, which, now.indexOf(moved) < now.indexOf(which)),
          ...placed
        })
      },
      onDragEnd: () => {
        setDragging(null)
        setOver(null)
      },
      onMove: (m, d) => moves.move(m, d)
    })
  }
  return moves
}

export type RailMoves = ReturnType<typeof useRailMoves>

/** A count on a button, or a dot for something unread */
export function RailBadges({ item }: { item: RailItem }) {
  return (
    <>
      {item.badge && (
        <span
          className={`rail-badge${item.badge.alert ? ' alert' : ''}`}
          title={item.badge.title || undefined}
        >
          {countText(item.badge.n)}
        </span>
      )}
      {item.dot && <span className="rail-dot" />}
      {item.status}
    </>
  )
}

/**
 * One of the buttons: on the bar (a tab, with its name under it when chosen), in the dock under the sidebar
 * or in the top bar (only its icon). Something dragged from another part and held on it opens it.
 */
export function RailButton({
  item,
  variant,
  large = false,
  labels = false,
  drag,
  onMenu
}: {
  item: RailItem
  variant: 'bar' | 'dock' | 'top'
  large?: boolean
  labels?: boolean
  drag?: DragProps
  onMenu?: (e: MouseEvent, item: RailItem) => void
}) {
  const spring = useSpringLoad(item.open)
  const bar = variant === 'bar'
  const size = item.size + (bar && large ? 6 : variant === 'top' ? -1 : 0)
  return (
    <button
      role={bar ? 'tab' : undefined}
      aria-selected={bar ? item.on : undefined}
      aria-current={!bar && item.on ? 'page' : undefined}
      className={`server-mode${bar ? '' : ' dock-btn'}${item.on ? ' on' : ''}${drag && drag.over === item.id ? ' drop-target' : ''}${spring.armed ? ' spring' : ''}`}
      title={bar && labels ? undefined : item.label}
      aria-label={item.label}
      data-mode={item.id}
      onClick={item.open}
      onContextMenu={
        onMenu &&
        ((e) => {
          e.preventDefault()
          e.stopPropagation()
          onMenu(e, item)
        })
      }
      onKeyDown={(e) => {
        const d = drag ? moveKey(e, !bar) : 0
        if (!d || !drag) return
        e.preventDefault()
        e.stopPropagation()
        drag.onMove(item.id, d)
      }}
      draggable={!!drag}
      onDragStart={drag && ((e) => drag.onDragStart(e, item.id))}
      onDragOver={drag && ((e) => drag.onDragOver(e, item.id))}
      onDragEnter={spring.props.onDragEnter}
      onDragLeave={spring.props.onDragLeave}
      onDrop={(e) => {
        spring.props.onDrop()
        drag?.onDrop(e, item.id)
      }}
      onDragEnd={drag?.onDragEnd}
    >
      <span className="server-mode-icon">
        {item.icon(size)}
        {item.date && <span className="server-mode-date">{new Date().getDate()}</span>}
        <RailBadges item={item} />
      </span>
      {bar && labels && <span className="server-mode-label">{item.title}</span>}
    </button>
  )
}

/** A right-click on a button (or on the bar itself, with `item` null) */
export interface RailMenuState {
  anchor: Anchor
  item: RailItem | null
}

/**
 * A button's right-click menu: open, change or remove a shortcut; the part's settings; under More or back,
 * up and down; then for the bar as a whole, a link to add, the usual order, and its settings
 */
export function RailMenu({
  state,
  accountId,
  serverUrl,
  style,
  split,
  moves,
  onClose
}: {
  state: RailMenuState
  accountId: string
  serverUrl: string
  style: RailStyle
  split: RailSplit
  moves: RailMoves
  onClose: () => void
}) {
  const { t } = useTranslation()
  const railOrder = usePrefs((s) => s.railOrder)
  const partSettingsLabel = usePartSettingsLabel()
  const { item } = state
  const shortcut = item?.shortcut
  // A Microsoft account's parts stay as they are
  const movable = item && !item.fixed ? item.id : null
  const under = !!movable && split.more.includes(movable)
  const run = (fn: () => void) => () => {
    onClose()
    fn()
  }
  return (
    <Menu anchor={state.anchor} onClose={onClose}>
      {shortcut && (
        <>
          <MenuItem
            icon={<ShortcutIcon name={shortcut.icon} size={18} />}
            label={t('rail.openShortcut', { name: shortcut.name })}
            onClick={run(() => openShortcut(accountId, shortcut))}
          />
          <MenuItem
            icon={<Pencil size={18} />}
            label={t('rail.nameAndIcon')}
            onClick={run(() => editShortcut(accountId, shortcut.id))}
          />
          <MenuItem
            icon={<X size={18} />}
            label={t('rail.removeShortcut')}
            onClick={run(() => removeShortcut(accountId, shortcut.id))}
          />
          <MenuSeparator />
        </>
      )}
      {item?.part && (
        <>
          <MenuItem
            icon={<Settings size={18} />}
            label={partSettingsLabel(item.part)}
            onClick={run(() => openPartSettings(item.part!))}
          />
          <MenuSeparator />
        </>
      )}
      {movable && moves.canToggle(movable) && (
        <MenuItem
          icon={<Pin size={18} />}
          label={
            !under ? t('rail.moveUnderMore') : style === 'bar' ? t('rail.moveToBar') : t('rail.moveToDock')
          }
          onClick={run(() => moves.toggleMore(movable))}
        />
      )}
      {movable && moves.canMove(movable, -1) && (
        <MenuItem
          icon={style === 'dock' && !under ? <ArrowLeft size={18} /> : <ArrowUp size={18} />}
          label={style === 'dock' && !under ? t('rail.moveLeft') : t('sidebar.moveUp')}
          onClick={run(() => moves.move(movable, -1))}
        />
      )}
      {movable && moves.canMove(movable, 1) && (
        <MenuItem
          icon={style === 'dock' && !under ? <ArrowRight size={18} /> : <ArrowDown size={18} />}
          label={style === 'dock' && !under ? t('rail.moveRight') : t('sidebar.moveDown')}
          onClick={run(() => moves.move(movable, 1))}
        />
      )}
      {movable && <MenuSeparator />}
      {!item?.fixed && (
        <MenuItem
          icon={<Globe size={18} />}
          label={t('rail.addLink')}
          hint={t('rail.addLinkHint')}
          onClick={run(() =>
            addShortcut(
              accountId,
              { kind: 'link', url: `${serverUrl.replace(/\/+$/, '')}/apps/`, inside: true },
              ''
            )
          )}
        />
      )}
      {!item?.fixed && railOrder.length > 0 && (
        <MenuItem
          icon={<RotateCcw size={18} />}
          label={t('rail.usualOrder')}
          onClick={run(() => usePrefs.getState().set({ railOrder: [] }))}
        />
      )}
      <MenuItem
        icon={<SlidersHorizontal size={18} />}
        label={style === 'bar' ? t('rail.customiseBar') : t('rail.customiseDock')}
        onClick={run(openRailSettings)}
      />
    </Menu>
  )
}

/**
 * The bar's More: the apps put under it as tiles and your shortcuts as rows, each with a pin that puts it
 * back on the bar, and the way to the bar's settings
 */
export function BarMore({
  anchor,
  items,
  onClose,
  onPin,
  onMenu
}: {
  anchor: Anchor
  items: RailItem[]
  onClose: () => void
  onPin: (id: string) => void
  onMenu: (e: MouseEvent, item: RailItem) => void
}) {
  const { t } = useTranslation()
  const apps = items.filter((i) => !i.shortcut)
  const shortcuts = items.filter((i) => i.shortcut)
  const open = (i: RailItem) => () => {
    onClose()
    i.open()
  }
  const menu = (i: RailItem) => (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    onMenu(e, i)
  }
  const pin = (i: RailItem) => (
    <button
      role="menuitem"
      className="rail-more-pin"
      title={t('rail.pin', { name: i.title })}
      aria-label={t('rail.pin', { name: i.title })}
      onClick={() => onPin(i.id)}
    >
      <Pin size={13} />
    </button>
  )
  return (
    <Popover anchor={anchor} onClose={onClose} role="menu" className="popover rail-more">
      {apps.length > 0 && (
        <>
          <div className="rail-more-title">{t('rail.moreApps')}</div>
          <div className="rail-more-grid">
            {apps.map((i) => (
              <div key={i.id} className={`rail-more-tile${i.on ? ' on' : ''}`} onContextMenu={menu(i)}>
                <button role="menuitem" className="rail-more-open" aria-label={i.label} onClick={open(i)}>
                  <span className="server-mode-icon">
                    {i.icon(i.size)}
                    {i.date && <span className="server-mode-date">{new Date().getDate()}</span>}
                    <RailBadges item={i} />
                  </span>
                  <span className="rail-more-name">{i.title}</span>
                </button>
                {pin(i)}
              </div>
            ))}
          </div>
        </>
      )}
      {shortcuts.length > 0 && (
        <>
          <div className="rail-more-title small">{t('rail.yourShortcuts')}</div>
          {shortcuts.map((i) => (
            <div key={i.id} className={`rail-more-row${i.on ? ' on' : ''}`} onContextMenu={menu(i)}>
              <button role="menuitem" className="rail-more-open" aria-label={i.label} onClick={open(i)}>
                {i.icon(17)}
                <span className="rail-more-name">{i.title}</span>
              </button>
              {pin(i)}
            </div>
          ))}
        </>
      )}
      <div className="rail-more-foot">
        <span>{t('rail.pinHint')}</span>
        <button
          role="menuitem"
          className="link-btn"
          onClick={() => {
            onClose()
            openRailSettings()
          }}
        >
          {t('rail.customiseBar')}
        </button>
      </div>
    </Popover>
  )
}

/** The dock's More: what didn't fit in the dock, in your order, and the way to the dock's settings */
export function DockMore({
  anchor,
  items,
  onClose,
  onMenu
}: {
  anchor: Anchor
  items: RailItem[]
  onClose: () => void
  onMenu: (e: MouseEvent, item: RailItem) => void
}) {
  const { t } = useTranslation()
  return (
    <Menu anchor={anchor} onClose={onClose} className="rail-dock-more">
      {items.map((i) => (
        <button
          key={i.id}
          role="menuitem"
          tabIndex={-1}
          className={`menu-item rail-dock-more-item${i.on ? ' on' : ''}`}
          aria-current={i.on ? 'page' : undefined}
          onClick={() => {
            onClose()
            i.open()
          }}
          onContextMenu={(e) => {
            e.preventDefault()
            e.stopPropagation()
            onMenu(e, i)
          }}
        >
          <span className="server-mode-icon">
            {i.icon(17)}
            {i.date && <span className="server-mode-date">{new Date().getDate()}</span>}
          </span>
          <span className="rail-more-name">{i.title}</span>
          {i.badge && (
            <span
              className={`rail-badge inline${i.badge.alert ? ' alert' : ''}`}
              title={i.badge.title || undefined}
            >
              {countText(i.badge.n)}
            </span>
          )}
          {i.dot && <span className="rail-dot inline" />}
        </button>
      ))}
      <MenuSeparator />
      <MenuItem
        icon={<SlidersHorizontal size={18} />}
        label={t('rail.customiseDock')}
        onClick={() => {
          onClose()
          openRailSettings()
        }}
      />
    </Menu>
  )
}
